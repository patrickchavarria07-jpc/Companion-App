import { useEffect, useRef, useState } from 'react';
import { selectRecentImages } from '../../shared/images';
import {
  documentSummaryPrompt, fitConversation, type Attachment, type AudioPayload, type ChatRequestMessage, type ImagePayload, type Settings, type Usage, type WebSource,
} from '../../shared/protocol';
import { api, errorText, providerNames } from '../api';
import type { AttachedImage, ChatMessage } from '../types';
import type { Activity } from './useActivity';

type ActiveRequest = { id: string; text: string; stopped: boolean };

/** What to put back in the composer when a turn produced no reply. */
export type Restore = { text: string; images?: AttachedImage[]; documents?: Attachment[]; audio?: AudioPayload };

/** Sent in place of an empty question when a message is only images. */
const imageOnlyPrompt = 'Describe the attached image(s).';
const audioPrompt = 'A voice recording is included inline as audio input, not as a separate file. Listen to it and respond directly to what was said. Keep your reply concise by default, but follow any explicit request for detail. If the recording is silent or unintelligible, say so and ask me to repeat it.';

/**
 * Builds the request payload. Images stay on the user turn they were sent with, so follow-up
 * questions can still refer to them; only the most recent ones within the per-request limits are
 * sent, and turns whose images were left out (or weren't kept after a restart) say so in text.
 * Raw voice data is sent only with the current user turn, never re-uploaded on later follow-ups.
 */
function toRequest(messages: ChatMessage[]): ChatRequestMessage[] {
  const payloads = messages.map(message => message.images?.flatMap(image => (image.payload ? [image.payload] : [])));
  const included = selectRecentImages<ImagePayload>(payloads);
  return messages.map((message, index) => {
    const { role, content, images = [], documents = [] } = message;
    const audio = index === messages.length - 1 && role === 'user' ? message.audio : undefined;
    const sent = images.filter(image => image.payload && included.has(image.payload));
    const left = images.filter(image => !sent.includes(image));
    let text = content || (documents.length ? documentSummaryPrompt : images.length ? imageOnlyPrompt : '');
    if (audio) text = text && text !== 'Voice message' ? `${text}\n\n${audioPrompt}` : audioPrompt;
    if (left.length) text += `\n\n[Image(s) not included in this request: ${left.map(image => image.name).join(', ')}]`;
    return {
      role,
      content: text,
      ...(sent.length ? { images: sent.map(image => ({ ...image.payload!, name: image.name })) } : {}),
      ...(documents.length ? { documents: documents.map(({ id, name }) => ({ id, name })) } : {}),
      ...(audio ? { audio } : {}),
    };
  });
}

/**
 * Owns the message list and the streaming reply. Send, Retry, and Edit-and-resend all go through
 * `runTurn`, so every entry point fits context, streams, and recovers from errors identically.
 */
