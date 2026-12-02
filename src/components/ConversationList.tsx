import { useState } from 'react';
import type { ConversationSummary } from '../../shared/protocol';
import { maxTitleLength } from '../../shared/protocol';
import { relativeTime } from '../format';

/** Saved conversations: search, open, rename, and delete (with confirmation). */
export function ConversationList({ conversations, currentId, busy, onOpen, onNew, onRename, onDelete }: {
  conversations: ConversationSummary[];
  currentId: string;
  busy: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [renamingId, setRenamingId] = useState('');
  const [renameText, setRenameText] = useState('');
  const [deletingId, setDeletingId] = useState('');

  const needle = query.trim().toLowerCase();
  const visible = needle ? conversations.filter(item => item.title.toLowerCase().includes(needle)) : conversations;

  function startRename(item: ConversationSummary) {
    setDeletingId('');
    setRenamingId(item.id);
    setRenameText(item.title);
  }

  function finishRename(save: boolean) {
    if (save && busy) return;
    if (save && renamingId) onRename(renamingId, renameText);
    setRenamingId('');
    setRenameText('');
  }

  return (
    <section className="chats" aria-label="Chats">
      <div className="chats-head">
        <h2>Chats</h2>
        <button type="button" className="secondary" disabled={busy} onClick={onNew}>＋ New chat</button>
      </div>
      {conversations.length > 0 && (
        <input
          type="search"
          className="chats-search"
          aria-label="Search chats"
          placeholder="Search chats…"
          value={query}
          onChange={event => setQuery(event.target.value)}
        />
      )}
      {busy && <p className="hint">Wait for the current task to finish before changing chats.</p>}
      {!conversations.length && <p className="hint">Your conversations are saved here automatically.</p>}
      {conversations.length > 0 && !visible.length && <p className="hint">No chats match “{query.trim()}”.</p>}
      <ul className="chat-list">
        {visible.map(item => (
          <li key={item.id} className={'chat-item' + (item.id === currentId ? ' current' : '')}>
            {renamingId === item.id ? (
              <form className="chat-rename" onSubmit={event => { event.preventDefault(); finishRename(true); }}>
                <input
                  aria-label="Chat title"
                  maxLength={maxTitleLength}
                  value={renameText}
                  autoFocus
                  onChange={event => setRenameText(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      finishRename(false);
                    }
                  }}
                />
                <button type="submit" className="msg-action" disabled={busy}>Save</button>
                <button type="button" className="msg-action" onClick={() => finishRename(false)}>Cancel</button>
              </form>
            ) : deletingId === item.id ? (
              <div className="chat-confirm" role="alert">
                <span>Delete “{item.title}”?</span>
                <button type="button" className="danger-btn" disabled={busy} onClick={() => { setDeletingId(''); onDelete(item.id); }}>Delete</button>
                <button type="button" className="reset" onClick={() => setDeletingId('')}>Cancel</button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className="chat-open"
                  disabled={busy}
                  aria-current={item.id === currentId ? 'true' : undefined}
                  onClick={() => onOpen(item.id)}
                >
                  <span className="chat-title">{item.title}</span>
                  <span className="chat-meta">
                    {relativeTime(item.savedAt)} · {item.messageCount} message{item.messageCount === 1 ? '' : 's'}
                  </span>
                </button>
                <button type="button" className="msg-action" disabled={busy} aria-label={'Rename ' + item.title} title="Rename" onClick={() => startRename(item)}>
                  Rename
                </button>
                <button
                  type="button"
                  className="msg-action"
                  aria-label={'Delete ' + item.title}
                  title="Delete"
                  disabled={busy}
                  onClick={() => { setRenamingId(''); setDeletingId(item.id); }}
                >
                  ×
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
