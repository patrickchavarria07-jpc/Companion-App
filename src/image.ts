import { fitJpeg } from '../shared/images';
import type { ImagePayload } from '../shared/protocol';

const maxInputBytes = 20 * 1024 * 1024;

/**
 * Decodes an image in the sandboxed renderer and re-encodes it as a downscaled JPEG (which also
 * strips EXIF metadata such as GPS location). Transparent areas are flattened onto white.
 */
export async function encodeImage(file: Blob): Promise<ImagePayload> {
  if (file.size > maxInputBytes) throw new Error('Choose an image under 20 MB.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Could not read that image. Try a PNG, JPEG, or WebP file.');
  }
  try {
    const payload = await fitJpeg(bitmap.width, bitmap.height, async (width, height, quality) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not prepare that image.');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality / 100));
      return blob ? new Uint8Array(await blob.arrayBuffer()) : new Uint8Array();
    });
    if (!payload) throw new Error('This image is too large to send. Try a smaller image.');
    return payload;
  } finally {
    bitmap.close();
  }
}
