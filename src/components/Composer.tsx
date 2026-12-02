import { useRef } from 'react';
import { supportedExtensions, type Attachment, type KeySource } from '../../shared/protocol';
import type { AttachedImage } from '../types';

const acceptTypes = supportedExtensions.join(',');

/** Clipboard images arrive as `image.png`; give them a recognizable name. */
const pastedName = (file: File) => (!file.name || /^image\.\w+$/i.test(file.name) ? 'Pasted image.jpg' : file.name);

/** The panel footer: attachment chips, error and status lines, the message box, and chat actions. */
export function Composer(props: {
  hidden: boolean;
  draft: string;
  onDraft: (text: string) => void;
  files: Attachment[];
  /** Images waiting to be sent with the next message. */
  images: AttachedImage[];
  busy: boolean;
  sending: boolean;
  attaching: boolean;
  error: string;
  status: string;
  showJump: boolean;
  searchKeySource?: KeySource;
  hasMessages: boolean;
  onJump: () => void;
  onSend: (text: string, search: boolean) => void;
  onStop: () => void;
  onAttach: (files: File[]) => void;
  onRemoveFile: (name: string) => void;
  onRemoveImage: (id: string) => void;
  onClipboard: () => void;
  onExport: () => void;
  onNewChat: () => void;
}) {
  const {
    hidden, draft, onDraft, files, images, busy, sending, attaching, error, status, showJump, searchKeySource, hasMessages,
    onJump, onSend, onStop, onAttach, onRemoveFile, onRemoveImage, onClipboard, onExport, onNewChat,
  } = props;
  const canSend = Boolean(draft.trim()) || images.length > 0;
  const picker = useRef<HTMLInputElement>(null);
  const noSearchKey = searchKeySource === 'none';

  return (
    <footer hidden={hidden}>
      {showJump && <button type="button" className="jump" onClick={onJump}>↓ Latest</button>}
      {!!images.length && (
        <div className="pending-images" aria-label="Images to send with your next message">
          {images.map(image => (
            <div className="pending-image" key={image.id} title={`${image.name} · ${image.width}×${image.height} · sent with your next message`}>
              {image.url ? <img src={image.url} alt={image.name} /> : <span className="pending-name">🖼 {image.name}</span>}
              <button type="button" disabled={sending} aria-label={'Remove image ' + image.name} onClick={() => onRemoveImage(image.id)}>×</button>
            </div>
          ))}
        </div>
      )}
      {!!files.length && (
        <div className="attachments" aria-label="Attached documents">
          {files.map(file => (
            <div className="attachment" key={file.name}>
              <span
                title={file.characters.toLocaleString() + ' characters · available for this whole session'
                  + (file.excerpted ? ' · relevant excerpts selected per question' : '')}
              >
                📄 {file.name}{file.excerpted ? ' (excerpts)' : ''}
              </span>
              <button disabled={busy} aria-label={'Remove ' + file.name} onClick={() => onRemoveFile(file.name)}>×</button>
            </div>
          ))}
        </div>
      )}
      {error && <div role="alert" className="error">{error}</div>}
      <div className="status" role="status">{status}</div>
      <form className="composer" onSubmit={event => { event.preventDefault(); if (canSend) onSend(draft, false); }}>
        <input
          type="file"
          hidden
          ref={picker}
          multiple
          accept={acceptTypes}
          onChange={event => {
            onAttach(Array.from(event.currentTarget.files ?? []));
            event.currentTarget.value = '';
          }}
        />
        <button
          type="button"
          className="icon"
          disabled={busy}
          title="Ask about copied text or a screenshot (global shortcut Ctrl/Cmd+Shift+C)"
          aria-label="Ask about copied text or screenshot"
          onClick={onClipboard}
        >
          ⧉
        </button>
        <button
          type="button"
          className="icon"
          disabled={busy}
          title="Attach a PDF, image, or text file"
          aria-label="Attach PDF, image, or text file"
          onClick={() => picker.current?.click()}
        >
          ＋
        </button>
        <textarea
          aria-label="Your message"
          rows={2}
          placeholder={images.length ? 'Ask about the image… (or just press Send)' : 'Ask a question…'}
          value={draft}
          readOnly={sending}
          onChange={event => onDraft(event.target.value)}
          onPaste={event => {
            const images = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/'));
            if (!images.length) return;
            // Pasting a screenshot attaches it; text that came along with it is still pasted.
            if (!event.clipboardData.getData('text/plain')) event.preventDefault();
            onAttach(images.map(file => new File([file], pastedName(file), { type: file.type })));
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (canSend) onSend(draft, false);
            }
          }}
        />
        {sending || attaching ? (
          <button type="button" className="primary" onClick={onStop}>{attaching ? 'Cancel' : 'Stop'}</button>
        ) : (
          <button className="primary" disabled={busy || !canSend}>Send</button>
        )}
      </form>
      <div className="chat-actions">
        <button
          type="button"
          className="secondary"
          disabled={busy || !draft.trim()}
          title={noSearchKey
            ? 'Add a Tavily API key in Settings to use Web search'
            : draft.trim().length > 400
              ? 'Long questions are condensed to a 400-character search query'
              : 'Search the web with Tavily'}
          aria-describedby="web-search-provider"
          onClick={() => onSend(draft, true)}
        >
          Web search
        </button>
        <span className="search-provider" id="web-search-provider">
          {noSearchKey ? 'Add Tavily key in Settings' : 'Powered by Tavily'}
        </span>
        <div className="spacer" />
        {hasMessages && (
          <>
            <button type="button" className="reset" disabled={busy} onClick={onExport}>Export</button>
            <button type="button" className="reset" disabled={busy} title="Start a new chat (this one stays in Chats)" onClick={onNewChat}>
              New chat
            </button>
          </>
        )}
      </div>
    </footer>
  );
}
