import { createHash } from 'node:crypto';

/** Identifies an image without a file path (pasted or from the clipboard) so it can't be attached twice. */
export const imageSource = (data: Uint8Array) => 'image:' + createHash('sha256').update(data).digest('hex');
