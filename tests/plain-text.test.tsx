// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { Markdown } from '../src/Markdown';
import { renderedText } from '../src/plain-text';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
});

async function render(text: string): Promise<HTMLElement> {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<Markdown text={text} />);
  });
  return container.querySelector<HTMLElement>('.markdown')!;
}

describe('renderedText', () => {
  it('drops the math delimiters and emphasis the renderer already consumed', async () => {
    const body = await render('**Pythagorean theorem**\n\n$a^2 + b^2 = c^2$');
    expect(renderedText(body)).toBe('Pythagorean theorem\n\na^2 + b^2 = c^2');
  });

  it('keeps block structure as newlines and drops heading markers', async () => {
    const body = await render('# Title\n\nSome *italic* text\n\n- one\n- two');
    expect(renderedText(body)).toBe('Title\n\nSome italic text\n\none\ntwo');
  });

  it('keeps code content but not the copy button', async () => {
    const body = await render('```js\nconst x = 1;\n```');
    const text = renderedText(body);
    expect(text).toContain('const x = 1;');
    expect(text).not.toContain('Copy');
  });

  it('copies math as the TeX it was given, not the hidden MathML', async () => {
    const body = await render('$\\frac{1}{2}$');
    expect(renderedText(body)).toBe('\\frac{1}{2}');
  });

  it('keeps a blank line between paragraphs but single lines in a list', async () => {
    const body = await render('First paragraph.\n\n- one\n- two\n\nSecond paragraph.');
    expect(renderedText(body)).toBe('First paragraph.\n\none\ntwo\n\nSecond paragraph.');
  });
});
