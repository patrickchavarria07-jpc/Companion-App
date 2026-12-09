import { readInUtilityProcess } from './document-process';

export const defaultPdfTimeoutMs = 60_000;

/** Extracts PDF text in a short-lived utility process. */
export function readPdfInUtilityProcess(
  bytes: Uint8Array,
  signal?: AbortSignal,
  timeoutMs = defaultPdfTimeoutMs,
): Promise<string> {
  return readInUtilityProcess('pdf-worker.js', 'PDF', { bytes }, signal, timeoutMs);
}
