import { describe, expect, it } from 'vitest';
import { captureRegion, displayPixelSize, isCaptureSelection, pngSize } from '../shared/capture';

function pngHeader(width: number, height: number) {
  const png = new Uint8Array(33);
  const header = new DataView(png.buffer);
  header.setUint32(0, 0x89504e47);
  header.setUint32(4, 0x0d0a1a0a);
  header.setUint32(8, 13);
  header.setUint32(12, 0x49484452);
  header.setUint32(16, width);
  header.setUint32(20, height);
  return png;
}

describe('Eagle Eye crop coordinates', () => {
  it('rounds the display capture request to physical pixels at fractional scales', () => {
    expect(displayPixelSize({ width: 1537, height: 865 }, 1.25)).toEqual({ width: 1921, height: 1081 });
    expect(displayPixelSize({ width: 1920, height: 1080 }, 2)).toEqual({ width: 3840, height: 2160 });
  });

  it('maps a reverse drag using actual frame dimensions and independently rounded edges', () => {
    const viewport = { width: 1000, height: 700 };
    const frame = { width: 1250, height: 874 };
    expect(captureRegion({ x: 311, y: 300 }, { x: 115, y: 99 }, viewport, frame))
      .toEqual({ x: 144, y: 124, width: 245, height: 251 });
  });

  it('clamps points outside the overlay and includes the last row and column', () => {
    const viewport = { width: 800, height: 600 };
    const frame = { width: 1600, height: 1200 };
    expect(captureRegion({ x: -30, y: -20 }, { x: 910, y: 645 }, viewport, frame))
      .toEqual({ x: 0, y: 0, ...frame });
    expect(captureRegion({ x: 799.5, y: 599.5 }, { x: 900, y: 645 }, viewport, frame))
      .toEqual({ x: 1599, y: 1199, width: 1, height: 1 });
  });
});

describe('Eagle Eye crop IPC validation', () => {
  const frame = { width: 800, height: 600 };
  const region = { x: 700, y: 500, width: 100, height: 100 };
  const png = pngHeader(region.width, region.height);

  it('accepts a bounded PNG crop and reads its header from an IPC byte view', () => {
    const bytes = new Uint8Array(40);
    bytes.set(png, 6);
    const view = bytes.subarray(6, 39);
    expect(pngSize(view)).toEqual({ width: 100, height: 100 });
    expect(isCaptureSelection({ region, png: view }, frame)).toBe(true);
  });

  it('rejects malformed, non-integer, sub-minimum and out-of-bounds coordinates', () => {
    for (const invalid of [null, [], {}, { ...region, x: NaN }, { ...region, x: '0' },
      { ...region, y: 0.5 }, { ...region, y: -1 }, { ...region, width: 9 }, { ...region, x: 701 }]) {
      expect(isCaptureSelection({ region: invalid, png }, frame)).toBe(false);
    }
    expect(isCaptureSelection({ region: { x: 790, y: 590, width: 10, height: 10 }, png: pngHeader(10, 10) }, frame)).toBe(true);
  });

  it('rejects invalid byte types, signatures, cropped dimensions and oversized payloads', () => {
    const tooLarge = new Uint8Array(2 * 1024 * 1024);
    tooLarge.set(png);
    for (const invalid of [Array.from(png), new Uint8Array(33), png.subarray(0, 23), pngHeader(100, 99), tooLarge]) {
      expect(isCaptureSelection({ region, png: invalid }, frame)).toBe(false);
    }
  });
});
