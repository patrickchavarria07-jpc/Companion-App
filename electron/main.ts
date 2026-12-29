import {
  app, autoUpdater as nativeUpdater, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, screen, session as electronSession, shell, Tray,
} from 'electron';
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { loadEnvFile } from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { AttachmentStore } from './attachments';
import { captureDisplay } from './capture';
import { prepareChat } from './chat';
import { readOfficeInUtilityProcess } from './document-process';
import { extract } from './documents';
import { AgentWorkspaceManager, agentSystemPrompt, resolveAgentRepository } from './agent';
import { assertGitHubRemote, cloneGitHubRepository, listGitHubRepositories, validRepositoryName } from './github';
import { defaultTheme, type Theme } from '../shared/themes';
import { themeIcon } from './theme-icon';
import { fitJpeg } from '../shared/images';
import { readPdfInUtilityProcess } from './pdf-process';
import { migrateUserData } from './rename';
import { streamReply } from './provider';
import { checkForUpdates, downloadUpdate, installUpdate, startUpdater } from './updater';
import { getKey, getSearchKey, getSettings, isProvider, saveSettings } from './settings';
import {
  deleteConversation, listConversations, loadConversation, renameConversation, saveConversation, setActiveConversation,
} from './conversations';
import { isExternalUrl, isImageExtension, isRecord, isRequestId, validateAttachmentPath } from './validation';
import { anchorFromBounds, clampToArea, computeWindowBounds, createPositionStore, dockToEdgeSide, resizedBounds } from './window-state';
import {
  appName, appTagline, previousAppName, requiresApiKey, type AgentRepository, type AgentTaskInput, type CaptureChannels, type ChatResult, type ResizeEdge,
} from '../shared/protocol';

const development = !app.isPackaged && process.argv.includes('--dev');
if (development) {
  try { loadEnvFile(); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn('Agila: could not parse .env file:', error);
    }
  }
}
app.setName(appName);
// The app used to be called Research Buddy; bring its settings, saved keys, and chats along.
migrateUserData(app.getPath('appData'), previousAppName, appName);
if (process.platform === 'linux') app.commandLine.appendSwitch('ozone-platform', 'x11');

// 50px circular launcher centered with 13px clear margin for its badge, hover scale, and shadow.
const compact = { width: 76, height: 76 };
const minimumPanelSize = { width: 360, height: 400 };
/** First-run panel size; the header's reset button returns to it (see `buddy:reset-panel-size`). */
const defaultPanelSize = { width: 460, height: 470 };
let panelSize = { ...defaultPanelSize };
const summonShortcut = 'CommandOrControl+Shift+Space';
const selectionShortcut = 'CommandOrControl+Shift+C';
const captureShortcut = 'CommandOrControl+Shift+E';
const voiceShortcut = 'CommandOrControl+Shift+V';

let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let currentTheme: Theme = defaultTheme;
let creating: Promise<void> | undefined;
let quitting = false;
let quitRequestId = 0;
let pendingQuit: { id: number; finish: () => void; timeout: ReturnType<typeof setTimeout> } | undefined;
let voiceShortcutQueue: Promise<void> = Promise.resolve();

function quitAfterFlush(finish: () => void) {
  if (pendingQuit || quitting) return;
  if (!window || window.isDestroyed() || window.webContents.isCrashed()) {
    finish();
    return;
  }
  const id = ++quitRequestId;
  const timeout = setTimeout(() => {
    if (pendingQuit?.id !== id) return;
    pendingQuit = undefined;
    console.warn('Agila: quit cancelled because chat saving did not finish.');
  }, 10_000);
  pendingQuit = { id, finish, timeout };
  window.webContents.send('buddy:beforeQuit', id);
}
let expanded = false;
let anchor = { x: 0, y: 0 };
let stream: AbortController | undefined;
let extraction: AbortController | undefined;
let capture: AbortController | undefined;
let dragging: { x: number; y: number; bounds: Electron.Rectangle } | undefined;
let resizing: { edge: ResizeEdge; x: number; y: number; bounds: Electron.Rectangle } | undefined;
const attachments = new AttachmentStore();
const agentWorkspaces = new AgentWorkspaceManager(app.getPath('userData'));
let selectedAgentRepository: AgentRepository | undefined;
/** Incremented whenever the renderer starts over, so in-flight work for the old page is discarded. */
let session = 0;
const positions = createPositionStore(join(app.getPath('userData'), 'window-state.json'));

function position(open: boolean) {
  if (!window || window.isDestroyed()) return;
  const current = window.getBounds();
  const { workArea } = screen.getDisplayNearestPoint({
    x: anchor.x + compact.width / 2,
    y: anchor.y + compact.height / 2,
  });
  // Both states stay non-resizable natively: the compact widget is fixed-size, and panel resizing
  // is custom (renderer edge handles + `buddy:resize`) because native resize borders on this
  // transparent frameless window show a misleading not-allowed cursor at the edges.
  window.setMinimumSize(open ? minimumPanelSize.width : compact.width, open ? minimumPanelSize.height : compact.height);
  window.setResizable(false);
  const next = computeWindowBounds(anchor, compact, panelSize, open, workArea);
  if (current.x !== next.x || current.y !== next.y || current.width !== next.width || current.height !== next.height) {
    window.setBounds(next);
  }
}

