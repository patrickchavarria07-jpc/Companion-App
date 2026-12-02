import { imageLimits, type ImagePayload } from './protocol';

/** Encodes the source image at the given size and JPEG quality (0–100). */
export type JpegEncoder = (width: number, height: number, quality: number) => Uint8Array | Promise<Uint8Array>;

/**
 * Downscales to `imageLimits.maxSide`, then lowers JPEG quality and size until the result fits
 * `imageLimits.bytes`. Resolves undefined if even a small version doesn't fit. Shared by the
 * renderer (canvas, for dropped/pasted files) and the main process (OS clipboard screenshots).
 */
export async function fitJpeg(width: number, height: number, encode: JpegEncoder): Promise<ImagePayload | undefined> {
  if (!(width >= 1 && height >= 1)) return undefined;
  let scale = Math.min(1, imageLimits.maxSide / Math.max(width, height));
  for (let attempt = 0; attempt < 6; attempt++) {
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    for (const quality of [85, 70]) {
      const data = await encode(w, h, quality);
      if (data.byteLength && data.byteLength <= imageLimits.bytes) return { mime: 'image/jpeg', data, width: w, height: h };
    }
    scale *= 0.75;
  }
  return undefined;
}
