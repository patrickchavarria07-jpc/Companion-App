import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createFromPath, createFromBuffer, resize, isEmpty } = vi.hoisted(() => ({
  createFromPath: vi.fn(), createFromBuffer: vi.fn(), resize: vi.fn(), isEmpty: vi.fn(),
}));
vi.mock('electron', () => ({ nativeImage: { createFromPath, createFromBuffer } }));
const { themeIcon } = await import('../electron/theme-icon');

beforeEach(() => {
  vi.clearAllMocks();
  createFromPath.mockReturnValue({ resize, isEmpty });
  isEmpty.mockReturnValue(false);
  resize.mockReturnValue('eagle image');
  createFromBuffer.mockReturnValue('robot image');
});

describe('runtime theme icons', () => {
  it('keeps the generated robot icon for Default', () => {
    expect(themeIcon('default', 32)).toBe('robot image');
    expect(createFromPath).not.toHaveBeenCalled();
    expect(createFromBuffer).toHaveBeenCalledOnce();
    const png = createFromBuffer.mock.calls[0][0] as Buffer;
    expect(png.subarray(1, 4).toString()).toBe('PNG');
  });

  it('loads the bundled eagle and resizes it for window/tray use', () => {
    expect(themeIcon('eagle', 64)).toBe('eagle image');
    expect(createFromPath.mock.calls[0][0].replaceAll('\\', '/')).toMatch(/\/assets\/themes\/eagle\.png$/);
    expect(resize).toHaveBeenCalledWith({ width: 64, height: 64 });
    expect(createFromBuffer).not.toHaveBeenCalled();
  });

  it('loads the golden eagle emblem for the window and tray', () => {
    expect(themeIcon('golden-eagle', 32)).toBe('eagle image');
    expect(createFromPath.mock.calls[0][0].replaceAll('\\', '/')).toMatch(/\/assets\/themes\/golden-eagle\.jpg$/);
    expect(resize).toHaveBeenCalledWith({ width: 32, height: 32 });
  });

  it('falls back to the original icon if the eagle asset is unavailable', () => {
    isEmpty.mockReturnValueOnce(true);
    expect(themeIcon('eagle', 32)).toBe('robot image');
    expect(resize).not.toHaveBeenCalled();
    expect(createFromBuffer).toHaveBeenCalledOnce();
  });
});