function anchorFromWindow() {
  if (!window || window.isDestroyed()) return;
  const bounds = window.getBounds();
  anchor = anchorFromBounds(bounds, compact, expanded, screen.getDisplayMatching(bounds).workArea);
}

function rememberPosition() {
  void positions.save({ ...anchor, panelSize });
}

function setExpanded(open: boolean, notifyRenderer = false) {
  if (!window || window.isDestroyed() || expanded === open) return;
  if (!expanded) anchorFromWindow();
  dragging = undefined;
  resizing = undefined;
  expanded = open;
  position(open);
  if (!open) rememberPosition();
  if (notifyRenderer) window.webContents.send('buddy:open', open);
}

function keepWindowOnScreen() {
  if (!window || window.isDestroyed()) return;
  const { workArea } = screen.getDisplayMatching({ ...anchor, ...compact });
  anchor = clampToArea(anchor, compact, workArea);
  position(expanded);
  rememberPosition();
}

function updateTrayMenu() {
  if (!tray) return;
  const visible = Boolean(window && !window.isDestroyed() && window.isVisible());
  tray.setContextMenu(Menu.buildFromTemplate([
    {
      label: 'Open ' + appName,
      accelerator: summonShortcut,
      click: () => summonWindow(true),
    },
    {
      label: 'Ask about clipboard',
      accelerator: selectionShortcut,
      click: () => askSelection(),
    },
    {
      label: 'Eagle Eye (Capture region)',
      accelerator: captureShortcut,
      click: () => void startCapture(),
    },
    {
      label: visible ? 'Hide Widget' : 'Show Widget',
      click: () => {
        if (capture) return;
        if (!window || window.isDestroyed()) {
          void ensureWindow();
          return;
        }
        if (window.isVisible()) window.hide();
        else { window.show(); window.focus(); }
      },
    },
    {
      label: 'Check for updates',
      click: () => void checkForUpdates().catch(() => {}),
    },
    { type: 'separator' },
    { label: 'Quit ' + appName, click: () => app.quit() },
  ]));
}

async function summonWindow(forceOpen = false) {
  if (capture) return;
  await ensureWindow();
  if (capture || quitting || !window || window.isDestroyed()) return;
  if (!window.isVisible()) {
    window.show();
    setExpanded(true, true);
    window.focus();
  } else if (!expanded || forceOpen) {
    setExpanded(true, true);
    window.focus();
  } else if (!window.isFocused()) {
    window.focus();
  } else {
    setExpanded(false, true);
  }
}

/** Opens the panel and serializes shortcut toggles so the renderer sees them in keypress order. */
function toggleVoiceShortcut() {
  voiceShortcutQueue = voiceShortcutQueue.then(async () => {
    if (capture || quitting) return;
    await summonWindow(true);
    if (!capture && !quitting && window && !window.isDestroyed()) window.webContents.send('buddy:voiceShortcut');
  }).catch(error => {
    if (development) console.warn('Agila: could not toggle push-to-talk.', error);
  });
}

/**
 * The renderer keeps the visible attachment list and conversation in memory. When the page reloads
 * or crashes, drop main-process state too so hidden documents are never sent to a provider.
 */
function resetSession() {
  session++;
  stream?.abort();
  extraction?.abort();
  attachments.clear();
  dragging = undefined;
  if (window && !window.isDestroyed() && expanded) {
    expanded = false;
    position(false);
  }
}

function refreshThemeIcons() {
  // A platform without native icon/tray support must not turn a successful save into a failure.
  try { if (window && !window.isDestroyed()) window.setIcon(themeIcon(currentTheme, 64)); } catch { /* unsupported */ }
  try { tray?.setImage(themeIcon(currentTheme, 32).resize({ width: 18, height: 18 })); } catch { /* unavailable tray */ }
}

