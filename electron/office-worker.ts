// Entry point for the isolated Office/EPUB utility process (see office-process.ts).
// Parsing untrusted ZIP/XML documents here keeps the archive and XML libraries out of the
// privileged main process and keeps the main process responsive while large files are read.
import { officeText } from './office';

export type OfficeWorkerRequest = { bytes: Uint8Array; extension: string };
export type OfficeWorkerResponse = { ok: true; text: string } | { ok: false; message: string };

process.parentPort.once('message', async ({ data }: { data: OfficeWorkerRequest }) => {
  let response: OfficeWorkerResponse;
  try {
    response = { ok: true, text: officeText(new Uint8Array(data.bytes), data.extension) };
  } catch (error) {
    response = { ok: false, message: error instanceof Error ? error.message : 'Could not read this document.' };
  }
  process.parentPort.postMessage(response);
});
