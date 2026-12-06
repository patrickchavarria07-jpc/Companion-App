import { utilityProcess } from 'electron';
import { join } from 'node:path';
import type { OfficeWorkerResponse } from './office-worker';

export const defaultOfficeTimeoutMs = 60_000;

function abortError(signal: AbortSignal): Error {
  const { reason } = signal;
  return reason instanceof Error ? reason : new DOMException('Document extraction aborted.', 'AbortError');
}

/**
 * Extracts Office/EPUB text in a short-lived, isolated utility process that is killed on completion,
 * abort, or timeout — mirroring the PDF reader so untrusted ZIP/XML parsing stays out of main.
 */
export function readOfficeInUtilityProcess(
  bytes: Uint8Array,
  extension: string,
  signal?: AbortSignal,
  timeoutMs = defaultOfficeTimeoutMs,
): Promise<string> {
  if (signal?.aborted) return Promise.reject(abortError(signal));
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(join(__dirname, 'office-worker.js'), [], {
      serviceName: 'Agila document reader',
      stdio: 'ignore',
    });
    let settled = false;
    const readError = () => new Error('Could not read this document. The file may be corrupt or password-protected.');
    const onAbort = () => finish(abortError(signal!));
    const finish = (error: Error | undefined, text = '') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (child.pid !== undefined) child.kill();
      if (error) reject(error);
      else resolve(text);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => finish(new Error('Reading this document took too long. Try a smaller file.')), timeoutMs);
    child.once('spawn', () => {
      if (settled) {
        child.kill();
        return;
      }
      try {
        child.postMessage({ bytes, extension });
      } catch {
        finish(readError());
      }
    });
    child.once('message', (response: OfficeWorkerResponse) => {
      if (response?.ok === true && typeof response.text === 'string') finish(undefined, response.text);
      else if (response?.ok === false && typeof response.message === 'string') finish(new Error(response.message));
      else finish(readError());
    });
    child.on('error', () => finish(readError()));
    child.once('exit', () => finish(readError()));
  });
}
