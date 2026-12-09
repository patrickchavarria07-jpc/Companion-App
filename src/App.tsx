import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import { flushSync } from 'react-dom';
import { appName, type Settings } from '../shared/protocol';
import { api, errorText, providerNames } from './api';
import { Bot } from './Bot';
import { Composer } from './components/Composer';
import { ConversationList } from './components/ConversationList';
import { Header } from './components/Header';
import { MessageList } from './components/MessageList';
import { Widget } from './components/Widget';
import { downloadMarkdown, formatTokens } from './format';
import { useActivity } from './hooks/useActivity';
import { busyDropMessage, useAttachments } from './hooks/useAttachments';
import { useAutoScroll } from './hooks/useAutoScroll';
import { useChat, type Restore } from './hooks/useChat';
import { useConversations } from './hooks/useConversations';
import { useWindowDrag } from './hooks/useWindowDrag';
import { SettingsView } from './SettingsView';
import { UpdateNotice } from './components/UpdateNotice';
import type { Theme } from '../shared/themes';
import { ThemeContext } from './theme';
import type { View } from './types';

export default function App() {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>('chat');
  const [settings, setSettings] = useState<Settings>();
  const [themePreview, setThemePreview] = useState<Theme>();
  const theme = (open && view === 'settings' ? themePreview : undefined) ?? settings?.theme ?? 'default';

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    return () => { delete document.documentElement.dataset.theme; };
  }, [theme]);
  const [draft, setDraft] = useState('');
  const [over, setOver] = useState(false);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [updateTarget, setUpdateTarget] = useState<HTMLDivElement | null>(null);

  const activity = useActivity();
  const { pending, setBusy, status, error, setError, setStatus } = activity;
  const { bottom, atBottom, stick, resume, jumpToLatest, onScroll } = useAutoScroll();
  const chat = useChat(activity, settings, isNew => {
    resume();
    setConfirmQuit(false);
    if (isNew) {
      setDraft('');
      attachments.clearImages();
    }
  });
  const attachments = useAttachments(activity, async () => {
    await expand(true);
    setView('chat');
  });
  const conversations = useConversations({
    messages: chat.messages,
    sending: chat.sending,
    files: attachments.files,
    replaceMessages: chat.replace,
    onError: setError,
  });
  const busy = activity.busy || !conversations.ready;

  // Follow new content while the reader is at the bottom of the conversation.
  useEffect(() => {
    if (view === 'chat') stick();
  }, [chat.answer, chat.messages, open, view, stick]);

  const expand = useCallback(async (value: boolean) => {
    try {
      if (value) {
        await api.expand(true);
        resume();
        setOpen(true);
      } else {
        flushSync(() => { setOpen(false); setThemePreview(undefined); });
        await api.expand(false);
      }
    } catch (err) {
      if (!value) setOpen(true);
      setError(errorText(err));
    }
  }, [resume, setError]);
  const drag = useWindowDrag(() => void expand(true));
  // The clipboard-image shortcut listener is registered once, so it calls the latest handler through a ref.
  const clipboardImageRef = useRef<() => void>(() => {});
  const captureImageRef = useRef<(png: Uint8Array) => void>(() => {});

  useEffect(() => {
    void api.settings().then(loaded => {
      setSettings(loaded);
      if (loaded.wasReset) {
        setError('Your settings file was unreadable and was reset to defaults. Open Settings to re-enter saved API keys.');
      }
    }).catch(err => setError(errorText(err)));

    const offOpen = api.onOpen?.(nextOpen => {
      if (nextOpen) resume();
      else setThemePreview(undefined);
      setOpen(nextOpen);
    });
    const offSelection = api.onSelection(text => {
      setDraft(text);
      setView('chat');
      void expand(true);
    });
    const offImage = api.onClipboardImage?.(() => clipboardImageRef.current());
    const offCapture = api.onCaptureImage(png => captureImageRef.current(png));
    return () => {
      offOpen?.();
      offSelection();
      offImage?.();
      offCapture();
    };
  }, [expand, resume, setError]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      if (confirmQuit) setConfirmQuit(false);
      else if (view !== 'chat') setView('chat');
      else void expand(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, confirmQuit, view, expand]);

  function stopActiveWork() {
    chat.stop();
    attachments.cancel();
    api.cancel();
  }

  /** Runs a chat turn and puts the question (and its images) back in the composer if it produced no reply. */
  async function runAndRestore(turn: Promise<Restore | undefined>) {
    const restore = await turn;
    if (!restore) return;
    setDraft(current => current || restore.text);
    if (restore.images) attachments.restoreImages(restore.images);
  }

  /** Sends the composer text together with the images waiting above it. */
  function send(text: string, search = false) {
    if (!conversations.ready) return;
    void runAndRestore(chat.send(text, search, attachments.images));
  }

  async function runExclusive(work: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      await work();
    } catch (err) {
      setError(errorText(err));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  /** Fills the composer from the clipboard or adds its screenshot to the next message. */
  function askClipboard(imageOnly = false) {
    void runExclusive(async () => {
      const text = imageOnly ? '' : await api.clipboard();
      await expand(true);
      setView('chat');
      if (text.trim()) {
        setDraft(text);
        return;
      }
      if (!await attachments.addClipboardImage()) {
        setError('The clipboard is empty. Copy some text or take a screenshot first, then try again.');
      }
    });
  }
  useEffect(() => { clipboardImageRef.current = () => askClipboard(true); });
  useEffect(() => {
    captureImageRef.current = png => {
      flushSync(() => {
        setConfirmQuit(false);
        setOpen(true);
        setView('chat');
      });
      document.getElementById('chat-message')?.focus();
      void attachments.attachScreenshot(png);
    };
  });

  function resetTurnState() {
    setError('');
    setStatus('');
  }

  async function newChat() {
    if (!conversations.ready) return;
    await runExclusive(async () => {
      await conversations.newChat();
      resetTurnState();
      setView('chat');
    });
  }

  async function openConversation(id: string) {
    if (!conversations.ready) return;
    await runExclusive(async () => {
      if (await conversations.open(id)) {
        resetTurnState();
        jumpToLatest();
        setView('chat');
      }
    });
  }

  function requestQuit() {
    if (busy || chat.messages.length > 0 || attachments.files.length > 0 || attachments.images.length > 0) setConfirmQuit(true);
    else api.quit();
  }

  const dropHandlers = {
    onDragOver: (event: DragEvent) => {
      event.preventDefault();
      if (event.dataTransfer.types.includes('Files')) {
        event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
        setOver(true);
      }
    },
    onDragLeave: (event: DragEvent) => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(false);
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setOver(false);
      void attachments.attach(Array.from(event.dataTransfer.files));
    },
  };
  const dropState = over ? (busy ? ' blocked' : ' over') : '';

  const widget = (
    <Widget
      className={'widget' + dropState}
      title={over && busy ? busyDropMessage : 'Click to open • Drag to move • Drop a PDF, Office file, image, or text file'}
      dropHandlers={dropHandlers}
      botHandlers={drag.bot}
    />
  );

  const subtitle = chat.sending && chat.activeModel
    ? chat.activeModel
    : settings
      ? providerNames[settings.provider] + ' · ' + settings.model
      : 'Desktop assistant';
  const statusLine = over
    ? (busy ? busyDropMessage : 'Drop to attach')
    : status + (chat.usage && !busy ? ' · ' + formatTokens(chat.usage) : '');
  const missing = conversations.missing;

  return (
    <ThemeContext.Provider value={theme}>
    <UpdateNotice target={updateTarget} />
    {open ? <main className={'panel' + dropState} {...dropHandlers}>
      <Header
        subtitle={subtitle}
        view={view}
        onToggle={next => { setThemePreview(undefined); setView(current => (current === next ? 'chat' : next)); }}
        onCollapse={() => void expand(false)}
        onQuit={requestQuit}
        dragHandlers={drag.header}
      />

      <div ref={setUpdateTarget} style={{ display: 'contents' }} />

      {confirmQuit && (
        <div className="confirm-bar" role="alert">
          <span>Quit {appName}? Your chats are saved; attached documents will need re-attaching.</span>
          <div className="confirm-actions">
            <button type="button" className="secondary" onClick={() => { setConfirmQuit(false); api.hide(); }}>Hide to tray</button>
            <button type="button" className="danger-btn" onClick={() => api.quit()}>Quit</button>
            <button type="button" className="reset" onClick={() => setConfirmQuit(false)}>Cancel</button>
          </div>
        </div>
      )}

      {view !== 'chat' && (chat.sending || attachments.attaching) && (
        <div className="active-banner" role="status">
          <span>{status || 'Working…'}</span>
          <button type="button" className="secondary" onClick={stopActiveWork}>{attachments.attaching ? 'Cancel' : 'Stop'}</button>
        </div>
      )}

      {view === 'settings' && (
        <SettingsView
          initial={settings}
          onThemePreview={setThemePreview}
          onCancel={() => setView('chat')}
          onSave={value => {
            setSettings(value);
            setThemePreview(undefined);
            setView('chat');
            setError('');
          }}
        />
      )}

      {view === 'chats' && (
        <ConversationList
          conversations={conversations.list}
          currentId={conversations.currentId}
          busy={busy}
          onOpen={id => void openConversation(id)}
          onNew={() => void newChat()}
          onRename={(id, title) => void runExclusive(() => conversations.rename(id, title))}
          onDelete={id => void runExclusive(() => conversations.remove(id))}
        />
      )}
      {view === 'chats' && error && <div role="alert" className="error">{error}</div>}

      {view === 'chat' && missing.length > 0 && (
        <div className="notice" role="status">
          <span title={missing.map(item => item.name).join('\n')}>
            Restored this conversation. Re-attach {missing.length} document(s) to keep discussing them: {missing.map(item => item.name).join(', ')}
          </span>
          <button type="button" onClick={conversations.dismissMissing}>Dismiss</button>
        </div>
      )}

      <section className={'conversation' + (!chat.messages.length && !chat.answer ? ' is-empty' : '')} aria-label="Conversation" onScroll={onScroll} hidden={view !== 'chat'}>
        <MessageList
          key={conversations.currentId}
          messages={chat.messages}
          answer={chat.answer}
          busy={busy}
          turnId={chat.turnId}
          revealSpeed={settings?.revealSpeed}
          motion={settings?.motion}
          empty={(
            <div className="welcome">
              <div className="welcome-avatar"><Bot /></div>
              <h2>What’s on your mind?</h2>
              <p>Ask, write, learn, or share a screenshot.<br />A little help, whatever you’re working on.</p>
              <div className="welcome-starters" aria-label="Conversation starters">
                {[
                  { label: 'Explain', draft: 'Help me understand ' },
                  { label: 'Write', draft: 'Help me write ' },
                  { label: 'Explore', draft: 'Help me explore ' },
                ].map(starter => (
                  <button
                    type="button" key={starter.label} disabled={busy}
                    onClick={() => {
                      setDraft(starter.draft);
                      document.getElementById('chat-message')?.focus();
                    }}
                  >{starter.label}<span aria-hidden="true">↗</span></button>
                ))}
              </div>
              {(attachments.files.length > 0 || attachments.images.length > 0) && (
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => send(attachments.files.length
                    ? 'Summarize the attached files and highlight the main findings.'
                    : 'Describe the attached images and point out anything notable, including any text, data, or charts.')}
                >
                  Summarize attachments
                </button>
              )}
            </div>
          )}
          onRetry={id => void runAndRestore(chat.regenerate(id))}
          onResend={(id, text) => void runAndRestore(chat.resend(id, text))}
          onRemove={chat.removeMessage}
          onCopyError={() => setError('Could not copy to the clipboard.')}
        />
        <div ref={bottom} />
      </section>

      <Composer
        hidden={view !== 'chat'}
        draft={draft}
        onDraft={setDraft}
        files={attachments.files}
        images={attachments.images}
        onRemoveImage={attachments.removeImage}
        busy={busy}
        sending={chat.sending}
        attaching={attachments.attaching}
        error={error}
        status={statusLine}
        showJump={!atBottom && (Boolean(chat.answer) || chat.messages.length > 0)}
        searchKeySource={settings?.searchKeySource}
        hasMessages={chat.messages.length > 0}
        onJump={jumpToLatest}
        onSend={send}
        onStop={stopActiveWork}
        onAttach={files => void attachments.attach(files)}
        onCapture={() => void api.captureRegion().catch(err => setError(errorText(err)))}
        onRemoveFile={name => void runExclusive(() => attachments.remove(name))}
        onClipboard={() => void askClipboard()}
        onExport={() => downloadMarkdown(chat.messages, conversations.title)}
        onNewChat={() => void newChat()}
      />
    </main> : widget}
    </ThemeContext.Provider>
  );
}