async function createWindow() {
  await app.whenReady();
  const saved = await positions.load();
  if (quitting) return;
  if (saved) {
    if (saved.panelSize) panelSize = saved.panelSize;
    anchor = clampToArea(saved, compact, screen.getDisplayMatching({ ...saved, ...compact }).workArea);
  } else {
    const area = screen.getPrimaryDisplay().workArea;
    // Bottom-right with the same comfortable 30px visual margin as before (window inset 17px
    // plus the 13px button margin inside the compact window).
    anchor = { x: area.x + area.width - 93, y: area.y + area.height - 93 };
  }
  expanded = false;
  const created = new BrowserWindow({
    ...compact,
    ...anchor,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    acceptFirstMouse: true,
    show: false,
    icon: themeIcon(currentTheme, 64),
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  window = created;
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.on('did-start-loading', resetSession);
  window.webContents.on('render-process-gone', () => {
    if (!created.isDestroyed()) created.destroy();
  });
  window.once('ready-to-show', () => { if (!quitting && !capture) created.show(); });
  window.on('will-resize', (_event, bounds) => {
    if (!expanded) return;
    panelSize = { width: bounds.width, height: bounds.height };
    anchor = anchorFromBounds(bounds, compact, true, screen.getDisplayMatching(bounds).workArea);
    rememberPosition();
  });
  // Linux does not emit will-resize. Compare against the requested (possibly display-clamped)
  // size so programmatic expand/collapse and display changes do not overwrite preferences.
  window.on('resize', () => {
    if (process.platform !== 'linux' || !expanded || created.isDestroyed()) return;
    const bounds = created.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    const expected = computeWindowBounds(anchor, compact, panelSize, true, area);
    if (bounds.width === expected.width && bounds.height === expected.height) return;
    panelSize = { width: bounds.width, height: bounds.height };
    anchor = anchorFromBounds(bounds, compact, true, area);
    rememberPosition();
  });
  window.on('show', updateTrayMenu);
  window.on('hide', () => {
    dragging = undefined;
    resizing = undefined;
    updateTrayMenu();
  });
  window.on('closed', () => { resetSession(); window = null; updateTrayMenu(); });
  try {
    if (development) await created.loadURL('http://127.0.0.1:5173');
    else await created.loadFile(join(__dirname, '../../dist/index.html'));
  } catch (error) {
    if (created.isDestroyed()) return;
    created.destroy();
    throw error;
  }
}

function ensureWindow() {
  if (quitting) return;
  if (creating) return creating;
  if (window && !window.isDestroyed()) return;
  creating = createWindow()
    .catch(error => { console.error('Agila: could not create the widget window.', error); })
    .finally(() => { creating = undefined; });
  return creating;
}

function createTray() {
  try {
    const image = themeIcon(currentTheme, 32).resize({ width: 18, height: 18 });
    tray = new Tray(image);
    tray.setToolTip(appName + ' · ' + appTagline + ' (' + summonShortcut.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl') + ')');
    tray.on('click', () => summonWindow());
    updateTrayMenu();
  } catch {
    // Tray may be unavailable in headless desktop environments.
    tray?.destroy();
    tray = null;
  }
}

function trusted(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  return event.sender === window?.webContents && event.senderFrame !== null && event.senderFrame === event.sender.mainFrame;
}

function trustedWidgetFrame(contents: Electron.WebContents | null, isMainFrame: boolean, requestingUrl?: string) {
  if (!contents || !isMainFrame || !window || window.isDestroyed() || contents !== window.webContents) return false;
  try {
    const url = new URL(requestingUrl || contents.getURL());
    return development
      ? url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port === '5173'
      : url.protocol === 'file:';
  } catch {
    return false;
  }
}

/** Allows microphone capture only to Agila's trusted main frame; all other permissions stay denied. */
function registerMicrophonePermissions() {
  electronSession.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) =>
    permission === 'media' && details.mediaType === 'audio'
      && trustedWidgetFrame(contents, details.isMainFrame, details.requestingUrl),
  );
  electronSession.defaultSession.setPermissionRequestHandler((contents, permission, reply, details) => {
    const mediaTypes = 'mediaTypes' in details ? details.mediaTypes : undefined;
    const audioOnly = mediaTypes?.includes('audio') === true && !mediaTypes.includes('video');
    reply(permission === 'media' && audioOnly && trustedWidgetFrame(contents, details.isMainFrame, details.requestingUrl));
  });
}

/**
 * Reads the OS text selection (X11 primary selection) or clipboard and pushes it into the composer,
 * then summons the window. This is the floating widget's reason to exist: ask about whatever you
 * just selected anywhere on the desktop.
 */
async function askSelection() {
  if (capture) return;
  const text = clipboard.readText('selection') || clipboard.readText();
  const hasText = Boolean(text.trim());
  if (!hasText && clipboard.readImage().isEmpty()) return;
  await ensureWindow();
  if (capture || quitting || !window || window.isDestroyed()) return;
  if (hasText) {
    window.webContents.send('buddy:selection', text);
  } else {
    // A screenshot on the clipboard: the renderer fetches it and adds it to the next message.
    window.webContents.send('buddy:clipboardImage');
  }
  await summonWindow(true);
}

async function startCapture() {
  if (capture || quitting) return;
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const controller = new AbortController();
  capture = controller;
  let target: BrowserWindow | null = null;
  let wasVisible = false;
  let wasFocused = false;
  let delivered = false;
  let failure: string | undefined;
  const cancel = () => controller.abort();
  const onDisplayRemoved = (_event: Electron.Event, removed: Electron.Display) => {
    if (removed.id === display.id) cancel();
  };
  const onDisplayChanged = (_event: Electron.Event, changed: Electron.Display, metrics: string[]) => {
    if (changed.id === display.id && metrics.some(metric => ['bounds', 'scaleFactor', 'rotation'].includes(metric))) cancel();
  };
  screen.on('display-removed', onDisplayRemoved);
  screen.on('display-metrics-changed', onDisplayChanged);
  try {
    await ensureWindow();
    if (controller.signal.aborted || quitting || !window || window.isDestroyed()) return;
    target = window;
    wasVisible = target.isVisible();
    wasFocused = target.isFocused();
    target.once('closed', cancel);
    target.webContents.once('did-start-loading', cancel);
    if (wasVisible) target.hide();
    // Give the desktop compositor time to remove the widget and dismiss the tray menu.
    await delay(60, undefined, { signal: controller.signal });
    const png = await captureDisplay(display, currentTheme, development, controller.signal);
    if (!png || controller.signal.aborted || target.isDestroyed()) return;
    setExpanded(true);
    const channel = 'buddy:captureImage' satisfies keyof CaptureChannels;
    const args: CaptureChannels[typeof channel]['args'] = [png];
    target.show();
    target.focus();
    target.webContents.send(channel, ...args);
    delivered = true;
  } catch (error) {
    if (!controller.signal.aborted) failure = error instanceof Error ? error.message : 'The screen could not be captured.';
  } finally {
    screen.removeListener('display-removed', onDisplayRemoved);
    screen.removeListener('display-metrics-changed', onDisplayChanged);
    capture = undefined;
    if (target && !target.isDestroyed()) {
      target.removeListener('closed', cancel);
      target.webContents.removeListener('did-start-loading', cancel);
      if (!delivered && !quitting && wasVisible) {
        if (wasFocused) target.show();
        else target.showInactive();
      }
    }
    if (failure && !quitting) dialog.showErrorBox('Eagle Eye', failure);
  }
}

