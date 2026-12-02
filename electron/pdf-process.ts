import { utilityProcess } from 'electron';
import { join } from 'node:path';
import type { PdfWorkerResponse } from './pdf-worker';

export const defaultPdfTimeoutMs = 60_000;

function abortError(signal: AbortSignal): Error {
  const { reason } = signal;
  return reason instanceof Error ? reason : new DOMException('PDF extraction aborted.', 'AbortError');
}

/** Extracts PDF text in a short-lived, isolated utility process that is killed on completion, abort, or timeout. */
export function readPdfInUtilityProcess(
  bytes: Uint8Array,
  signal?: AbortSignal,
  timeoutMs = defaultPdfTimeoutMs,
): Promise<string> {
  if (signal?.aborted) return Promise.reject(abortError(signal));
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(join(__dirname, 'pdf-worker.js'), [], {
      serviceName: 'Agila PDF reader',
      stdio: 'ignore',
    });
    let settled = false;
    const readError = () => new Error('Could not read this PDF. Check that it opens and is free of password protection.');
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
    const timer = setTimeout(() => finish(new Error('Reading this PDF took too long. Try a smaller file.')), timeoutMs);
    child.once('spawn', () => {
      if (settled) {
        child.kill();
        return;
      }
      try {
        child.postMessage({ bytes });
      } catch {
        finish(readError());
      }
    });
    child.once('message', (response: PdfWorkerResponse) => {
      if (response?.ok === true && typeof response.text === 'string') finish(undefined, response.text);
      else if (response?.ok === false && typeof response.message === 'string') finish(new Error(response.message));
      else finish(readError());
    });
    child.on('error', () => finish(readError()));
    child.once('exit', () => finish(readError()));
  });
}
