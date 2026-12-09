import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  conversationTitle,
  type Attachment, type Conversation, type ConversationSummary, type HistoryAttachment,
} from '../../shared/protocol';
import { api, errorText } from '../api';
import { toStored } from '../format';
import { releaseImage } from '../image';
import type { AttachedImage, ChatMessage } from '../types';

type Current = { id: string; createdAt: number; title: string };

const fresh = (): Current => ({ id: crypto.randomUUID(), createdAt: Date.now(), title: '' });

/** Identifies the saved content so unchanged conversations (e.g. one that was just opened) aren't rewritten. */
const signatureOf = (conversation: Conversation) =>
  JSON.stringify([conversation.id, conversation.title, conversation.messages, conversation.attachments]);

function build(current: Current, messages: ChatMessage[], files: Attachment[], restored: HistoryAttachment[] = []): Conversation {
  const attachedNames = new Set(files.map(file => file.name));
  return {
    version: 2,
    id: current.id,
    title: current.title || conversationTitle(messages),
    createdAt: current.createdAt,
    savedAt: Date.now(),
    messages: messages.map(toStored),
    attachments: [...files.map(file => ({
      name: file.name,
      characters: file.characters,
      ...(file.excerpted ? { excerpted: true } : {}),
    })), ...restored.filter(file => !attachedNames.has(file.name))],
  };
}

/** Upserts a saved summary at its recency position. */
function upsert(list: ConversationSummary[], summary: ConversationSummary) {
  return [summary, ...list.filter(item => item.id !== summary.id)].sort((a, b) => b.savedAt - a.savedAt);
}

/**
 * Saved conversations: restores the one that was open last on launch, autosaves the open one
 * (debounced, and flushed before switching or unloading), and opens, renames, or deletes others.
 * Attached documents are session-wide and stay attached when switching conversations.
 */