export function useChat(activity: Activity, settings: Settings | undefined, onTurnStart: () => void) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [answer, setAnswer] = useState('');
  const [sending, setSending] = useState(false);
  const [usage, setUsage] = useState<Usage>();
  const [activeModel, setActiveModel] = useState('');
  /** Identifies the current turn, so the reveal animation can reset for each new reply. */
  const [turnId, setTurnId] = useState('');
  const request = useRef<ActiveRequest | null>(null);
  const frame = useRef<number | null>(null);
  const setStatus = activity.setStatus;

  // Stream chunks into the visible answer, batched to one render per animation frame.
  useEffect(() => {
    const off = api.onChunk(chunk => {
      if (request.current?.id !== chunk.id) return;
      if (!chunk.text) return;
      request.current.text += chunk.text;
      if (!request.current.stopped) setStatus('Writing response…');
      if (typeof requestAnimationFrame === 'function') {
        if (frame.current === null) {
          frame.current = requestAnimationFrame(() => {
            frame.current = null;
            if (request.current) setAnswer(request.current.text);
          });
        }
      } else {
        setAnswer(request.current.text);
      }
    });
    return () => {
      if (frame.current !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame.current);
      frame.current = null;
      off();
    };
  }, [setStatus]);

  /** Returns what to put back in the composer when a turn produced no reply, or undefined. */
  async function runTurn(conversation: ChatMessage[], search: boolean, onSend?: () => void): Promise<Restore | undefined> {
    const { pending, setBusy, setError } = activity;
    const last = conversation.at(-1);
    if (!last || (!last.content.trim() && !last.images?.length && !last.documents?.length && !last.audio) || pending.current) return undefined;
    if (search && settings?.searchKeySource === 'none') {
      setError('Add a Tavily API key in Settings before using Web search.');
      return undefined;
    }

    let payload: ChatRequestMessage[];
    let trimmedTurns: number;
    try {
      const fitted = fitConversation(conversation);
      payload = toRequest(fitted.messages);
      trimmedTurns = fitted.trimmed;
    } catch (err) {
      setError(errorText(err));
      return undefined;
    }

    pending.current = true;
    const previous = messages;
    const active: ActiveRequest = { id: crypto.randomUUID(), text: '', stopped: false };
    request.current = active;
    onTurnStart();
    onSend?.();
    setMessages(conversation);
    setAnswer('');
    setError('');
    setUsage(undefined);
    setActiveModel(settings ? providerNames[settings.provider] + ' · ' + settings.model : '');
    setTurnId(active.id);
    setStatus(search ? 'Searching the web and preparing a reply…' : 'Thinking…');
    setBusy(true);
    setSending(true);
    let failed = false;
    let sources: WebSource[] | undefined;
    let restore: Restore | undefined;
    try {
      const result = await api.chat(active.id, payload, search);
      if (typeof result.text === 'string' && result.text.trim()) active.text = result.text;
      sources = result.sources;
      if (result.trimmed) trimmedTurns += result.trimmed;
      if (result.usage) setUsage(result.usage);
      if (result.error) throw new Error(result.error);
      if (!active.text.trim() && !active.stopped) throw new Error('The model returned no answer. Please retry.');
    } catch (err) {
      failed = true;
      setError(errorText(err));
    } finally {
      if (frame.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(frame.current);
        frame.current = null;
      }
      if (active.text.trim()) {
        setMessages([...conversation, { id: crypto.randomUUID(), role: 'assistant', content: active.text, sources }]);
      } else if (failed || active.stopped) {
        setMessages(previous);
        if (onSend) restore = {
          text: last.audio && last.content === 'Voice message' ? '' : last.content,
          images: last.images,
          documents: last.documents,
          ...(last.audio ? { audio: last.audio } : {}),
        };
      }
      request.current = null;
      pending.current = false;
      setAnswer('');
      setActiveModel('');
      setSending(false);
      setBusy(false);
      setStatus(active.stopped
        ? 'Response stopped.'
        : trimmedTurns > 0
          ? `Older messages (${trimmedTurns}) were omitted to fit the context limit.`
          : '');
    }
    return restore;
  }

  /** Sends a new message with the attachments waiting in the composer. */
  function send(
    text: string, search: boolean, images: AttachedImage[], documents: Attachment[], onSend: () => void, audio?: AudioPayload,
  ) {
    const trimmed = text.trim();
    if ((!trimmed && !images.length && !documents.length && !audio) || activity.pending.current) return Promise.resolve(undefined);
    const user: ChatMessage = {
      id: crypto.randomUUID(), role: 'user', content: trimmed || (audio ? 'Voice message' : ''), search,
      ...(images.length ? { images } : {}),
      ...(documents.length ? { documents } : {}),
      ...(audio ? { audio } : {}),
    };
    return runTurn([...messages, user], search, onSend);
  }

  /** Re-runs the user turn that produced the given assistant reply, discarding later messages. */
  function regenerate(assistantId: string) {
    if (activity.busy) return Promise.resolve(undefined);
    const index = messages.findIndex(message => message.id === assistantId);
    if (index < 1 || messages[index - 1].role !== 'user') return Promise.resolve(undefined);
    return runTurn(messages.slice(0, index), Boolean(messages[index - 1].search));
  }

  /** Replaces a user message and re-runs the conversation from that point. */
  function resend(id: string, text: string) {
    const next = text.trim();
    const index = messages.findIndex(message => message.id === id);
    if (index < 0 || messages[index].role !== 'user' || (!next && !messages[index].images?.length && !messages[index].documents?.length)) {
      return Promise.resolve(undefined);
    }
    const edited: ChatMessage = { ...messages[index], content: next };
    return runTurn([...messages.slice(0, index), edited], Boolean(messages[index].search));
  }

  function removeMessage(id: string) {
    if (activity.pending.current) return;
    setMessages(current => current.filter(item => item.id !== id));
  }

  /** Marks the active reply as stopped by the user; the caller aborts it in the main process. */
  function stop() {
    if (request.current) request.current.stopped = true;
  }

  /** Swaps in another conversation (or an empty one) and clears per-reply state. */
  function replace(next: ChatMessage[]) {
    setMessages(next);
    setUsage(undefined);
  }

  return {
    messages, answer, sending, usage, activeModel, turnId,
    send, regenerate, resend, removeMessage, stop, replace,
  };
}
