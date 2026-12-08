import { useEffect, useState } from 'react';
import { api } from '../api';
import type { AvailableUpdate, UpdateProgress } from '../../shared/protocol';

type Phase =
  | { kind: 'idle' }
  | { kind: 'available'; update: AvailableUpdate }
  | { kind: 'downloading'; update: AvailableUpdate; progress: UpdateProgress }
  | { kind: 'ready'; update: AvailableUpdate }
  | { kind: 'error'; message: string };

/** Shown until the first real progress event arrives, so the banner is never blank. */
const starting: UpdateProgress = { percent: 0, bytesPerSecond: 0, transferred: 0, total: 0 };

/**
 * The update banner. The main process checks for a release a few seconds after launch and pushes
 * what it finds here; the reader decides when to download and when to restart.
 */
export function UpdateNotice() {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });

  useEffect(() => {
    const offAvailable = api.onUpdateAvailable(update => setPhase({ kind: 'available', update }));
    const offProgress = api.onUpdateProgress(progress => {
      setPhase(current => (current.kind === 'downloading' ? { ...current, progress } : current));
    });
    const offReady = api.onUpdateReady(update => setPhase({ kind: 'ready', update }));
    const offError = api.onUpdateError(message => setPhase({ kind: 'error', message }));
    return () => { offAvailable(); offProgress(); offReady(); offError(); };
  }, []);

  if (phase.kind === 'idle') return null;

  if (phase.kind === 'error') {
    return (
      <div className="notice" role="alert">
        <span>Could not check for updates: {phase.message}</span>
        <button type="button" onClick={() => setPhase({ kind: 'idle' })}>Dismiss</button>
      </div>
    );
  }

  const { update } = phase;

  if (phase.kind === 'downloading') {
    return (
      <div className="notice" role="status">
        <span>Downloading Agila {update.version} — {phase.progress.percent}%</span>
      </div>
    );
  }

  return (
    <div className="notice" role="status">
      <span>
        {phase.kind === 'ready'
          ? `Agila ${update.version} is downloaded and ready to install.`
          : `Agila ${update.version} is available.`}
      </span>
      <div className="notice-actions">
        {phase.kind === 'available' && (
          <button
            type="button"
            onClick={() => {
              setPhase({ kind: 'downloading', update, progress: starting });
              void api.downloadUpdate();
            }}
          >
            Download
          </button>
        )}
        {phase.kind === 'ready' && (
          <button type="button" onClick={() => api.installUpdate()}>Restart to install</button>
        )}
        <button type="button" className="reset" onClick={() => setPhase({ kind: 'idle' })}>Later</button>
      </div>
    </div>
  );
}