export function useConversations(options: {
  messages: ChatMessage[];
  sending: boolean;
  files: Attachment[];
  replaceMessages: (messages: ChatMessage[]) => void;
  onError: (message: string) => void;
}) {
  const { messages, sending, files, replaceMessages, onError } = options;
  const [list, setList] = useState<ConversationSummary[]>([]);
  const [current, setCurrent] = useState<Current>(fresh);
  const [hydrated, setHydrated] = useState(false);
  const [restored, setRestored] = useState<HistoryAttachment[]>([]);
  const [dismissedMissing, setDismissedMissing] = useState(false);

  const conversation = useMemo(() => build(current, messages, files, restored), [current, messages, files, restored]);
  const latest = useRef(conversation);
  const savedSignature = useRef('');
  const writes = useRef(Promise.resolve());
  const restoredRef = useRef(restored);
  restoredRef.current = restored;
  const filesRef = useRef(files);
  filesRef.current = files;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const replaceRef = useRef(replaceMessages);
  replaceRef.current = replaceMessages;
  const savedIds = useRef(new Set<string>());
  /**
   * Images stay in memory while their messages belong to a conversation.
   * Switching chats preserves their previews and model context.
   */
  const imageCache = useRef(new Map<string, Map<string, AttachedImage[]>>());

  useLayoutEffect(() => {
    if (sending) return;
    latest.current = conversation;
    const previous = imageCache.current.get(current.id);
    const next = new Map<string, AttachedImage[]>();
    for (const message of messages) {
      if (message.images?.some(image => image.payload)) next.set(message.id, message.images);
    }
    previous?.forEach((images, id) => {
      if (!next.has(id)) images.forEach(releaseImage);
    });
    if (next.size) imageCache.current.set(current.id, next);
    else imageCache.current.delete(current.id);
  }, [conversation, current.id, messages, sending]);

  useEffect(() => {
    const cache = imageCache.current;
    return () => {
      const images = new Set([...cache.values()].flatMap(chat => [...chat.values()].flat()));
      messagesRef.current.forEach(message => message.images?.forEach(image => images.add(image)));
      images.forEach(releaseImage);
      cache.clear();
    };
  }, []);

  const persist = useCallback((next: Conversation) => {
    const write = writes.current.then(async () => {
      if (next !== latest.current) return;
      const signature = signatureOf(next);
      if (signature === savedSignature.current) return;
      // An empty chat that was never saved has nothing to write or delete.
      if (next.messages.length || savedIds.current.has(next.id)) {
        const summary = await api.saveConversation(next);
        if (summary) savedIds.current.add(next.id);
        else savedIds.current.delete(next.id);
        setList(items => (summary ? upsert(items, summary) : items.filter(item => item.id !== next.id)));
      }
      savedSignature.current = signature;
    });
    writes.current = write.catch(() => {});
    return write;
  }, []);

  /** Saves pending changes to the open conversation right away. */
  const flush = useCallback(() => persist(latest.current), [persist]);

  /** Shows a conversation, treating its current state as already saved. */
  const show = useCallback((loaded: Conversation) => {
    const next: Current = { id: loaded.id, createdAt: loaded.createdAt, title: loaded.title };
    const restoredMessages = loaded.messages.map(({ images, ...message }): ChatMessage => {
      if (!images?.length) return message;
      // After a restart only the image names remain; the message shows a placeholder for each.
      const cached = imageCache.current.get(loaded.id)?.get(message.id);
      return { ...message, images: cached ?? images.map(image => ({ id: crypto.randomUUID(), ...image })) };
    });
    const attached = new Set(filesRef.current.map(file => file.name));
    const missing = loaded.attachments.filter(item => !attached.has(item.name));
    latest.current = build(next, restoredMessages, filesRef.current, missing);
    savedSignature.current = signatureOf(latest.current);
    setCurrent(next);
    replaceRef.current(restoredMessages);
    setRestored(missing);
    setDismissedMissing(false);
  }, []);

  // Restore the conversation that was open when the app last quit.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const index = await api.conversations();
        if (cancelled) return;
        savedIds.current = new Set(index.conversations.map(item => item.id));
        setList(index.conversations);
        if (index.activeId) {
          const loaded = await api.loadConversation(index.activeId);
          if (loaded && !cancelled) show(loaded);
        }
      } catch {
        // Saved conversations are a convenience; start with an empty chat if they can't be read.
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => { cancelled = true; };
  }, [show]);

  // Autosave (debounced) whenever the open conversation changes, after the initial restore.
  useEffect(() => {
    if (!hydrated || sending) return;
    const timer = window.setTimeout(() => void persist(conversation).catch(err => onError(errorText(err))), 400);
    return () => window.clearTimeout(timer);
  }, [conversation, hydrated, onError, persist, sending]);

  useEffect(() => api.onBeforeQuit?.(async () => {
    try {
      let snapshot: Conversation;
      do {
        snapshot = latest.current;
        await persist(snapshot);
      } while (snapshot !== latest.current);
    } catch (err) {
      onError('Could not save this chat before quitting. ' + errorText(err));
      throw err;
    }
  }), [persist, onError]);

  // Best-effort flush when the page reloads outside the normal quit flow.
  useEffect(() => {
    if (!hydrated) return;
    const onHide = () => void flush().catch(() => {});
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [hydrated, flush]);

  function startFresh() {
    const next = fresh();
    latest.current = build(next, [], filesRef.current);
    savedSignature.current = signatureOf(latest.current);
    setCurrent(next);
    replaceRef.current([]);
    setRestored([]);
    setDismissedMissing(false);
  }

  /** Saves the open conversation and starts an empty one. */
  async function newChat() {
    await flush();
    await api.setActiveConversation(null);
    startFresh();
  }

  async function open(id: string) {
    if (id === current.id) return true;
    try {
      await flush();
      const loaded = await api.loadConversation(id);
      if (!loaded) {
        savedIds.current.delete(id);
        imageCache.current.get(id)?.forEach(images => images.forEach(releaseImage));
        imageCache.current.delete(id);
        setList(items => items.filter(item => item.id !== id));
        onError('That conversation could not be opened. It may have been deleted.');
        return false;
      }
      show(loaded);
      return true;
    } catch (err) {
      onError(errorText(err));
      return false;
    }
  }

  async function rename(id: string, title: string) {
    // Save pending edits first so the rename can't mark them as already saved.
    try {
      await flush();
      const summary = await api.renameConversation(id, title);
      if (!summary) return;
      setList(items => items.map(item => (item.id === id ? summary : item)));
      if (id === current.id) {
        const next = { ...current, title: summary.title };
        latest.current = build(next, messagesRef.current, filesRef.current, restoredRef.current);
        savedSignature.current = signatureOf(latest.current);
        setCurrent(next);
      }
    } catch (err) {
      onError(errorText(err));
    }
  }

  async function remove(id: string) {
    try {
      await flush();
      await api.deleteConversation(id);
      savedIds.current.delete(id);
      setList(items => items.filter(item => item.id !== id));
      imageCache.current.get(id)?.forEach(images => images.forEach(releaseImage));
      imageCache.current.delete(id);
      if (id === current.id) startFresh();
    } catch (err) {
      onError(errorText(err));
    }
  }

  // Hide re-attach reminders for documents that have since been attached again.
  const attachedNames = new Set(files.map(file => file.name));
  const missing = restored.filter(item => !attachedNames.has(item.name));

  return {
    ready: hydrated,
    list,
    currentId: current.id,
    title: conversation.title,
    missing: dismissedMissing ? [] : missing,
    dismissMissing: () => setDismissedMissing(true),
    newChat, open, rename, remove,
  };
}
