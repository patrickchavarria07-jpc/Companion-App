import { useEffect, useRef, useState, type ReactNode } from 'react';
import { appName } from '../../shared/protocol';
import { Markdown } from '../Markdown';
import { renderedText } from '../plain-text';
import { useReveal } from '../hooks/useSmoothText';
import { api } from '../api';
import type { AttachedImage, ChatMessage } from '../types';
import type { MotionMode, RevealSpeed } from '../../shared/protocol';

/** The message tools are icons; the label lives in `aria-label`/`title` so it still reads as text. */
function MessageIcon({ name }: { name: 'copy' | 'check' | 'retry' | 'edit' }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {name === 'copy' && <><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></>}
      {name === 'check' && <path d="M4 12.5 9.5 18 20 6.5" />}
      {name === 'retry' && <><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></>}
      {name === 'edit' && <><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></>}
    </svg>
  );
}

/** Thumbnails of the images a user message was sent with. */
function MessageImages({ images, onOpen }: { images: AttachedImage[]; onOpen: (image: AttachedImage) => void }) {
  return (
    <div className="msg-images">
      {images.map(image => (image.url ? (
        <button
          type="button"
          className="msg-image"
          key={image.id}
          title={`${image.name} · ${image.width}×${image.height} · click to enlarge`}
          aria-label={'View image ' + image.name}
          onClick={() => onOpen(image)}
        >
          <img src={image.url} alt={image.name} />
        </button>
      ) : (
        <span
          className="msg-image missing"
          key={image.id}
          title="Images aren't saved between sessions. Attach it again to ask about it."
        >
          🖼 {image.name}<small>Not kept after restart</small>
        </span>
      )))}
    </div>
  );
}

