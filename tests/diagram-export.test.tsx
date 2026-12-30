// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagramSvgMarkup, downloadDiagram } from '../src/diagram-export';

const svg = () => {
  const element = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  element.setAttribute('viewBox', '0 0 100 50');
  const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  text.textContent = '<safe> & escaped';
  element.appendChild(text);
  document.body.appendChild(element);
  return element;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('diagram export', () => {
  it('serializes a self-contained SVG and escapes text', () => {
    const markup = diagramSvgMarkup(svg());
    expect(markup).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(markup).toContain('&lt;safe&gt; &amp; escaped');
    expect(markup).not.toContain('<safe>');
  });

  it('downloads SVG through a local object URL', async () => {
    const createObjectURL = vi.fn(() => 'blob:diagram-test');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await downloadDiagram(svg(), 'svg');
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(document.querySelector('a')).toBeNull();
  });

  it('rasterizes PNG locally at twice the SVG viewBox size', async () => {
    class MockImage {
      onload?: () => void;
      onerror?: () => void;
      set src(_value: string) { queueMicrotask(() => this.onload?.()); }
    }
    vi.stubGlobal('Image', MockImage);
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:diagram-test'), revokeObjectURL: vi.fn() });
    const context = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
    let width = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback: BlobCallback) {
      width = this.width;
      callback(new Blob(['png'], { type: 'image/png' }));
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await downloadDiagram(svg(), 'png', '#ffffff');
    expect(width).toBe(200);
    expect(context.drawImage).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
  });
});
