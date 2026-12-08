import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => {
  const listeners: Record<string, ((...args: never[]) => void)[]> = {};
  return {
    isPackaged: true,
    listeners,
    send: vi.fn(),
    autoUpdater: {
      autoDownload: true,
      autoInstallOnAppQuit: true,
      allowDowngrade: true,
      on: vi.fn((event: string, handler: (...args: never[]) => void) => {
        (listeners[event] ??= []).push(handler);
      }),
      setFeedURL: vi.fn(),
      checkForUpdates: vi.fn(async () => {}),
      downloadUpdate: vi.fn(async () => {}),
      quitAndInstall: vi.fn(),
    },
  };
});

vi.mock('electron', () => ({ app: { get isPackaged() { return state.isPackaged; } } }));
vi.mock('electron-updater', () => ({ autoUpdater: state.autoUpdater }));

const { startUpdater, checkForUpdates, downloadUpdate, installUpdate } = await import('../electron/updater');

const window = { isDestroyed: () => false, webContents: { send: state.send } } as unknown as Electron.BrowserWindow;

function handler(event: string) {
  const list = state.listeners[event];
  if (!list?.length) throw new Error('no listener registered for ' + event);
  return list[0];
}

beforeEach(() => {
  state.isPackaged = true;
  state.send.mockClear();
  vi.clearAllMocks();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('updater', () => {
  it('points at the GitHub releases feed and never downloads or installs on its own', async () => {
    startUpdater(() => window);
    expect(state.autoUpdater.setFeedURL).toHaveBeenCalledExactlyOnceWith({
      provider: 'github', owner: 'patrickchavarria07-jpc', repo: 'Companion-App',
    });
    expect(state.autoUpdater.autoDownload).toBe(false);
    expect(state.autoUpdater.autoInstallOnAppQuit).toBe(false);
    expect(state.autoUpdater.allowDowngrade).toBe(false);
    // The startup check is delayed so the panel can mount first.
    expect(state.autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(state.autoUpdater.checkForUpdates).toHaveBeenCalledOnce();
  });

  it('forwards a found release, its progress, and the ready/error events to the panel', async () => {
    startUpdater(() => window);
    handler('update-available')({ version: '1.0.1', releaseNotes: 'notes' } as never);
    expect(state.send).toHaveBeenLastCalledWith('buddy:updateAvailable', { version: '1.0.1', releaseNotes: 'notes' });

    handler('download-progress')({ percent: 42.4, bytesPerSecond: 5, transferred: 1, total: 2 } as never);
    expect(state.send).toHaveBeenLastCalledWith('buddy:updateProgress', {
      percent: 42, bytesPerSecond: 5, transferred: 1, total: 2,
    });

    handler('update-downloaded')({ version: '1.0.1', releaseNotes: null } as never);
    expect(state.send).toHaveBeenLastCalledWith('buddy:updateReady', { version: '1.0.1', releaseNotes: null });

    handler('error')(new Error('no route to host') as never);
    expect(state.send).toHaveBeenLastCalledWith('buddy:updateError', 'no route to host');
  });

  it('drops structured release notes instead of guessing how to render them', () => {
    startUpdater(() => window);
    handler('update-available')({ version: '1.0.1', releaseNotes: [{ version: '1.0.1', note: 'fixed' }] } as never);
    expect(state.send).toHaveBeenLastCalledWith('buddy:updateAvailable', { version: '1.0.1', releaseNotes: null });
  });

  it('does nothing at all in a development build, where there is no feed', () => {
    state.isPackaged = false;
    startUpdater(() => window);
    expect(state.autoUpdater.setFeedURL).not.toHaveBeenCalled();
    expect(state.autoUpdater.on).not.toHaveBeenCalled();
  });

  it('exposes the tray menu actions', async () => {
    await checkForUpdates();
    expect(state.autoUpdater.checkForUpdates).toHaveBeenCalledOnce();
    await downloadUpdate();
    expect(state.autoUpdater.downloadUpdate).toHaveBeenCalledOnce();
    installUpdate();
    expect(state.autoUpdater.quitAndInstall).toHaveBeenCalledOnce();
  });
});
