import { app, type BrowserWindow } from 'electron';
import { autoUpdater, type ProgressInfo } from 'electron-updater';
import type { AvailableUpdate, UpdateProgress } from '../shared/protocol';

/**
 * Auto-update, driven by electron-updater.
 *
 * The feed is not set here: it comes from `resources/app-update.yml`, which electron-builder writes
 * from the `publish` block in package.json for the same release that produces `latest.yml`. Nothing
 * is checked in development, where there is no such file next to `npm run dev`.
 */
let started = false;

export function startUpdater(getWindow: () => BrowserWindow | null) {
  if (!app.isPackaged || started) return;
  started = true;

  // The reader decides when to download and when to restart, so nothing happens unannounced.
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;

  const send = (channel: string, payload: unknown) => {
    const target = getWindow();
    if (target && !target.isDestroyed()) target.webContents.send(channel, payload);
  };

  autoUpdater.on('update-available', info => {
    send('buddy:updateAvailable', toAvailable(info.version, info.releaseNotes));
  });
  autoUpdater.on('download-progress', (info: ProgressInfo) => {
    const progress: UpdateProgress = {
      percent: Math.round(info.percent),
      bytesPerSecond: info.bytesPerSecond,
      transferred: info.transferred,
      total: info.total,
    };
    send('buddy:updateProgress', progress);
  });
  autoUpdater.on('update-downloaded', info => {
    send('buddy:updateReady', toAvailable(info.version, info.releaseNotes));
  });
  autoUpdater.on('error', error => {
    send('buddy:updateError', error instanceof Error ? error.message : String(error));
  });

  // Wait a few seconds so the panel is mounted before the first check's events arrive.
  setTimeout(() => { void autoUpdater.checkForUpdates(); }, 10_000);
}

/**
 * electron-updater types `releaseNotes` as either markdown or a structured list depending on the
 * provider. Nothing renders it yet, so keep the string form and drop the rest rather than guessing.
 */
function toAvailable(version: string, releaseNotes: unknown): AvailableUpdate {
  return { version, releaseNotes: typeof releaseNotes === 'string' ? releaseNotes : null };
}

/** Checks again now, for the tray menu's "Check for updates". Safe to call repeatedly. */
export async function checkForUpdates() {
  if (!app.isPackaged) return;
  await autoUpdater.checkForUpdates();
}

/** Downloads the release a check found. Progress arrives through `buddy:updateProgress`. */
export async function downloadUpdate() {
  if (!app.isPackaged) return;
  await autoUpdater.downloadUpdate();
}

/** Quits and installs the downloaded release. Only useful once `buddy:updateReady` has fired. */
export function installUpdate() {
  if (!app.isPackaged) return;
  autoUpdater.quitAndInstall(false, true);
}
