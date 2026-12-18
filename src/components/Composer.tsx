import { useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { documentSummaryPrompt, supportedExtensions, type Attachment, type KeySource } from '../../shared/protocol';
import type { AttachedImage, CaptureAction } from '../types';

const acceptTypes = supportedExtensions.join(',');
const captureActions = [
  { id: 'explain', label: 'Explain', title: 'Explain what is shown in this screenshot' },
  { id: 'copy', label: 'Copy text', title: 'Read this screenshot and copy the text' },
  { id: 'translate', label: 'Translate', title: 'Translate the text in this screenshot into English' },
] satisfies { id: CaptureAction; label: string; title: string }[];

export type PushToTalkControls = {
  active: boolean;
  starting: boolean;
  supported: boolean;
  error: string;
  status: string;
  start: () => void;
  stop: () => void;
};

function ToolIcon({ name }: { name: 'attach' | 'clipboard' | 'capture' | 'microphone' | 'search' | 'send' }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {name === 'attach' && <path d="M12 5v14M5 12h14" />}
      {name === 'clipboard' && <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V4H4v12h4" /></>}
      {name === 'capture' && <><circle cx="12" cy="12" r="6" /><path d="M12 3v6m0 6v6M3 12h6m6 0h6" /></>}
      {name === 'microphone' && <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8" /></>}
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
  voice?: PushToTalkControls;
  showJump: boolean;
  searchKeySource?: KeySource;
  hasMessages: boolean;
  onJump: () => void;
  onSend: (text: string, search: boolean) => void;
  onStop: () => void;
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
    hidden, draft, onDraft, files, images, busy, sending, copyingCapture, attaching, error, status, voice, showJump, searchKeySource, hasMessages,
    onJump, onSend, onStop, onAttach, onRemoveFile, onRemoveImage, onClipboard, onCapture, onCaptureAction, onExport, onNewChat,
  } = props;
  const hasAttachments = files.length > 0 || images.length > 0;
  const canSend = !voice?.active && (Boolean(draft.trim()) || hasAttachments);
  const picker = useRef<HTMLInputElement>(null);
  const voicePointer = useRef<{ x: number; y: number; startedAt: number; wasActive: boolean; moved: boolean } | null>(null);
  const noSearchKey = searchKeySource === 'none';
  const [searchEnabled, setSearchEnabled] = useState(false);
  const useSearch = searchEnabled && !noSearchKey;

  function voicePointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!voice || event.button !== 0 || !voice.supported || (busy && !voice.active)) return;
    voicePointer.current = {
      x: event.clientX, y: event.clientY, startedAt: Date.now(), wasActive: voice.active, moved: false,
    };
    if (!voice.active) voice.start();
  }

  function voicePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const pointer = voicePointer.current;
    if (!pointer) return;
    if (Math.abs(event.clientX - pointer.x) > 8 || Math.abs(event.clientY - pointer.y) > 8) pointer.moved = true;
  }

  function voicePointerUp() {
    const pointer = voicePointer.current;
    if (!pointer || !voice) return;
    voicePointer.current = null;
    // A short click is a start/stop toggle; a held press finishes when released.
    if (pointer.wasActive || pointer.moved || Date.now() - pointer.startedAt >= 250) voice.stop();
  }

  function voicePointerCancel() {
    voicePointer.current = null;
    voice?.stop();
  }

  function voiceClick(event: ReactMouseEvent<HTMLButtonElement>) {
    // Pointer presses are handled above; detail 0 is the keyboard/assistive-technology click.
    if (event.detail !== 0 || !voice) return;
    if (voice.active) voice.stop();
    else voice.start();
  }

  function submit() {
    if (!busy && !voice?.active && canSend) onSend(draft, useSearch);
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
      {voice?.error && <div role="alert" className="error voice-error">{voice.error}</div>}
      <div className="status" role="status">
        {status}{voice?.status ? `${status ? ' · ' : ''}${voice.status}` : ''}
      </div>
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
          placeholder={voice?.active ? 'Listening…' : images.length ? 'Ask about the image… (or just press Send)' : 'Message Agila…'}
          value={draft}
          readOnly={sending || Boolean(voice?.active)}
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
            {voice && (
              <button
                type="button"
                className={'icon push-to-talk' + (voice.active ? ' is-active' : '')}
                disabled={!voice.supported || (busy && !voice.active)}
                aria-label={voice.active ? 'Stop push to talk' : 'Push to talk'}
                aria-pressed={voice.active}
                aria-busy={voice.starting}
                title={voice.supported
                  ? voice.active ? 'Listening — click or release to finish' : 'Hold to talk, or click to start and stop'
                  : 'Voice input is not supported in this app'}
                onPointerDown={voicePointerDown}
                onPointerMove={voicePointerMove}
                onPointerUp={voicePointerUp}
                onPointerCancel={voicePointerCancel}
                onClick={voiceClick}
              ><ToolIcon name="microphone" /></button>
            )}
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
        <span id="composer-help">Enter to send · Shift+Enter for a new line{voice ? ' · Hold mic to talk' : ''}</span>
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
