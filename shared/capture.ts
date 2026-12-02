import type { CaptureRegion, CaptureSelection, CaptureSize } from './protocol';

type Point = { x: number; y: number };
export const minimumCapturePixels = 10;

export function displayPixelSize(bounds: CaptureSize, scaleFactor: number): CaptureSize {
  return { width: Math.round(bounds.width * scaleFactor), height: Math.round(bounds.height * scaleFactor) };
}

/** Maps overlay coordinates to the actual frame pixels, including fractional scales and rounding. */
export function captureRegion(start: Point, end: Point, viewport: CaptureSize, frame: CaptureSize): CaptureRegion {
  const pixel = (value: number, extent: number, pixels: number) =>
    Math.round(Math.min(1, Math.max(0, value / extent)) * pixels);
  const left = pixel(Math.min(start.x, end.x), viewport.width, frame.width);
  const top = pixel(Math.min(start.y, end.y), viewport.height, frame.height);
  const right = pixel(Math.max(start.x, end.x), viewport.width, frame.width);
  const bottom = pixel(Math.max(start.y, end.y), viewport.height, frame.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function pngSize(png: Uint8Array): CaptureSize | undefined {
  if (png.byteLength < 33) return;
  const header = new DataView(png.buffer, png.byteOffset, png.byteLength);
  if (header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a
    || header.getUint32(8) !== 13 || header.getUint32(12) !== 0x49484452) return;
  const width = header.getUint32(16);
  const height = header.getUint32(20);
  if (width && height) return { width, height };
}

/** Validates the crop envelope and PNG header. Image decoding stays in sandboxed renderers. */
export function isCaptureSelection(value: unknown, frame: CaptureSize): value is CaptureSelection {
  if (!value || typeof value !== 'object' || !('region' in value) || !('png' in value)) return false;
  const region = value.region;
  if (!region || typeof region !== 'object' || !(value.png instanceof Uint8Array)) return false;
  const { x, y, width, height } = region as Partial<CaptureRegion>;
  if (typeof x !== 'number' || typeof y !== 'number' || typeof width !== 'number' || typeof height !== 'number'
    || ![x, y, width, height].every(Number.isSafeInteger) || x < 0 || y < 0
    || width < minimumCapturePixels || height < minimumCapturePixels
    || width > frame.width - x || height > frame.height - y) return false;
  // Allow raw RGBA plus compression and chunk overhead.
  if (value.png.byteLength > width * height * 4 + 1024 * 1024) return false;
  const size = pngSize(value.png);
  return size?.width === width && size.height === height;
}
