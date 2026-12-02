import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  conversationTitle,
  type Attachment, type Conversation, type ConversationSummary, type HistoryAttachment,
} from '../../shared/protocol';
import { api, errorText } from '../api';
import { toStored } from '../format';
import type { AttachedImage, ChatMessage } from '../types';

type Current = { id: string; createdAt: number; title: string };

const fresh = (): Current => ({ id: crypto.randomUUID(), createdAt: Date.now(), title: '' });

/** Identifies the saved content so unchanged conversations (e.g. one that was just opened) aren't rewritten. */
const signatureOf = (conversation: Conversation) =>
  JSON.stringify([conversation.title, conversation.messages, conversation.attachments.map(item => item.name)]);

function build(current: Current, messages: ChatMessage[], files: Attachment[]): Conversation {
  return {
    version: 2,
    id: current.id,
    title: current.title || conversationTitle(messages),
    createdAt: current.createdAt,
    savedAt: Date.now(),
    messages: messages.map(toStored),
    attachments: files.map(file => ({
      name: file.name,
      characters: file.characters,
      ...(file.excerpted ? { excerpted: true } : {}),
    })),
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
  files: Attachment[];
  replaceMessages: (messages: ChatMessage[]) => void;
  onError: (message: string) => void;
}) {
  const { messages, files, replaceMessages, onError } = options;
  const [list, setList] = useState<ConversationSummary[]>([]);
  const [current, setCurrent] = useState<Current>(fresh);
  const [hydrated, setHydrated] = useState(false);
  const [restored, setRestored] = useState<HistoryAttachment[]>([]);

  const conversation = useMemo(() => build(current, messages, files), [current, messages, files]);
  const latest = useRef(conversation);
  latest.current = conversation;
  const savedSignature = useRef(signatureOf(conversation));
  const filesRef = useRef(files);
  filesRef.current = files;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const replaceRef = useRef(replaceMessages);
  replaceRef.current = replaceMessages;
  const listRef = useRef(list);
  listRef.current = list;
  /**
   * Images aren't written to disk, so sent images are kept here (by message id) for the rest of the
   * session; switching chats and coming back still shows them and keeps them in the model's context.
   */
  const imageCache = useRef(new Map<string, AttachedImage[]>());

  useEffect(() => {
    for (const message of messages) {
      if (message.images?.some(image => image.payload)) imageCache.current.set(message.id, message.images);
    }
  }, [messages]);

  const persist = useCallback((next: Conversation) => {
    const signature = signatureOf(next);
    if (signature === savedSignature.current) return Promise.resolve();
    savedSignature.current = signature;
    // An empty chat that was never saved has nothing to write or delete.
    if (!next.messages.length && !listRef.current.some(item => item.id === next.id)) return Promise.resolve();
    return api.saveConversation(next)
      .then(summary => setList(items => (summary ? upsert(items, summary) : items.filter(item => item.id !== next.id))))
      .catch(() => { savedSignature.current = ''; });
  }, []);

  /** Saves pending changes to the open conversation right away. */
  const flush = useCallback(() => persist(latest.current), [persist]);

  /** Shows a conversation, treating its current state as already saved. */
  const show = useCallback((loaded: Conversation) => {
    const next: Current = { id: loaded.id, createdAt: loaded.createdAt, title: loaded.title };
    const restoredMessages = loaded.messages.map(({ images, ...message }): ChatMessage => {
      if (!images?.length) return message;
      // After a restart only the image names remain; the message shows a placeholder for each.
      const cached = imageCache.current.get(message.id);
      return { ...message, images: cached ?? images.map(image => ({ id: crypto.randomUUID(), ...image })) };
    });
    savedSignature.current = signatureOf(build(next, restoredMessages, filesRef.current));
    setCurrent(next);
    replaceRef.current(restoredMessages);
    const attached = new Set(filesRef.current.map(file => file.name));
    setRestored(loaded.attachments.filter(item => !attached.has(item.name)));
  }, []);

  // Restore the conversation that was open when the app last quit.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const index = await api.conversations();
        if (cancelled) return;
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
    if (!hydrated) return;
    const timer = window.setTimeout(() => void persist(conversation), 400);
    return () => window.clearTimeout(timer);
  }, [conversation, hydrated, persist]);

  // Best-effort flush when the page is being torn down (e.g. before the app quits).
  useEffect(() => {
    if (!hydrated) return;
    const onHide = () => void flush();
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [hydrated, flush]);

  function startFresh() {
    const next = fresh();
    savedSignature.current = signatureOf(build(next, [], filesRef.current));
    setCurrent(next);
    replaceRef.current([]);
    setRestored([]);
  }

  /** Saves the open conversation and starts an empty one. */
  async function newChat() {
    await flush();
    startFresh();
    void api.setActiveConversation(null).catch(() => {});
  }

  async function open(id: string) {
    if (id === current.id) return true;
    await flush();
    try {
      const loaded = await api.loadConversation(id);
      if (!loaded) {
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
    if (id === current.id) await flush();
    try {
      const summary = await api.renameConversation(id, title);
      if (!summary) return;
      setList(items => items.map(item => (item.id === id ? summary : item)));
      if (id === current.id) {
        const next = { ...current, title: summary.title };
        savedSignature.current = signatureOf(build(next, messagesRef.current, filesRef.current));
        setCurrent(next);
      }
    } catch (err) {
      onError(errorText(err));
    }
  }

  async function remove(id: string) {
    try {
      await api.deleteConversation(id);
      setList(items => items.filter(item => item.id !== id));
      if (id === current.id) startFresh();
    } catch (err) {
      onError(errorText(err));
    }
  }

  // Hide re-attach reminders for documents that have since been attached again.
  const attachedNames = new Set(files.map(file => file.name));
  const missing = restored.filter(item => !attachedNames.has(item.name));

  return {
    list,
    currentId: current.id,
    title: conversation.title,
    missing,
    dismissMissing: () => setRestored([]),
    newChat, open, rename, remove,
  };
}
