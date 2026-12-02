// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Buddy } from '../shared/protocol';
import { Markdown } from '../src/Markdown';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
const writeClipboard = vi.fn<(text: string) => Promise<void>>(async () => {});

beforeEach(() => {
  vi.useFakeTimers();
  writeClipboard.mockReset().mockResolvedValue(undefined);
  window.buddy = { writeClipboard } as unknown as Buddy;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});
async function render(text: string) {
  await act(async () => root.render(<Markdown text={text} />));
}
const buttons = () => [...container.querySelectorAll<HTMLButtonElement>('button[aria-label="Copy code block"]')];

describe('per-block Copy', () => {
  it('adds one button to each prompt block and copies only the selected block', async () => {
    await render('## Tag-based prompt\n\n```\nmasterpiece, anime aesthetic\n```\n\n## Negative prompt\n\n```text\nphotorealistic, 3D render\n```\n\nOther prose and `inline code`.');
    expect(buttons()).toHaveLength(2);
    await act(async () => buttons()[1].click());
    expect(writeClipboard).toHaveBeenCalledExactlyOnceWith('photorealistic, 3D render');
    expect(buttons()[1].textContent).toBe('Copied');
    expect(buttons()[0].textContent).toBe('Copy');
    expect(container.querySelector('[role="status"]')?.textContent).toBe('');
    await act(async () => { vi.advanceTimersByTime(1500); });
    expect(buttons()[1].textContent).toBe('Copy');
  });

  it('preserves indentation, Unicode, special characters, and intentional blank lines', async () => {
    const source = '  const greeting = "Kumusta — <hello> & $a$";\n\n    next();\n';
    await render('```ts\n' + source + '\n```');
    await act(async () => buttons()[0].click());
    expect(writeClipboard).toHaveBeenCalledExactlyOnceWith(source);
    expect(container.querySelector('pre code')?.className).toBe('language-ts');
    expect(container.querySelector('pre img')).toBeNull();
  });

  it('supports indented code blocks but not inline code or rendered math/diagrams', async () => {
    await render('    indented prompt\n\n`inline` and $a^2$.\n\n```agila-triangle\n{"a":"a","b":"b","c":"c"}\n```');
    expect(buttons()).toHaveLength(1);
    expect(container.querySelector('.triangle-diagram')).not.toBeNull();
    await act(async () => buttons()[0].click());
    expect(writeClipboard).toHaveBeenCalledExactlyOnceWith('indented prompt');
  });

  it('shows a local error when the clipboard fails and allows retrying', async () => {
    writeClipboard.mockRejectedValueOnce(new Error('Clipboard unavailable'));
    await render('```\nCopy this\n```');
    await act(async () => buttons()[0].click());
    expect(buttons()[0].textContent).toBe('Copy');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Could not copy this block');
    await act(async () => buttons()[0].click());
    expect(writeClipboard).toHaveBeenCalledTimes(2);
    expect(buttons()[0].textContent).toBe('Copied');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Block copied to clipboard.');
  });

  it('copies the latest streamed block content and resets old success feedback', async () => {
    await render('```text\nPartial');
    await act(async () => buttons()[0].click());
    expect(writeClipboard).toHaveBeenLastCalledWith('Partial');
    await render('```text\nPartial and complete\n```');
    expect(buttons()[0].textContent).toBe('Copy');
    await act(async () => buttons()[0].click());
    expect(writeClipboard).toHaveBeenLastCalledWith('Partial and complete');
  });

  it('ignores a stale clipboard completion after block content changes', async () => {
    let resolve!: () => void;
    writeClipboard.mockImplementationOnce(() => new Promise<void>(done => { resolve = done; }));
    await render('```\nBefore\n```');
    await act(async () => buttons()[0].click());
    expect(buttons()[0].disabled).toBe(true);
    await render('```\nAfter\n```');
    await act(async () => resolve());
    expect(buttons()[0].textContent).toBe('Copy');
    expect(buttons()[0].disabled).toBe(false);
  });

  it('clears feedback timers when a block unmounts', async () => {
    await render('```\nHello\n```');
    await act(async () => buttons()[0].click());
    expect(vi.getTimerCount()).toBe(1);
    await render('No code here.');
    expect(vi.getTimerCount()).toBe(0);
  });
});