/** Downscales the OS clipboard image (already decoded by the OS/Chromium) to a JPEG payload. */
async function clipboardImagePayload() {
  const image = clipboard.readImage();
  if (image.isEmpty()) return undefined;
  const { width, height } = image.getSize();
  return fitJpeg(width, height, (w, h, quality) => {
    const sized = w === width && h === height ? image : image.resize({ width: w, height: h, quality: 'best' });
    return new Uint8Array(sized.toJPEG(quality));
  });
}

/** Registers an IPC handler for the trusted main frame. Arguments are untrusted and must be validated. */
function handle(channel: string, callback: (...args: unknown[]) => unknown) {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    if (!trusted(event)) throw new Error('Request denied.');
    return callback(...args);
  });
}

handle('buddy:expand', open => {
  if (typeof open !== 'boolean') throw new Error('Invalid request.');
  setExpanded(open, false);
});
handle('buddy:conversations', () => listConversations());
handle('buddy:loadConversation', id => loadConversation(id));
handle('buddy:saveConversation', conversation => saveConversation(conversation));
handle('buddy:renameConversation', (id, title) => renameConversation(id, title));
handle('buddy:deleteConversation', id => deleteConversation(id));
handle('buddy:setActiveConversation', id => setActiveConversation(id));
handle('buddy:checkForUpdates', () => checkForUpdates());
handle('buddy:downloadUpdate', () => downloadUpdate());
ipcMain.on('buddy:installUpdate', event => {
  if (trusted(event)) quitAfterFlush(installUpdate);
});
handle('buddy:clipboard', () => clipboard.readText('selection') || clipboard.readText());
handle('buddy:writeClipboard', text => {
  if (typeof text !== 'string') throw new Error('Invalid clipboard text.');
  clipboard.writeText(text);
});
ipcMain.on('buddy:drag', (event, phase: unknown) => {
  if (!trusted(event) || !window) return;
  if (phase === 'end') {
    if (!dragging) return;
    const raw = window.getBounds();
    const moved = raw.x !== dragging.bounds.x || raw.y !== dragging.bounds.y;
    dragging = undefined;
    if (moved) {
      const { workArea } = screen.getDisplayNearestPoint({
        x: raw.x + Math.round(raw.width / 2),
        y: raw.y + Math.round(raw.height / 2),
      });
      // Dock to the nearest side only when released close to it; otherwise stay where it was dropped.
      const docked = dockToEdgeSide(raw, { width: raw.width, height: raw.height }, workArea);
      if (docked.x !== raw.x || docked.y !== raw.y) {
        window.setBounds({ ...docked, width: raw.width, height: raw.height });
      }
      anchorFromWindow();
      rememberPosition();
    }
    return;
  }
  const cursor = screen.getCursorScreenPoint();
  if (phase === 'start') { dragging = { ...cursor, bounds: window.getBounds() }; return; }
  if (phase === 'move' && dragging) {
    const { bounds } = dragging;
    window.setBounds({
      x: bounds.x + cursor.x - dragging.x,
      y: bounds.y + cursor.y - dragging.y,
      width: bounds.width,
      height: bounds.height,
    });
  }
});
const resizeEdges: ResizeEdge[] = ['left', 'right', 'top', 'bottom', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];
ipcMain.on('buddy:resize', (event, edge: unknown, phase: unknown) => {
  if (!trusted(event) || !window || !expanded || typeof edge !== 'string' || !(resizeEdges as string[]).includes(edge)) return;
  if (phase === 'end') {
    if (!resizing) return;
    const start = resizing.bounds;
    resizing = undefined;
    const bounds = window.getBounds();
    if (bounds.x === start.x && bounds.y === start.y && bounds.width === start.width && bounds.height === start.height) return;
    panelSize = { width: bounds.width, height: bounds.height };
    anchorFromWindow();
    rememberPosition();
    return;
  }
  const cursor = screen.getCursorScreenPoint();
  if (phase === 'start') { resizing = { edge: edge as ResizeEdge, ...cursor, bounds: window.getBounds() }; return; }
  if (phase === 'move' && resizing) {
    const { bounds, edge: activeEdge } = resizing;
    const { workArea } = screen.getDisplayMatching(bounds);
    const next = resizedBounds(bounds, activeEdge, cursor.x - resizing.x, cursor.y - resizing.y, minimumPanelSize, workArea);
    // Update the remembered size/anchor before setBounds so the Linux resize guard sees the
    // programmatic change as expected and leaves the saved preference alone.
    panelSize = { width: next.width, height: next.height };
    anchor = anchorFromBounds(next, compact, true, workArea);
    window.setBounds(next);
  }
});
ipcMain.on('buddy:reset-panel-size', event => {
  if (!trusted(event) || !window || !expanded) return;
  resizing = undefined;
  panelSize = { ...defaultPanelSize };
  position(true);
  rememberPosition();
});
ipcMain.on('buddy:hide', event => {
  if (!trusted(event) || !window) return;
  window.hide();
});
ipcMain.on('buddy:quit', event => { if (trusted(event)) app.quit(); });
ipcMain.on('buddy:quitFlushed', (event, id: unknown, saved: unknown) => {
  const request = pendingQuit;
  if (!trusted(event) || !request || request.id !== id || typeof saved !== 'boolean') return;
  clearTimeout(request.timeout);
  pendingQuit = undefined;
  if (saved) request.finish();
});
ipcMain.on('buddy:cancel', event => {
  if (!trusted(event)) return;
  stream?.abort();
  extraction?.abort();
});
handle('buddy:settings', provider => getSettings(isProvider(provider) ? provider : undefined));
handle('buddy:save', async settings => {
  const saved = await saveSettings(settings);
  currentTheme = saved.theme;
  refreshThemeIcons();
  return saved;
});
handle('buddy:clipboardImage', async () => (await clipboardImagePayload()) ?? null);
handle('buddy:captureRegion' satisfies keyof CaptureChannels, (...args) => {
  if (args.length) throw new Error('Invalid request.');
  return startCapture();
});
handle('buddy:attach', async input => {
  const path = validateAttachmentPath(input);
  if (isImageExtension(path)) throw new Error('Attach images from the ' + appName + ' window so they can be resized first.');
  if (extraction || stream) throw new Error('Wait for the current operation to finish.');
  const controller = new AbortController();
  extraction = controller;
  const started = session;
  try {
    const resolved = await realpath(path).catch(() => path);
    const { name, text } = await extract(
      path,
      {
        pdf: bytes => readPdfInUtilityProcess(bytes, controller.signal),
        office: (bytes, extension) => readOfficeInUtilityProcess(bytes, extension, controller.signal),
      },
      controller.signal,
    );
    if (started !== session) throw new Error('The window reloaded. Attach the file again.');
    return attachments.add(name, text, resolved);
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Attachment cancelled.', { cause: error });
    throw error;
  } finally {
    if (extraction === controller) extraction = undefined;
  }
});
handle('buddy:remove', id => {
  if (!isRequestId(id)) throw new Error('Invalid request.');
  attachments.remove(id);
});
async function selectAgentRepository(repository: AgentRepository, workspaceId: unknown): Promise<AgentRepository | null> {
  if (workspaceId !== undefined && !isRequestId(workspaceId)) throw new Error('Invalid Agent workspace ID.');
  const workspace = workspaceId ? agentWorkspaces.getResult(workspaceId) : undefined;
  if (workspace && selectedAgentRepository && repository.path !== selectedAgentRepository.path) {
    const switchOptions: Electron.MessageBoxOptions = {
      type: 'warning',
      title: 'Switch Agent repository?',
      message: `Switch to ${repository.name}?`,
      detail: workspace.readOnlySnapshot
        ? 'This closes the read-only repository inspection and clears its transcript. The selected checkout and all local edits remain untouched.'
        : workspace.appliedLocally
          ? `This removes the isolated worktree and branch ${workspace.branch} and clears this workspace's transcript. Changes already applied to the original repository remain in your checkout.`
          : workspace.pullRequest
          ? `This removes the local worktree and branch ${workspace.branch}, including uncommitted changes there, and clears this workspace's transcript from the panel. The original repository is untouched, and PR #${workspace.pullRequest.number} remains on GitHub.`
          : workspace.changedFiles.length > 0
            ? `Switching removes the local worktree and branch ${workspace.branch}, including any uncommitted changes there, and clears this workspace's transcript from the panel. To keep the changes in this checkout, cancel and apply them locally. Or create a pull request to publish them separately to GitHub.`
            : `Switching removes the local worktree and branch ${workspace.branch} and clears this workspace's transcript from the panel. The original repository is untouched.`,
      buttons: [workspace.readOnlySnapshot ? 'Close inspection and switch' : 'Discard local workspace and switch', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    };
    const response = window && !window.isDestroyed()
      ? await dialog.showMessageBox(window, switchOptions)
      : await dialog.showMessageBox(switchOptions);
    if (response.response !== 0) return null;
    await agentWorkspaces.discard(workspace.id);
  }
  selectedAgentRepository = repository;
  return repository;
}

handle('buddy:chooseAgentRepository', async workspaceId => {
  if (workspaceId !== undefined && !isRequestId(workspaceId)) throw new Error('Invalid Agent workspace ID.');
  if (stream || extraction) throw new Error('Wait for the current operation to finish.');
  const options: Electron.OpenDialogOptions = {
    title: 'Choose a Git repository for Agent mode',
    properties: ['openDirectory'], buttonLabel: 'Use this repository',
  };
  const selected = window && !window.isDestroyed()
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  if (selected.canceled || !selected.filePaths[0]) return null;
  return selectAgentRepository(await resolveAgentRepository(selected.filePaths[0]), workspaceId);
});

let availableGitHubRepositories = new Set<string>();
handle('buddy:githubRepositories', async () => {
  availableGitHubRepositories = new Set();
  const result = await listGitHubRepositories();
  availableGitHubRepositories = new Set(result.repositories.map(repository => repository.name));
  return result;
});
handle('buddy:chooseGitHubRepository', async (name, action, workspaceId) => {
  if (!validRepositoryName(name) || !availableGitHubRepositories.has(name)) throw new Error('Refresh the GitHub repository list and choose a repository.');
  if (action !== 'link' && action !== 'clone') throw new Error('Choose a repository action.');
  if (workspaceId !== undefined && !isRequestId(workspaceId)) throw new Error('Invalid Agent workspace ID.');
  if (stream || extraction) throw new Error('Wait for the current operation to finish.');
  const options: Electron.OpenDialogOptions = {
    title: action === 'link' ? `Choose the local checkout for ${name}` : `Choose a parent folder for cloning ${name}`,
    properties: ['openDirectory'], buttonLabel: action === 'link' ? 'Use this checkout' : 'Clone here',
  };
  const selected = window && !window.isDestroyed()
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  if (selected.canceled || !selected.filePaths[0]) return null;
  const path = action === 'clone' ? await cloneGitHubRepository(name, selected.filePaths[0]) : selected.filePaths[0];
  const repository = await resolveAgentRepository(path);
  await assertGitHubRemote(repository.path, name);
  return selectAgentRepository(repository, workspaceId);
});
handle('buddy:agentTask', async (id, input, runId, retry) => {
  if (!isRequestId(id) || !isRecord(input) || !isRequestId(input.turnId) || !isRequestId(runId)
    || typeof input.task !== 'string' || !input.task.trim() || input.task.length > 6_000
    || !isRecord(input.message) || (input.search !== undefined && typeof input.search !== 'boolean')
    || (retry !== undefined && typeof retry !== 'boolean')) throw new Error('Invalid Agent task.');
  if (!selectedAgentRepository) throw new Error('Choose a Git repository before starting Agent mode.');
  if (stream || extraction) throw new Error('Wait for the current operation to finish.');
  const controller = new AbortController();
  stream = controller;
  const started = session;
  const request = input as unknown as AgentTaskInput;
  try {
    const settings = await getSettings();
    const key = await getKey(settings.provider);
    if (requiresApiKey(settings.provider) && !key) throw new Error('Add an API key in Settings before using Agent mode.');
    const searchKey = request.search ? await getSearchKey() : undefined;
    controller.signal.throwIfAborted();
    if (request.search) {
      if (!controller.signal.aborted && started === session && window && !window.isDestroyed()) {
        window.webContents.send('buddy:agentProgress', { id, runId, status: 'Searching the web and preparing your coding task…' });
      }
    }
    const prepared = await prepareChat({
      input: [request.message],
      attachments: attachments.list(),
      systemPrompt: agentSystemPrompt,
      search: request.search === true,
      signal: controller.signal,
      searchKey,
    });
    controller.signal.throwIfAborted();
    const task = await agentWorkspaces.runTask({
      id,
      turnId: request.turnId,
      repository: selectedAgentRepository,
      task: request.task.trim(),
      message: prepared.request.at(-1)!,
      systemPrompt: prepared.systemPrompt,
      sources: prepared.sources,
      retry: retry === true,
      settings,
      key,
      signal: controller.signal,
      onProgress: (taskId, status) => {
        if (controller.signal.aborted || started !== session) return;
        if (window && !window.isDestroyed()) window.webContents.send('buddy:agentProgress', { id: taskId, runId, status });
      },
      onText: text => {
        if (controller.signal.aborted || started !== session) return;
        if (window && !window.isDestroyed()) window.webContents.send('buddy:agentChunk', { runId, text });
      },
      approveCommand: async ({ command, repositoryName, sideEffects }) => {
        // Anything else the command will execute — npm lifecycle hooks, build scripts, conftest.py — is named
        // here, so the approval describes what actually runs rather than only the command the model picked.
        const extra = sideEffects.length ? ` ${sideEffects.join(' ')}` : '';
        const options: Electron.MessageBoxOptions = {
          type: 'warning',
          title: 'Allow Agent to run a project check?',
          message: `Agila Agent wants to run ${command} in ${repositoryName}.`,
          detail: `Project checks can execute code, access files, and use the network on this computer.${extra} Run only if you trust this repository.`,
          buttons: ['Run once', 'Cancel'],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
        };
        const response = window && !window.isDestroyed()
          ? await dialog.showMessageBox(window, options)
          : await dialog.showMessageBox(options);
        return response.response === 0;
      },
    });
    if (started === session && prepared.latestDocumentIds.length) attachments.markSent(prepared.latestDocumentIds);
    return task;
  } finally {
    if (stream === controller) stream = undefined;
  }
});
handle('buddy:agentApplyLocally', async id => {
  if (!isRequestId(id)) throw new Error('Invalid Agent task ID.');
  // A running task owns the worktree; mutating it mid-run (apply, revert, publish, discard) would race it.
  if (stream || extraction) throw new Error('Wait for the current operation to finish.');
  const task = agentWorkspaces.getResult(id);
  if (!task) throw new Error('This Agent workspace is no longer available.');
  if (task.readOnlySnapshot) throw new Error('This read-only inspection has no changes to apply.');
  if (task.appliedLocally) return task;
  if (task.pullRequest) throw new Error('This workspace already has a pull request. Merge it and update your checkout instead of applying the same changes twice.');
  if (!task.changedFiles.length) throw new Error('There are no verified worktree changes to apply.');
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    title: 'Apply reviewed changes to your local repository?',
    message: `Apply ${task.changedFiles.length} ${task.changedFiles.length === 1 ? 'file' : 'files'} from ${task.repositoryName} to your selected checkout?`,
    detail: 'Agila will copy the reviewed diff as unstaged local changes. Nothing will be committed or pushed. Applying is blocked if the selected repository has uncommitted changes or has moved on since this workspace started.',
    buttons: ['Apply changes locally', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
  const response = window && !window.isDestroyed()
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options);
  if (response.response !== 0) return null;
  return agentWorkspaces.applyChangesLocally(id);
});
handle('buddy:agentCreatePullRequest', async id => {
  if (!isRequestId(id)) throw new Error('Invalid Agent task ID.');
  // A running task owns the worktree; mutating it mid-run (apply, revert, publish, discard) would race it.
  if (stream || extraction) throw new Error('Wait for the current operation to finish.');
  const task = agentWorkspaces.getResult(id);
  if (!task) throw new Error('This Agent workspace is no longer available.');
  if (task.readOnlySnapshot) throw new Error('This read-only inspection has no changes to publish.');
  if (task.pullRequest) return task.pullRequest;
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    title: 'Push changes and create a pull request?',
    message: `Agila will push branch ${task.branch} from ${task.repositoryName}.`,
    detail: 'The task changes will be committed and sent to the GitHub remote. Review the diff and PR before merging.',
    buttons: ['Push and create PR', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
  const response = window && !window.isDestroyed()
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options);
  if (response.response !== 0) throw new Error('Pull request creation cancelled.');
  return agentWorkspaces.createPullRequest(id);
});
handle('buddy:agentRevertFile', async (id, path) => {
  if (!isRequestId(id)) throw new Error('Invalid Agent task ID.');
  // A running task owns the worktree; mutating it mid-run (apply, revert, publish, discard) would race it.
  if (stream || extraction) throw new Error('Wait for the current operation to finish.');
  if (typeof path !== 'string' || !path || path.length > 500) throw new Error('Invalid file path.');
  const task = agentWorkspaces.getResult(id);
  if (!task) throw new Error('This Agent workspace is no longer available.');
  if (task.readOnlySnapshot) throw new Error('This read-only inspection has no Agent changes to revert.');
  if (task.appliedLocally) throw new Error('These changes are already in your selected checkout. Undo them there with your own Git tools.');
  if (task.pullRequest) throw new Error('This workspace already has a pull request. Change the files in the pull request instead.');
  if (!task.changedFiles.includes(path)) throw new Error('That file is not part of this Agent change, so there is nothing to revert.');
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    title: 'Revert this file in the Agent worktree?',
    message: `Restore ${path} from the commit this workspace started at?`,
    detail: 'Only the isolated Agent worktree changes. Your selected checkout, any applied changes, and any pull request stay exactly as they are.',
    buttons: ['Revert file', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
  const response = window && !window.isDestroyed()
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options);
  if (response.response !== 0) throw new Error('Revert cancelled.');
  return agentWorkspaces.revertFile(id, path);
});
handle('buddy:agentRefreshPullRequest', async id => {
  if (!isRequestId(id)) throw new Error('Invalid Agent task ID.');
  const task = agentWorkspaces.getResult(id);
  if (!task?.pullRequest) throw new Error('Create a pull request before refreshing it.');
  return agentWorkspaces.refreshPullRequest(id);
});
handle('buddy:agentMergePullRequest', async id => {
  if (!isRequestId(id)) throw new Error('Invalid Agent task ID.');
  // A running task owns the worktree; mutating it mid-run (apply, revert, publish, discard) would race it.
  if (stream || extraction) throw new Error('Wait for the current operation to finish.');
  const task = agentWorkspaces.getResult(id);
  if (!task?.pullRequest) throw new Error('Create a pull request before merging.');
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    title: `Merge pull request #${task.pullRequest.number}?`,
    message: `Merge “${task.pullRequest.title}” into the repository's base branch?`,
    detail: [
      'This merges the remote pull request on GitHub with a squash commit.',
      task.pullRequest.mergeable === 'CONFLICTING' ? 'GitHub currently reports a merge conflict, so the merge will be refused.' : '',
      task.pullRequest.checks
        ? `Status checks: ${task.pullRequest.checks.passed} passed, ${task.pullRequest.checks.failed} failed, ${task.pullRequest.checks.pending} pending.`
        : '',
      'Agila re-checks the pull request state, conflicts, and failing checks before merging.',
    ].filter(Boolean).join('\n'),
    buttons: ['Merge pull request', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
  const response = window && !window.isDestroyed()
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options);
  if (response.response !== 0) throw new Error('Pull request merge cancelled.');
  await agentWorkspaces.mergePullRequest(id);
});
handle('buddy:agentDiscard', async id => {
  if (!isRequestId(id)) throw new Error('Invalid Agent task ID.');
  // A running task owns the worktree; mutating it mid-run (apply, revert, publish, discard) would race it.
  if (stream || extraction) throw new Error('Wait for the current operation to finish.');
  const task = agentWorkspaces.getResult(id);
  if (!task) throw new Error('This Agent workspace is no longer available.');
  const options: Electron.MessageBoxOptions = {
    type: 'warning',
    title: task.readOnlySnapshot ? 'Close this repository inspection?' : 'Discard this Agent workspace?',
    message: task.readOnlySnapshot
      ? `Close the read-only inspection of ${task.repositoryName}?`
      : `Remove branch ${task.branch} and its isolated worktree?`,
    detail: task.readOnlySnapshot
      ? 'This closes the read-only inspection but keeps the conversation visible for reference. Your checkout and uncommitted local edits remain untouched.'
      : task.appliedLocally
        ? 'This removes only the isolated Agent worktree and branch. Changes already applied to your selected repository remain as local edits.'
        : task.pullRequest && !task.merged
          ? 'This removes the local worktree and branch, deleting any uncommitted local changes. The pull request and remote branch will remain on GitHub.'
          : 'Any uncommitted changes in the Agent worktree will be deleted.',
    buttons: [task.readOnlySnapshot ? 'Close inspection' : 'Discard workspace', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
  const response = window && !window.isDestroyed()
    ? await dialog.showMessageBox(window, options)
    : await dialog.showMessageBox(options);
  if (response.response !== 0) throw new Error('Workspace discard cancelled.');
  await agentWorkspaces.discard(id);
});
handle('buddy:chat', async (id, input, search = false): Promise<ChatResult> => {
  if (!isRequestId(id) || typeof search !== 'boolean') throw new Error('Invalid chat request.');
  if (stream || extraction) throw new Error('Wait for the current operation to finish.');
  const controller = new AbortController();
  stream = controller;
  const started = session;
  let reply = '';
  let sources: ChatResult['sources'];
  let trimmed = 0;
  let latestDocumentIds: string[] = [];
  try {
    const settings = await getSettings();
    const key = await getKey(settings.provider);
    if (requiresApiKey(settings.provider) && !key) throw new Error('Add an API key in Settings before sending a message.');
    const searchKey = search ? await getSearchKey() : undefined;
    controller.signal.throwIfAborted();
    const prepared = await prepareChat({
      input,
      attachments: attachments.list(),
      systemPrompt: settings.systemPrompt,
      search,
      signal: controller.signal,
      searchKey,
    });
    sources = prepared.sources;
    trimmed = prepared.trimmed;
    latestDocumentIds = prepared.latestDocumentIds;
    controller.signal.throwIfAborted();
    const usage = await streamReply({ ...settings, systemPrompt: prepared.systemPrompt }, key, prepared.request, {
      signal: controller.signal,
      onText: text => {
        if (controller.signal.aborted || started !== session) return;
        reply += text;
        if (window && !window.isDestroyed()) window.webContents.send('buddy:chunk', { id, text });
      },
    });
    return { text: reply, sources, ...(trimmed ? { trimmed } : {}), ...(usage ? { usage } : {}) };
  } catch (error) {
    if (controller.signal.aborted) return { text: reply, sources, ...(trimmed ? { trimmed } : {}) };
    if (development) console.error('[buddy:chat]', error);
    return {
      text: reply,
      sources,
      ...(trimmed ? { trimmed } : {}),
      error: error instanceof Error ? error.message : 'Could not complete the request.',
    };
  } finally {
    if (started === session && reply.trim() && latestDocumentIds.length) attachments.markSent(latestDocumentIds);
    if (stream === controller) stream = undefined;
  }
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => summonWindow(true));
  void app.whenReady().then(async () => {
    registerMicrophonePermissions();
    // Agent workspaces are memory-only, so clean up any worktree an earlier run left behind.
    void agentWorkspaces.pruneStaleWorkspaces();
    try { currentTheme = (await getSettings()).theme; } catch {
      // Keep the default icon; the renderer reports unreadable settings to the user.
    }
    if (!development) {
      Menu.setApplicationMenu(process.platform === 'darwin'
        ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }])
        : null);
    }
    createTray();
    screen.on('display-removed', keepWindowOnScreen);
    screen.on('display-metrics-changed', keepWindowOnScreen);
    try { globalShortcut.register(summonShortcut, () => summonWindow()); } catch { /* shortcut in use */ }
    try { globalShortcut.register(selectionShortcut, () => askSelection()); } catch { /* shortcut in use */ }
    try { globalShortcut.register(captureShortcut, () => void startCapture()); } catch { /* shortcut in use */ }
    try { globalShortcut.register(voiceShortcut, toggleVoiceShortcut); } catch { /* shortcut in use */ }
    refreshThemeIcons();
    await ensureWindow();
    startUpdater(() => window);
  });
  app.on('activate', () => summonWindow(true));
  nativeUpdater.on('before-quit-for-update', () => { quitting = true; });
  app.on('before-quit', event => {
    if (!quitting) {
      event.preventDefault();
      quitAfterFlush(() => {
        quitting = true;
        app.quit();
      });
    } else {
      capture?.abort();
    }
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => { if (!tray) app.quit(); });
}
