import type { DocumentWorkerResponse, OfficeWorkerRequest } from './document-process';
import { officeText } from './office';

process.parentPort.once('message', async ({ data }: { data: OfficeWorkerRequest }) => {
  let response: DocumentWorkerResponse;
  try {
    response = { ok: true, text: await officeText(data.bytes, data.extension) };
  } catch (error) {
    response = { ok: false, message: error instanceof Error ? error.message : 'Could not read this Office file.' };
  }
  process.parentPort.postMessage(response);
});
