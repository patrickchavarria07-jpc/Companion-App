import { useRef, useState } from 'react';
import { documentSummaryPrompt, supportedExtensions, type Attachment, type KeySource } from '../../shared/protocol';
import type { AttachedImage, CaptureAction } from '../types';

const acceptTypes = supportedExtensions.join(',');
const captureActions = [
  { id: 'explain', label: 'Explain', title: 'Explain what is shown in this screenshot' },
  { id: 'copy', label: 'Copy text', title: 'Read this screenshot and copy the text' },
  { id: 'translate', label: 'Translate', title: 'Translate the text in this screenshot into English' },
] satisfies { id: CaptureAction; label: string; title: string }[];

function ToolIcon({ name }: { name: 'attach' | 'clipboard' | 'capture' | 'microphone' | 'search' | 'send' }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {name === 'attach' && <path d="M12 5v14M5 12h14" />}
      {name === 'clipboard' && <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V4H4v12h4" /></>}
      {name === 'capture' && <><circle cx="12" cy="12" r="6" /><path d="M12 3v6m0 6v6M3 12h6m6 0h6" /></>}
      {name === 'microphone' && <><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-3 0h6" /></>}
      {name === 'search' && <><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></>}
      {name === 'send' && <path d="M12 19V5m-6 6 6-6 6 6" />}
    </svg>
  );
}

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
  copyingCapture: boolean;
  attaching: boolean;
  error: string;
  status: string;
  recording: boolean;
  transcribing: boolean;
  showJump: boolean;
  searchKeySource?: KeySource;
  hasMessages: boolean;
  onJump: () => void;
  onSend: (text: string, search: boolean) => void;
  onStop: () => void;
  onRecord: () => void;
  onStopRecording: () => void;
  onAttach: (files: File[]) => void;
  onRemoveFile: (id: string) => void;
  onRemoveImage: (id: string) => void;
  onClipboard: () => void;
  onCapture: () => void;
  onCaptureAction: (action: CaptureAction, image: AttachedImage) => void;
  onExport: () => void;
  onNewChat: () => void;
}) {
  const {
    hidden, draft, onDraft, files, images, busy, sending, copyingCapture, attaching, error, status, recording, transcribing, showJump, searchKeySource, hasMessages,
    onJump, onSend, onStop, onRecord, onStopRecording, onAttach, onRemoveFile, onRemoveImage, onClipboard, onCapture, onCaptureAction, onExport, onNewChat,
  } = props;
  const hasAttachments = files.length > 0 || images.length > 0;
  const canSend = Boolean(draft.trim()) || hasAttachments;
  const picker = useRef<HTMLInputElement>(null);
  const noSearchKey = searchKeySource === 'none';
  const [searchEnabled, setSearchEnabled] = useState(false);
  const useSearch = searchEnabled && !noSearchKey;

  function submit() {
    if (!busy && canSend) onSend(draft, useSearch);
  }

  return (
    <footer hidden={hidden}>
      {showJump && <button type="button" className="jump" onClick={onJump}>↓ Latest</button>}
      {!!images.length && (
        <div className="pending-images" aria-label="Images to send with your next message">
          {images.map(image => {
            const thumbnail = (
              <div className="pending-image" key={image.id} title={`${image.name} · ${image.width}×${image.height} · sent with your next message`}>
                {image.url ? <img src={image.url} alt={image.name} /> : <span className="pending-name">🖼 {image.name}</span>}
                <button type="button" disabled={sending || copyingCapture} aria-label={'Remove image ' + image.name} onClick={() => onRemoveImage(image.id)}>×</button>
              </div>
            );
            if (image.source !== 'capture') return thumbnail;
            return (
              <div className="capture-preview" key={image.id}>
                {thumbnail}
                <div className="capture-actions" role="group" aria-label="Eagle Eye quick actions">
                  {captureActions.map(({ id, label, title }) => (
                    <button type="button" key={id} className="secondary" title={title} disabled={busy}
                      onClick={() => onCaptureAction(id, image)}>{label}</button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {!!files.length && (
        <div className="attachments" aria-label="Attached documents">
          {files.map(file => (
            <div className="attachment" key={file.id}>
              <span
                title={file.characters.toLocaleString() + ' characters · sent with your next message'
                  + (file.excerpted ? ' · relevant excerpts selected per question' : '')}
              >
                📄 {file.name}{file.excerpted ? ' (excerpts)' : ''}
              </span>
              <button disabled={busy} aria-label={'Remove ' + file.name} onClick={() => onRemoveFile(file.id)}>×</button>
            </div>
          ))}
        </div>
      )}
      {hasAttachments && (
        <button type="button" className="secondary summarize-attachments" disabled={busy}
          onClick={() => onSend(files.length
            ? documentSummaryPrompt
            : 'Describe the attached images and point out anything notable, including any text, data, or charts.', false)}
        >
          Summarize attachments
        </button>
      )}
      {error && <div role="alert" className="error">{error}</div>}
      <div className="status" role="status">{status}</div>
      <form className={'composer' + (useSearch ? ' search-enabled' : '')} onSubmit={event => { event.preventDefault(); submit(); }}>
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
        <textarea
          id="chat-message"
          aria-label="Your message"
          aria-describedby="composer-help"
          rows={2}
          placeholder={images.length ? 'Ask about the image… (or just press Send)' : 'Message Agila…'}
          value={draft}
          readOnly={sending || transcribing}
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
              submit();
            }
          }}
        />
        <div className="composer-toolbar">
          <div className="composer-tools">
            <button
              type="button"
              className={'icon voice-record' + (recording ? ' is-recording' : '')}
              disabled={busy && !recording && !transcribing}
              title={recording ? 'Stop recording' : transcribing ? 'Cancel transcription' : 'Record with local Whisper'}
              aria-label={recording ? 'Stop recording' : transcribing ? 'Cancel transcription' : 'Record with local Whisper'}
              aria-pressed={recording}
              onClick={() => { if (recording || transcribing) onStopRecording(); else onRecord(); }}
            ><ToolIcon name="microphone" /></button>
            <button
              type="button" className="icon" disabled={busy}
              title="Attach a PDF, Office file, image, or text file" aria-label="Attach PDF, Office file, image, or text file"
              onClick={() => picker.current?.click()}
            ><ToolIcon name="attach" /></button>
            <button
              type="button" className="icon" disabled={busy}
              title="Ask about copied text or a screenshot (Ctrl/Cmd+Shift+C)" aria-label="Ask about copied text or screenshot"
              onClick={onClipboard}
            ><ToolIcon name="clipboard" /></button>
            <button
              type="button" className="icon" disabled={busy}
              title="Eagle Eye: Capture region (Ctrl/Cmd+Shift+E)" aria-label="Eagle Eye: Capture region"
              onClick={onCapture}
            ><ToolIcon name="capture" /></button>
            <span className="tool-divider" aria-hidden="true" />
            <button
              type="button" className="search-toggle" disabled={busy || noSearchKey}
              aria-pressed={useSearch} aria-describedby="web-search-provider"
              title={noSearchKey ? 'Add a Tavily API key in Settings to use Web search' : useSearch
                ? 'Web search is on · Powered by Tavily. Click to turn off.'
                : 'Search the web with Tavily. Turn on, then send your message.'}
              onClick={() => setSearchEnabled(current => !current)}
            ><ToolIcon name="search" /><span>Web search</span><span className="search-dot" aria-hidden="true" /></button>
          </div>
          {sending || copyingCapture || attaching ? (
            <button type="button" className="primary stop" onClick={onStop}>{attaching ? 'Cancel' : 'Stop'}</button>
          ) : (
            <button type="submit" className="primary send" disabled={busy || !canSend} title="Send message (Enter)">
              <ToolIcon name="send" />Send
            </button>
          )}
        </div>
      </form>
      <span className="sr-only" id="web-search-provider">
        {noSearchKey ? 'Add a Tavily key in Settings to enable Web search.' : 'Powered by Tavily. When enabled, Send and Enter search the web.'}
      </span>
      <div className="composer-meta">
        <span id="composer-help">Enter to send · Shift+Enter for a new line</span>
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
