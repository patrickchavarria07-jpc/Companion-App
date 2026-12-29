import { useEffect, useRef, useState } from 'react';
import { documentSummaryPrompt, supportedExtensions, type AgentRepository, type Attachment, type AudioPayload, type KeySource } from '../../shared/protocol';
import type { AttachedImage, CaptureAction } from '../types';

const acceptTypes = supportedExtensions.join(',');
/** GitHub repository glyph for the Agent repo button (icon-only until a repo is chosen). */
const repoIcon = new URL('../../assets/repo-icon.png', import.meta.url).href;
const captureActions = [
  { id: 'explain', label: 'Explain', title: 'Explain what is shown in this screenshot' },
  { id: 'copy', label: 'Copy text', title: 'Read this screenshot and copy the text' },
  { id: 'translate', label: 'Translate', title: 'Translate the text in this screenshot into English' },
] satisfies { id: CaptureAction; label: string; title: string }[];

function ToolIcon({ name }: { name: 'attach' | 'clipboard' | 'capture' | 'search' | 'send' | 'microphone' }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {name === 'attach' && <path d="M12 5v14M5 12h14" />}
      {name === 'clipboard' && <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V4H4v12h4" /></>}
      {name === 'capture' && <><circle cx="12" cy="12" r="6" /><path d="M12 3v6m0 6v6M3 12h6m6 0h6" /></>}
      {name === 'search' && <><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></>}
      {name === 'send' && <path d="M12 19V5m-6 6 6-6 6 6" />}
      {name === 'microphone' && <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8" /></>}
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
  showJump: boolean;
  searchKeySource?: KeySource;
  voiceEnabled: boolean;
  voiceAudio: AudioPayload | null;
  voiceRecording: boolean;
  voiceStarting: boolean;
  voiceProcessing: boolean;
  agentMode: boolean;
  agentBusy: boolean;
  agentRepository: AgentRepository | null;
  canInteractWithAgent: boolean;
  agentWorkspaceActive: boolean;
  agentWorkspaceAppliedLocally: boolean;
  agentWorkspaceReadOnlySnapshot: boolean;
  hasMessages: boolean;
  /** `Provider · model` shown in the composer's model pill; omitted hides the pill. */
  modelLabel?: string;
  /** Formatted token usage for the last chat reply, shown beside the model pill. */
  usageLabel?: string;
  /** Models offered in the pill's menu: provider suggestions plus any custom current model. */
  modelOptions?: string[];
  /** Currently selected model id, highlighted in the pill menu. */
  selectedModel?: string;
  /** Picks (and persists) a model from the pill menu. Without it, the pill opens Settings. */
  onSelectModel?: (model: string) => void;
  /** Opens Settings (provider, API keys, custom models); also the pill menu's footer action. */
  onOpenModelSettings?: () => void;
  onJump: () => void;
  onSend: (text: string, search: boolean, audio?: AudioPayload) => void;
  onAgentModeChange: (enabled: boolean) => void;
  onChooseAgentRepository: () => void;
  onOpenGitHubPicker: () => void;
  onAgentSend: (task: string, search: boolean) => void;
  onVoiceStart: () => void;
  onVoiceStop: () => void;
  onVoiceCancel: () => void;
  onRemoveVoice: () => void;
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
    hidden, draft, onDraft, files, images, busy, sending, copyingCapture, attaching, error, status, showJump, searchKeySource,
    voiceEnabled, voiceAudio, voiceRecording, voiceStarting, voiceProcessing,
    agentMode, agentBusy, agentRepository, canInteractWithAgent, agentWorkspaceActive, agentWorkspaceAppliedLocally, agentWorkspaceReadOnlySnapshot, hasMessages,
    modelLabel, usageLabel, modelOptions = [], selectedModel, onSelectModel, onOpenModelSettings,
    onJump, onSend, onAgentModeChange, onChooseAgentRepository, onOpenGitHubPicker, onAgentSend,
    onVoiceStart, onVoiceStop, onVoiceCancel, onRemoveVoice, onStop, onAttach, onRemoveFile, onRemoveImage,
    onClipboard, onCapture, onCaptureAction, onExport, onNewChat,
  } = props;
  const hasAttachments = files.length > 0 || images.length > 0;
  const voiceBusy = voiceRecording || voiceStarting || voiceProcessing;
  const composerBusy = busy || voiceBusy || agentBusy;
  const agentWorkspaceLocked = agentMode && agentWorkspaceActive && !canInteractWithAgent;
  const agentReadOnlyFollowUp = agentWorkspaceReadOnlySnapshot || agentWorkspaceAppliedLocally;
  const agentSubmitLabel = !agentWorkspaceActive
    ? 'Run task'
    : !canInteractWithAgent
      ? 'PR created'
      : agentReadOnlyFollowUp ? 'Ask Agent' : 'Continue task';
  const agentSubmitTitle = !agentWorkspaceActive
    ? 'Run task in the selected repository'
    : agentWorkspaceAppliedLocally
      ? 'Ask a read-only question about the changes already applied to your checkout'
      : agentWorkspaceReadOnlySnapshot
        ? 'Continue the read-only inspection of the current checkout'
        : canInteractWithAgent
          ? 'Continue in the current isolated workspace'
          : 'Discard the local workspace before starting a new task';
  const canSend = agentMode
    ? (Boolean(draft.trim()) || hasAttachments || Boolean(voiceAudio)) && Boolean(agentRepository) && canInteractWithAgent
    : Boolean(draft.trim()) || hasAttachments || Boolean(voiceAudio);
  const picker = useRef<HTMLInputElement>(null);
  const modelPillRef = useRef<HTMLButtonElement>(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const noSearchKey = searchKeySource === 'none';
  const [searchEnabled, setSearchEnabled] = useState(false);
  const useSearch = searchEnabled && !noSearchKey;
  // A menu left open while a send/save starts would be stale (and its controls disabled).
  useEffect(() => { if (composerBusy) setModelMenuOpen(false); }, [composerBusy]);

  function submit() {
    if (composerBusy || !canSend) return;
    if (agentMode) onAgentSend(draft, useSearch);
    else if (voiceAudio) onSend(draft, useSearch, voiceAudio);
    else onSend(draft, useSearch);
  }

  const voiceTitle = !voiceEnabled
    ? 'Voice input requires Gemini. Switch to Gemini in Settings.'
    : voiceAudio
      ? 'Send or remove the pending voice message before recording another.'
      : voiceRecording
        ? 'Release to send · Escape to cancel'
        : voiceStarting
          ? 'Requesting microphone access…'
          : 'Hold to talk · Release to send · Ctrl/Cmd+Shift+V toggles';

  // Shown in full as the ⓘ tooltip next to the repository button (see the mode bar below).
  // Kept state-specific here rather than as a visible note, so Agent mode stays one row tall.
  const agentScopeInfo = !agentWorkspaceActive
    ? 'Only this repository is in scope. Relevant code and approved check output may be sent to your selected model; running checks requires approval. Agent mode needs a model that supports tools (function calling).'
    : agentWorkspaceAppliedLocally
      ? 'The changes are applied to your checkout. Read-only Agent questions remain available; commit or stash the edits, then discard this workspace before another Agent edit.'
      : agentWorkspaceReadOnlySnapshot
        ? 'Read-only follow-ups inspect the current checkout, including local edits. Close this inspection, then commit or stash before starting an Agent edit.'
        : canInteractWithAgent
          ? 'Follow-ups stay in this isolated workspace. Switch repository to choose another; Agila will ask before removing this local workspace.'
          : 'A pull request already exists. Switching removes only this local worktree; the pull request stays on GitHub.';

  return (
    <footer hidden={hidden}>
      {/* Rendered only when it has something to say: an always-present empty strip reserved 24px
          that, in Agent mode's already-tall composer, came straight out of the conversation area. */}
      {(status || showJump) && (
        <div className="status-strip">
          <div className="status" role="status">{status}</div>
          {showJump && <button type="button" className="jump" onClick={onJump}>↓ Latest</button>}
        </div>
      )}
      {!!images.length && (
        <div className="pending-images" aria-label="Images to send with your next message">
          {images.map(image => {
            const thumbnail = (
              <div className="pending-image" key={image.id} title={`${image.name} · ${image.width}×${image.height} · sent with your next message`}>
                {image.url ? <img src={image.url} alt={image.name} /> : <span className="pending-name">🖼 {image.name}</span>}
                <button type="button" disabled={composerBusy || copyingCapture} aria-label={'Remove image ' + image.name} onClick={() => onRemoveImage(image.id)}>×</button>
              </div>
            );
            if (image.source !== 'capture') return thumbnail;
            return (
              <div className="capture-preview" key={image.id}>
                {thumbnail}
                <div className="capture-actions" role="group" aria-label="Eagle Eye quick actions">
                  {captureActions.map(({ id, label, title }) => (
                    <button type="button" key={id} className="secondary" title={title} disabled={composerBusy || agentWorkspaceLocked}
                      onClick={() => onCaptureAction(id, image)}>{label}</button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {voiceAudio && (
        <div className="attachments" aria-label="Voice message to send">
          <div className="attachment voice-attachment">
            <span>🎙 Voice message · ready to send</span>
            <button type="button" disabled={busy} aria-label="Remove voice message" onClick={onRemoveVoice}>×</button>
          </div>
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
              <button disabled={composerBusy} aria-label={'Remove ' + file.name} onClick={() => onRemoveFile(file.id)}>×</button>
            </div>
          ))}
        </div>
      )}
      {hasAttachments && (
        <button type="button" className="secondary summarize-attachments" disabled={composerBusy || agentWorkspaceLocked}
          onClick={() => {
            const prompt = files.length
              ? documentSummaryPrompt
              : 'Describe the attached images and point out anything notable, including any text, data, or charts.';
            if (agentMode) onAgentSend(prompt, false);
            else onSend(prompt, false);
          }}
        >
          Summarize attachments
        </button>
      )}
      {error && <div role="alert" className="error">{error}</div>}
      <form className={'composer' + (useSearch ? ' search-enabled' : '') + (agentMode ? ' agent-mode' : '')} onSubmit={event => { event.preventDefault(); submit(); }}>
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
        {/*
          Single-row mode bar in both modes — model pill on the left, token usage beside it,
          Chat/Agent on the right — so toggling modes never moves them. Agent mode adds two
          compact controls after the pill: the repository button (repo icon only before a repo is
          chosen, then the real name, truncated if needed, since which repo Agent is scoped to
          is safety-relevant) and an ⓘ whose tooltip carries the scope/privacy text that used
          to be a visible multi-line note. GitHub lives in the toolbar (next to the send arrow) so
          this row stays uncrowded at minimum panel width.
        */}
        <div className="composer-mode-bar">
          <div className="composer-mode-primary">
            {modelLabel && (
              <span
                className="model-menu-wrap"
                onBlur={event => {
                  if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                    setModelMenuOpen(false);
                  }
                }}
                onKeyDown={event => { if (event.key === 'Escape') setModelMenuOpen(false); }}
              >
                <button
                  type="button"
                  ref={modelPillRef}
                  className="model-pill"
                  disabled={composerBusy || (!onSelectModel && !onOpenModelSettings)}
                  aria-haspopup={onSelectModel ? 'listbox' : undefined}
                  aria-expanded={onSelectModel ? modelMenuOpen : undefined}
                  onClick={() => { if (onSelectModel) setModelMenuOpen(open => !open); else onOpenModelSettings?.(); }}
                  title={onSelectModel ? `${modelLabel} · Choose model` : `${modelLabel} · Change model in Settings`}
                  aria-label={onSelectModel ? `Model: ${modelLabel}. Choose a different model.` : `Model: ${modelLabel}. Open Settings to change it.`}
                >
                  <span className="model-pill-spark" aria-hidden="true">✦</span>
                  <span className="model-pill-label">{modelLabel}</span>
                  {(onSelectModel || onOpenModelSettings) && (
                    <span className="model-pill-chevron" aria-hidden="true">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
                    </span>
                  )}
                </button>
                {onSelectModel && modelMenuOpen && (
                  <ul className="model-menu" role="listbox" aria-label="Models">
                    <li className="model-menu-header" role="presentation"><span>{modelLabel.split(' · ')[0]}</span></li>
                    {modelOptions.length ? modelOptions.map(model => (
                      <li key={model} role="option" aria-selected={model === selectedModel}>
                        <button
                          type="button"
                          className={model === selectedModel ? 'is-selected' : ''}
                          disabled={composerBusy}
                          onClick={() => {
                            setModelMenuOpen(false);
                            onSelectModel(model);
                            modelPillRef.current?.focus();
                          }}
                        >{model}</button>
                      </li>
                    )) : (
                      <li className="model-menu-empty"><span>No model set</span></li>
                    )}
                    {onOpenModelSettings && (
                      <li className="model-menu-footer">
                        <button
                          type="button"
                          disabled={composerBusy}
                          onClick={() => { setModelMenuOpen(false); onOpenModelSettings(); }}
                        >Model settings…</button>
                      </li>
                    )}
                  </ul>
                )}
              </span>
            )}
            {usageLabel && <span className="composer-tokens" title={`Token usage for the last reply: ${usageLabel}`}>· {usageLabel}</span>}
            {agentMode && (
              <>
                <button
                  type="button"
                  className="agent-repository"
                  disabled={composerBusy}
                  onClick={onChooseAgentRepository}
                  aria-label={agentRepository ? `Switch repository, currently ${agentRepository.name}` : 'Choose a repository'}
                  title={agentWorkspaceActive
                    ? 'Choose another repository. Agila will ask before removing this local Agent workspace.'
                    : agentRepository?.path ?? 'Choose a Git repository'}
                >
                  <img className="agent-repository-icon" src={repoIcon} alt="" aria-hidden="true" draggable={false} />
                  {agentRepository && <span className="agent-repository-name">{agentRepository.name}</span>}
                  {agentRepository && (
                    <span aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg></span>
                  )}
                </button>
                <button
                  type="button"
                  className="agent-scope-info"
                  title={agentScopeInfo}
                  aria-label="Agent scope and privacy information"
                ><span aria-hidden="true">ⓘ</span></button>
              </>
            )}
            <div className="mode-switch" role="group" aria-label="Conversation mode">
              <button type="button" className={!agentMode ? 'is-selected' : ''} aria-pressed={!agentMode}
                disabled={composerBusy} onClick={() => onAgentModeChange(false)}>Chat</button>
              <button type="button" className={agentMode ? 'is-selected' : ''} aria-pressed={agentMode}
                disabled={composerBusy || (!agentMode && (hasAttachments || Boolean(voiceAudio)))}
                title={!agentMode && (hasAttachments || voiceAudio) ? 'Send or remove attachments before switching to Agent mode.' : 'Work on a selected Git repository'}
                onClick={() => onAgentModeChange(true)}>Agent</button>
            </div>
          </div>
        </div>
        <textarea
          id="chat-message"
          aria-label="Your message"
          aria-describedby="composer-help"
          rows={2}
          placeholder={agentWorkspaceLocked
            ? agentWorkspaceAppliedLocally ? 'Commit or stash local changes, then discard this workspace…' : 'Discard the local workspace to start a new task…'
            : agentMode && agentWorkspaceActive
              ? agentWorkspaceAppliedLocally
                ? 'Ask a read-only question about the applied changes…'
                : agentWorkspaceReadOnlySnapshot ? 'Ask a read-only follow-up about this checkout…' : 'Describe a follow-up task for this workspace…'
              : agentMode ? 'Describe a task for this repository…'
                : voiceAudio ? 'Add a note to your voice message…'
                  : images.length ? 'Ask about the image… (or just press Send)' : 'Message Agila…'}
          value={draft}
          readOnly={sending || voiceBusy || agentBusy || agentWorkspaceLocked}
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
              type="button" className="icon" disabled={composerBusy || agentWorkspaceLocked}
              title="Attach a PDF, Office file, image, or text file" aria-label="Attach PDF, Office file, image, or text file"
              onClick={() => picker.current?.click()}
            ><ToolIcon name="attach" /></button>
            <button
              type="button" className="icon" disabled={composerBusy || agentWorkspaceLocked}
              title="Ask about copied text or a screenshot (Ctrl/Cmd+Shift+C)" aria-label="Ask about copied text or screenshot"
              onClick={onClipboard}
            ><ToolIcon name="clipboard" /></button>
            <button
              type="button" className="icon" disabled={composerBusy || agentWorkspaceLocked}
              title="Eagle Eye: Capture region (Ctrl/Cmd+Shift+E)" aria-label="Eagle Eye: Capture region"
              onClick={onCapture}
            ><ToolIcon name="capture" /></button>
            <span className="voice-control" title={!voiceEnabled ? 'Voice input requires Gemini' : voiceTitle}>
              <button
                type="button"
                className={'icon voice-button' + (voiceRecording ? ' is-recording' : '')}
                disabled={busy || agentWorkspaceLocked || !voiceEnabled || voiceProcessing || Boolean(voiceAudio)}
                aria-label="Push to talk voice input"
                aria-pressed={voiceRecording || voiceStarting}
                title={voiceTitle}
                onKeyDown={event => {
                  if ((event.key !== ' ' && event.key !== 'Enter') || event.repeat) return;
                  event.preventDefault();
                  onVoiceStart();
                }}
                onKeyUp={event => {
                  if (event.key !== ' ' && event.key !== 'Enter') return;
                  event.preventDefault();
                  onVoiceStop();
                }}
                onBlur={onVoiceStop}
                onPointerDown={event => {
                  if (event.button !== 0) return;
                  event.preventDefault();
                  if (Number.isFinite(event.pointerId)) {
                    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Capture may be unavailable in test runtimes. */ }
                  }
                  onVoiceStart();
                }}
                onPointerUp={event => { if (event.button === 0) onVoiceStop(); }}
                onPointerCancel={onVoiceCancel}
              ><ToolIcon name="microphone" /></button>
            </span>
            <span className="tool-divider" aria-hidden="true" />
            <button
              type="button" className="search-toggle" disabled={composerBusy || agentWorkspaceLocked || noSearchKey}
              aria-pressed={useSearch} aria-describedby="web-search-provider"
              title={noSearchKey ? 'Add a Tavily API key in Settings to use Web search' : useSearch
                ? 'Web search is on · Powered by Tavily. Click to turn off.'
                : 'Search the web with Tavily. Turn on, then send your message.'}
              onClick={() => setSearchEnabled(current => !current)}
            ><ToolIcon name="search" /><span>Web search</span><span className="search-dot" aria-hidden="true" /></button>
          </div>
          {/* Arrow-only submit in both modes (Arena-style square button); the action name
              lives in aria-label/title ("Run task", "Continue task", "Send", …). */}
          <div className="composer-main-actions">
            {agentMode && (
              <button type="button" className="github-picker-button" disabled={composerBusy}
                title="Choose a GitHub repository" onClick={onOpenGitHubPicker}>GitHub</button>
            )}
            {agentBusy ? (
              <button type="button" className="primary stop" onClick={onStop}>Stop agent</button>
            ) : voiceRecording || voiceStarting || voiceProcessing ? (
              <button type="button" className="primary stop" onClick={onVoiceCancel}>Cancel voice</button>
            ) : sending || copyingCapture || attaching ? (
              <button type="button" className="primary stop" onClick={onStop}>{attaching ? 'Cancel' : 'Stop'}</button>
            ) : (
              <button type="submit" className="primary send" disabled={composerBusy || !canSend}
                aria-label={agentMode ? agentSubmitLabel : 'Send'}
                title={agentMode ? agentSubmitTitle : 'Send message (Enter)'}>
                <ToolIcon name="send" />
              </button>
            )}
          </div>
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
            <button type="button" className="reset" disabled={composerBusy} onClick={onExport}>Export</button>
            <button type="button" className="reset" disabled={composerBusy} title="Start a new chat (this one stays in Chats)" onClick={onNewChat}>
              New chat
            </button>
          </>
        )}
      </div>
    </footer>
  );
}