/** A full-panel view of one image. Click or press Escape to close. */
function Lightbox({ image, onClose }: { image: AttachedImage; onClose: () => void }) {
  useEffect(() => {
    // Capture phase, so Escape closes the image instead of collapsing the panel.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);
  return (
    <div className="lightbox" role="dialog" aria-label={image.name} onClick={onClose}>
      <img src={image.url} alt={image.name} />
      <span>{image.name} · {image.width}×{image.height}</span>
    </div>
  );
}

/** Only explicit, affirmative intercept requests alter a rendered plot. */
function requestsPlotIntercepts(text: string): boolean {
  if (!/\b(?:intercepts?|x[ -]intercepts?|y[ -]intercepts?)\b/i.test(text)) return false;
  if (/\b(?:no|without|exclude|omit|hide)\s+(?:any\s+|the\s+)?(?:intercepts?|x[ -]intercepts?|y[ -]intercepts?)\b/i.test(text)) return false;
  if (/\b(?:do not|don't|never)\s+(?:show|mark|include|draw|add)\b[^.!?;]{0,45}\bintercepts?\b/i.test(text)) return false;
  return /\b(?:mark|show|include|label|plot|draw|highlight|find)\b[^.!?;]{0,120}\bintercepts?\b/i.test(text);
}

function requestsPlotAsymptotes(text: string): boolean {
  if (!/\basymptotes?\b/i.test(text)) return false;
  if (/\b(?:no|without|exclude|omit|hide)\s+(?:any\s+|the\s+)?(?:vertical\s+|slant\s+|horizontal\s+)?asymptotes?\b/i.test(text)) return false;
  if (/\b(?:do not|don't|never)\s+(?:show|mark|include|draw|add)\b[^.!?;]{0,45}\basymptotes?\b/i.test(text)) return false;
  return /\b(?:mark|show|include|label|plot|draw|highlight|find)\b[^.!?;]{0,120}\basymptotes?\b/i.test(text);
}

/** The conversation transcript: messages with Copy/Retry/Edit/Delete tools and the streaming reply. */
export function MessageList({
  messages, answer, busy, turnId, revealSpeed, motion, diagramsEnabled = true, empty, onRetry, onResend, onRemove, onCopyError,
  onAgentRetry, assistantLabel = appName, showActions = true, showAgentRetry = false, showCopy = false,
}: {
  messages: ChatMessage[];
  answer: string;
  busy: boolean;
  /** Changes for every turn, so a reveal that never finished can't leak into the next one. */
  turnId: string;
  /** Characters per second revealed while a reply streams. */
  revealSpeed?: RevealSpeed;
  /** Whether the reveal animates, or follows the OS reduce-motion setting. */
  motion?: MotionMode;
  /** Whether diagram blocks render as figures (false in the Diagrams: Off setting). */
  diagramsEnabled?: boolean;
  /** Shown instead of the transcript when there are no messages yet. */
  empty: ReactNode;
  onRetry: (assistantId: string) => void;
  onResend: (userId: string, text: string) => void;
  onRemove: (id: string) => void;
  onCopyError: () => void;
  onAgentRetry?: (assistantId: string) => void;
  assistantLabel?: string;
  /** Hide chat-specific edit/retry/delete controls in Agent transcripts. */
  showActions?: boolean;
  /** Show a retry action on the latest Agent reply without exposing chat-only tools. */
  showAgentRetry?: boolean;
  /** Show Copy reply on assistant turns without enabling Chat-only edit, retry, or delete actions. */
  showCopy?: boolean;
}) {
  const [copiedId, setCopiedId] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editText, setEditText] = useState('');
  const [previewId, setPreviewId] = useState<string>();
  const preview = previewId
    ? messages.flatMap(message => message.images ?? []).find(image => image.id === previewId)
    : undefined;
  const copyRequest = useRef({ id: 0, timer: undefined as ReturnType<typeof setTimeout> | undefined });
  // Ease streamed tokens in instead of snapping whole chunks into place. `answer` is cleared the
  // instant a turn ends, so the last non-empty answer is held here until its reveal has finished —
  // otherwise a fast reply would jump straight to the committed message with no animation at all.
  const { text: visibleAnswer, streaming, endingId } = useReveal(answer, busy, {
    messages, turnId, speed: revealSpeed, motion,
  });

  useEffect(() => {
    const request = copyRequest.current;
    return () => {
      request.id++;
      clearTimeout(request.timer);
    };
  }, []);

  async function copy(id: string, content: string, rendered = false) {
    const request = copyRequest.current;
    const copyId = ++request.id;
    // A reply is copied as it appears, not as raw Markdown: the renderer has already consumed its
    // math delimiters and emphasis, so the source would paste `$…$` and `**` the reader never saw.
    // A user's own message is already plain text, so there is nothing to render.
    const body = rendered ? document.querySelector<HTMLElement>(`[data-message-id="${id}"] .markdown`) : undefined;
    const text = (body ? renderedText(body) : '') || content;
    try {
      await api.writeClipboard(text);
      if (copyId !== request.id) return;
      clearTimeout(request.timer);
      setCopiedId(id);
      request.timer = setTimeout(() => setCopiedId(''), 1500);
    } catch {
      if (copyId === request.id) onCopyError();
    }
  }

  function startEdit(id: string, content: string) {
    if (busy) return;
    setEditingId(id);
    setEditText(content);
  }

  function cancelEdit() {
    setEditingId('');
    setEditText('');
  }

  function saveEdit(id: string) {
    if (busy) return;
    const next = editText.trim();
    const message = messages.find(item => item.id === id);
    if (!next && !message?.images?.length && !message?.documents?.length) return;
    cancelEdit();
    onResend(id, next);
  }

  return (
    <>
      {!messages.length && empty}
      {messages.map((message, index) => (
        <article
          className={'message ' + message.role
            + (message.id === endingId ? ' reveal-handoff' : '')}
          data-message-id={message.id}
          key={message.id}
        >
          <div className="message-head">
            <strong>{message.role === 'user' ? 'You' : assistantLabel}</strong>
            <div
              className="message-tools"
              hidden={!showActions
                && !(showCopy && message.role === 'assistant')
                && !(showAgentRetry && message.role === 'assistant' && index === messages.length - 1)}
            >
              {(showActions || showCopy) && message.role === 'assistant' && (
                <button
                  type="button"
                  className="msg-action icon"
                  aria-label={copiedId === message.id ? 'Copied' : 'Copy reply'}
                  title={copiedId === message.id ? 'Copied' : 'Copy reply'}
                  onClick={() => void copy(message.id, message.content, true)}
                >
                  <MessageIcon name={copiedId === message.id ? 'check' : 'copy'} />
                </button>
              )}
              {showActions && message.role === 'assistant' && (
                <button
                  type="button"
                  className="msg-action icon"
                  aria-label="Regenerate reply"
                  title="Regenerate reply"
                  disabled={busy}
                  onClick={() => onRetry(message.id)}
                >
                  <MessageIcon name="retry" />
                </button>
              )}
              {showActions && message.role === 'user' && editingId !== message.id && (
                <>
                  <button
                    type="button"
                    className="msg-action icon"
                    aria-label={copiedId === message.id ? 'Copied' : 'Copy message'}
                    title={copiedId === message.id ? 'Copied' : 'Copy message'}
                    onClick={() => void copy(message.id, message.content)}
                  >
                    <MessageIcon name={copiedId === message.id ? 'check' : 'copy'} />
                  </button>
                  <button
                    type="button"
                    className="msg-action icon"
                    aria-label="Edit message"
                    title="Edit message"
                    disabled={busy}
                    onClick={() => startEdit(message.id, message.content)}
                  >
                    <MessageIcon name="edit" />
                  </button>
                </>
              )}
              {showActions && (
                <button
                  type="button"
                  className="msg-action"
                  disabled={busy}
                  aria-label="Delete message"
                  title="Remove message"
                  onClick={() => onRemove(message.id)}
                >
                  ×
                </button>
              )}
              {showAgentRetry && message.role === 'assistant' && index === messages.length - 1 && (
                <button
                  type="button"
                  className="msg-action agent-retry-action"
                  aria-label="Retry Agent task"
                  title="Retry this task with the selected model. This sends another API request and may use tokens."
                  disabled={busy}
                  onClick={() => onAgentRetry?.(message.id)}
                >
                  <MessageIcon name="retry" /><span>Retry task</span>
                </button>
              )}
            </div>
          </div>
          {!!message.images?.length && <MessageImages images={message.images} onOpen={image => setPreviewId(image.id)} />}
          {!!message.documents?.length && (
            <div className="attachments" aria-label="Documents sent with this message">
              {message.documents.map(file => (
                <div className="attachment" key={file.id}>
                  <span title={file.name}>📄 {file.name}{file.excerpted ? ' (excerpts)' : ''}</span>
                </div>
              ))}
            </div>
          )}
          {message.id === endingId ? (
            /*
             * The committed copy of the reply being revealed: the reveal is painted here, in the
             * message's own place, so the animation happens where the reply belongs. Leaving the
             * committed copy occupying its full height and drawing the reveal underneath it put the
             * new text below a blank gap, which then jumped shut when the hand-off finished.
             */
            <Markdown diagramsEnabled={diagramsEnabled} text={visibleAnswer} sources={message.sources} streaming={streaming} interceptsRequested={requestsPlotIntercepts(messages.slice(0, index).reverse().find(item => item.role === 'user')?.content ?? '')} asymptotesRequested={requestsPlotAsymptotes(messages.slice(0, index).reverse().find(item => item.role === 'user')?.content ?? '')} drawingRequest={messages.slice(0, index).reverse().find(item => item.role === 'user')?.content} />
          ) : message.role === 'user' && editingId === message.id ? (
            <div className="edit-box">
              <textarea
                aria-label="Edit your message"
                rows={3}
                value={editText}
                onChange={event => setEditText(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault();
                    saveEdit(message.id);
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    cancelEdit();
                  }
                }}
              />
              <div className="edit-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || (!editText.trim() && !message.images?.length && !message.documents?.length)}
                  onClick={() => saveEdit(message.id)}
                >
                  Update
                </button>
                <button type="button" className="reset" onClick={cancelEdit}>Cancel</button>
              </div>
            </div>
          ) : message.role === 'assistant' ? (
            <Markdown diagramsEnabled={diagramsEnabled} text={message.content} sources={message.sources} interceptsRequested={requestsPlotIntercepts(messages.slice(0, index).reverse().find(item => item.role === 'user')?.content ?? '')} asymptotesRequested={requestsPlotAsymptotes(messages.slice(0, index).reverse().find(item => item.role === 'user')?.content ?? '')} drawingRequest={messages.slice(0, index).reverse().find(item => item.role === 'user')?.content} />
          ) : message.content ? (
            <div className="plain">{message.content}</div>
          ) : null}
          {!!message.sources?.length && (
            <details className="markdown web-sources">
              <summary>Web sources <span>({message.sources.length})</span></summary>
              <ol>
                {message.sources.map(source => (
                  <li key={source.url}>
                    {/^(https?:\/\/)/i.test(source.url)
                      ? <a href={source.url} target="_blank" rel="noreferrer noopener" title={source.url}>{source.title}</a>
                      : source.title}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </article>
      ))}
      {visibleAnswer && !endingId && (
        <article className={'message assistant' + (streaming ? ' streaming' : '')}>
          <strong>{assistantLabel}</strong>
          <Markdown diagramsEnabled={diagramsEnabled} text={visibleAnswer} streaming={busy || streaming} interceptsRequested={requestsPlotIntercepts([...messages].reverse().find(item => item.role === 'user')?.content ?? '')} asymptotesRequested={requestsPlotAsymptotes([...messages].reverse().find(item => item.role === 'user')?.content ?? '')} drawingRequest={[...messages].reverse().find(item => item.role === 'user')?.content} />
        </article>
      )}
      {preview?.url && <Lightbox image={preview} onClose={() => setPreviewId(undefined)} />}
    </>
  );
}
