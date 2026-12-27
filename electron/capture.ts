import { BrowserWindow, desktopCapturer, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import { displayPixelSize, isCaptureSelection, pngSize } from '../shared/capture';
import type { CaptureChannels, CaptureFrame } from '../shared/protocol';
import type { Theme } from '../shared/themes';

const frameChannel = 'buddy:captureFrame' satisfies keyof CaptureChannels;
const readyChannel = 'buddy:captureReady' satisfies keyof CaptureChannels;
const finishChannel = 'buddy:captureFinish' satisfies keyof CaptureChannels;

export async function captureDisplay(
  display: Electron.Display, theme: Theme, development: boolean, signal: AbortSignal,
): Promise<Uint8Array | null> {
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: displayPixelSize(display.bounds, display.scaleFactor),
  });
  if (signal.aborted) return null;
  const source = sources.find(item => item.display_id === String(display.id))
    ?? (sources.length === 1 && !sources[0].display_id && screen.getAllDisplays().length === 1 ? sources[0] : undefined);
  if (!source || source.thumbnail.isEmpty()) throw new Error('The selected display could not be captured.');
  const png = source.thumbnail.toPNG({ scaleFactor: Math.max(...source.thumbnail.getScaleFactors()) });
  const size = pngSize(png);
  if (!size) throw new Error('The selected display could not be captured.');
  return selectRegion(display.bounds, { png, size, theme }, development, signal);
}

async function selectRegion(
  bounds: Electron.Rectangle, frame: CaptureFrame, development: boolean, signal: AbortSignal,
): Promise<Uint8Array | null> {
  const overlay = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    show: false,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    enableLargerThanScreen: true,
    acceptFirstMouse: true,
    webPreferences: {
      partition: 'eagle-eye',
      preload: join(__dirname, 'capture-preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  const contents = overlay.webContents;
  const trusted = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => {
    if (!(event.sender === contents && event.senderFrame !== null && event.senderFrame === contents.mainFrame)) return false;
    // Pin the origin too, so only the capture page itself can use this bridge.
    try {
      const url = new URL(event.senderFrame.url || contents.getURL());
      return development
        ? url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port === '5173' && url.pathname.endsWith('capture.html')
        : url.protocol === 'file:' && url.pathname.endsWith('capture.html');
    } catch {
      return false;
    }
  };
  let frameSent = false;
  let shown = false;
  let cancel = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onReady = (event: Electron.IpcMainEvent, ...args: unknown[]) => {
    if (!trusted(event) || args.length || !frameSent || shown || signal.aborted) return;
    shown = true;
    clearTimeout(timer);
    // Cover the chosen display without entering an OS-managed fullscreen Space.
    overlay.show();
    overlay.focus();
  };
  let onFinish: (event: Electron.IpcMainEvent, ...args: unknown[]) => void = () => {};

  try {
    return await new Promise<Uint8Array | null>((resolve, reject) => {
      cancel = () => resolve(null);
      onFinish = (event, ...args) => {
        if (!trusted(event) || args.length !== 1) return;
        const [selection] = args;
        if (selection === null) cancel();
        else if (shown && isCaptureSelection(selection, frame.size)) resolve(selection.png);
        else reject(new Error('The captured region could not be read.'));
      };
      ipcMain.handle(frameChannel, (event, ...args: unknown[]): CaptureChannels[typeof frameChannel]['result'] => {
        if (!trusted(event) || args.length || frameSent || signal.aborted) throw new Error('Request denied.');
        frameSent = true;
        return frame;
      });
      ipcMain.on(readyChannel, onReady);
      ipcMain.on(finishChannel, onFinish);
      signal.addEventListener('abort', cancel, { once: true });
      overlay.once('closed', cancel);
      overlay.on('blur', () => { if (shown) cancel(); });
      contents.once('render-process-gone', () => reject(new Error('The capture window closed unexpectedly.')));
      contents.on('before-input-event', (event, input) => {
        if (input.type === 'keyDown' && input.key === 'Escape') {
          event.preventDefault();
          cancel();
        }
      });
      if (!development) contents.on('devtools-opened', () => contents.closeDevTools());
      contents.setWindowOpenHandler(() => ({ action: 'deny' }));
      contents.on('will-navigate', event => event.preventDefault());
      contents.on('will-redirect', event => event.preventDefault());
      contents.session.setPermissionCheckHandler(() => false);
      contents.session.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
      overlay.setAlwaysOnTop(true, 'screen-saver');
      timer = setTimeout(() => reject(new Error('The capture window did not become ready.')), 15000);
      const loading = development
        ? overlay.loadURL('http://127.0.0.1:5173/capture.html')
        : overlay.loadFile(join(__dirname, '../../dist/capture.html'));
      void loading.catch(reject);
    });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    ipcMain.removeHandler(frameChannel);
    ipcMain.removeListener(readyChannel, onReady);
    ipcMain.removeListener(finishChannel, onFinish);
    if (!overlay.isDestroyed()) overlay.destroy();
  }
}
