import { useEffect, useRef, useState, type ReactNode } from 'react';
import { appName } from '../../shared/protocol';
import { Markdown } from '../Markdown';
import { renderedText } from '../plain-text';
import { useReveal } from '../hooks/useSmoothText';
import { api } from '../api';
import type { AttachedImage, ChatMessage } from '../types';
import type { MotionMode, RevealSpeed } from '../../shared/protocol';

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

/** The conversation transcript: messages with Copy/Retry/Edit/Delete tools and the streaming reply. */
export function MessageList({ messages, answer, busy, turnId, revealSpeed, motion, empty, onRetry, onResend, onRemove, onCopyError }: {
  messages: ChatMessage[];
  answer: string;
  busy: boolean;
  /** Changes for every turn, so a reveal that never finished can't leak into the next one. */
  turnId: string;
  /** Characters per second revealed while a reply streams. */
  revealSpeed?: RevealSpeed;
  /** Whether the reveal animates, or follows the OS reduce-motion setting. */
  motion?: MotionMode;
  /** Shown instead of the transcript when there are no messages yet. */
  empty: ReactNode;
  onRetry: (assistantId: string) => void;
  onResend: (userId: string, text: string) => void;
  onRemove: (id: string) => void;
  onCopyError: () => void;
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

  async function copy(id: string, content: string) {
    const request = copyRequest.current;
    const copyId = ++request.id;
    // Copy what is on screen, not the raw Markdown: the rendered reply has already had its math
    // delimiters and emphasis consumed, so the source would paste `$…$` and `**` the reader never saw.
    const body = document.querySelector<HTMLElement>(`[data-message-id="${id}"] .markdown`);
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
    const hasImages = Boolean(messages.find(message => message.id === id)?.images?.length);
    if (!next && !hasImages) return;
    cancelEdit();
    onResend(id, next);
  }

  return (
    <>
      {!messages.length && empty}
      {messages.map(message => (
        <article
          className={'message ' + message.role
            + (message.id === endingId ? ' reveal-handoff' : '')}
          data-message-id={message.id}
          key={message.id}
        >
          <div className="message-head">
            <strong>{message.role === 'user' ? 'You' : appName}</strong>
            <div className="message-tools">
              {message.role === 'assistant' && (
                <>
                  <button type="button" className="msg-action" aria-label="Copy reply" onClick={() => void copy(message.id, message.content)}>
                    {copiedId === message.id ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    className="msg-action"
                    aria-label="Regenerate reply"
                    title="Regenerate reply"
                    disabled={busy}
                    onClick={() => onRetry(message.id)}
                  >
                    Retry
                  </button>
                </>
              )}
              {message.role === 'user' && editingId !== message.id && (
                <button
                  type="button"
                  className="msg-action"
                  aria-label="Edit message"
                  title="Edit message"
                  disabled={busy}
                  onClick={() => startEdit(message.id, message.content)}
                >
                  Edit
                </button>
              )}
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
            </div>
          </div>
          {!!message.images?.length && <MessageImages images={message.images} onOpen={image => setPreviewId(image.id)} />}
          {message.id === endingId ? (
            /*
             * The committed copy of the reply being revealed: the reveal is painted here, in the
             * message's own place, so the animation happens where the reply belongs. Leaving the
             * committed copy occupying its full height and drawing the reveal underneath it put the
             * new text below a blank gap, which then jumped shut when the hand-off finished.
             */
            <Markdown text={visibleAnswer} />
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
                  disabled={busy || (!editText.trim() && !message.images?.length)}
                  onClick={() => saveEdit(message.id)}
                >
                  Update
                </button>
                <button type="button" className="reset" onClick={cancelEdit}>Cancel</button>
              </div>
            </div>
          ) : message.role === 'assistant' ? (
            <Markdown text={message.content} sources={message.sources} />
          ) : message.content ? (
            <div className="plain">{message.content}</div>
          ) : null}
          {!!message.sources?.length && (
            <div className="markdown web-sources">
              <strong>Web sources</strong>
              <ol>
                {message.sources.map(source => (
                  <li key={source.url}>
                    {/^(https?:\/\/)/i.test(source.url)
                      ? <a href={source.url} target="_blank" rel="noreferrer noopener" title={source.url}>{source.title}</a>
                      : source.title}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </article>
      ))}
      {visibleAnswer && !endingId && (
        <article className={'message assistant' + (streaming ? ' streaming' : '')}>
          <strong>{appName}</strong>
          <Markdown text={visibleAnswer} streaming={streaming} />
        </article>
      )}
      {preview?.url && <Lightbox image={preview} onClose={() => setPreviewId(undefined)} />}
    </>
  );
}
