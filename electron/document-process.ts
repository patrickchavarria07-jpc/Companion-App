import { utilityProcess } from 'electron';
import { join } from 'node:path';
import type { OfficeExtension } from '../shared/protocol';

export type DocumentWorkerResponse = { ok: true; text: string } | { ok: false; message: string };
export type OfficeWorkerRequest = { bytes: Uint8Array; extension: OfficeExtension };

/** Extracts Office document text in a short-lived utility process. */
export function readOfficeInUtilityProcess(bytes: Uint8Array, extension: OfficeExtension, signal?: AbortSignal): Promise<string> {
  const request: OfficeWorkerRequest = { bytes, extension };
  return readInUtilityProcess('office-worker.js', 'Office file', request, signal, 60_000);
}

export function readInUtilityProcess(
  worker: 'pdf-worker.js' | 'office-worker.js',
  label: 'PDF' | 'Office file',
  request: { bytes: Uint8Array },
  signal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<string> {
  const abortError = () => signal?.reason instanceof Error
    ? signal.reason
    : new DOMException('Document extraction aborted.', 'AbortError');
  if (signal?.aborted) return Promise.reject(abortError());

  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(join(__dirname, worker), [], {
      serviceName: 'Agila ' + label + ' reader',
      stdio: 'ignore',
    });
    let settled = false;
    const readError = () => new Error('Could not read this ' + label + '. Check that it opens and is free of password protection.');
    const onAbort = () => finish(abortError());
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
    const timer = setTimeout(() => finish(new Error('Reading this ' + label + ' took too long. Try a smaller file.')), timeoutMs);
    child.once('spawn', () => {
      if (settled) {
        child.kill();
        return;
      }
      try {
        child.postMessage(request);
      } catch {
        finish(readError());
      }
    });
    child.once('message', (response: DocumentWorkerResponse) => {
      if (response?.ok === true && typeof response.text === 'string') finish(undefined, response.text);
      else if (response?.ok === false && typeof response.message === 'string') finish(new Error(response.message));
      else finish(readError());
    });
    child.on('error', () => finish(readError()));
    child.once('exit', () => finish(readError()));
  });
}
