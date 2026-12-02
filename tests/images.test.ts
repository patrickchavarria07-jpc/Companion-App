import { describe, expect, it, vi } from 'vitest';
import { imageSource } from '../electron/images';
import { fitJpeg } from '../shared/images';
import { imageLimits } from '../shared/protocol';

const bytes = (length: number) => new Uint8Array(length).fill(1);

describe('fitJpeg', () => {
  it('downscales the longest side to the limit and keeps the aspect ratio', async () => {
    const encode = vi.fn<(width: number, height: number, quality: number) => Uint8Array>(() => bytes(1000));
    const result = await fitJpeg(4096, 2048, encode);
    expect(result).toMatchObject({ mime: 'image/jpeg', width: imageLimits.maxSide, height: 1024 });
    expect(encode).toHaveBeenCalledWith(2048, 1024, 85);
  });

  it('keeps small images at full size', async () => {
    expect(await fitJpeg(800, 600, () => bytes(10))).toMatchObject({ width: 800, height: 600 });
  });

  it('lowers quality, then size, until the image fits', async () => {
    const encode = vi.fn((w: number, _h: number, quality: number) =>
      bytes(quality === 70 && w <= 1536 ? 100 : imageLimits.bytes + 1));
    const result = await fitJpeg(2048, 2048, encode);
    expect(encode.mock.calls.map(([w, , q]) => [w, q])).toEqual([[2048, 85], [2048, 70], [1536, 85], [1536, 70]]);
    expect(result).toMatchObject({ width: 1536, height: 1536 });
  });

  it('gives up on images that never fit or have no size', async () => {
    expect(await fitJpeg(2048, 2048, () => bytes(imageLimits.bytes + 1))).toBeUndefined();
    expect(await fitJpeg(0, 10, () => bytes(1))).toBeUndefined();
  });
});

describe('imageSource', () => {
  it('identifies images by content', () => {
    expect(imageSource(bytes(5))).toBe(imageSource(bytes(5)));
    expect(imageSource(bytes(5))).not.toBe(imageSource(bytes(6)));
    expect(imageSource(bytes(5))).toMatch(/^image:[a-f0-9]{64}$/);
  });
});
