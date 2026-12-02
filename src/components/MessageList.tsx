import { useState, type ReactNode } from 'react';
import { Markdown } from '../Markdown';
import type { ChatMessage } from '../types';

/** The conversation transcript: messages with Copy/Retry/Edit/Delete tools and the streaming reply. */
export function MessageList({ messages, answer, busy, empty, onRetry, onResend, onRemove, onCopyError }: {
  messages: ChatMessage[];
  answer: string;
  busy: boolean;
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

  async function copy(id: string, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      setTimeout(() => setCopiedId(current => (current === id ? '' : current)), 1500);
    } catch {
      onCopyError();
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
    const next = editText.trim();
    cancelEdit();
    if (next) onResend(id, next);
  }

  return (
    <>
      {!messages.length && empty}
      {messages.map(message => (
        <article className={'message ' + message.role} key={message.id}>
          <div className="message-head">
            <strong>{message.role === 'user' ? 'You' : 'Buddy'}</strong>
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
          {message.role === 'user' && editingId === message.id ? (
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
                <button type="button" className="secondary" disabled={busy || !editText.trim()} onClick={() => saveEdit(message.id)}>
                  Update
                </button>
                <button type="button" className="reset" onClick={cancelEdit}>Cancel</button>
              </div>
            </div>
          ) : message.role === 'assistant' ? (
            <Markdown text={message.content} sources={message.sources} />
          ) : (
            <div className="plain">{message.content}</div>
          )}
          {!!message.sources?.length && (
            <div className="markdown web-sources">
              <strong>Web sources</strong>
              <ol>
                {message.sources.map(source => (
                  <li key={source.url}>
                    <a href={source.url} target="_blank" rel="noreferrer noopener" title={source.url}>{source.title}</a>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </article>
      ))}
      {answer && (
        <article className="message assistant">
          <strong>Buddy</strong>
          <Markdown text={answer} />
        </article>
      )}
    </>
  );
}
