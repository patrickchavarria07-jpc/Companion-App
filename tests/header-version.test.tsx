// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { Header } from '../src/components/Header';

const packageVersion = (JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { version: string }).version;

describe('panel header version', () => {
  it('shows the package.json release version next to the app name', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const noop = () => {};
    await act(async () => {
      root.render(createElement(Header, {
        view: 'chat', onToggle: noop, onCollapse: noop, onQuit: noop,
        dragHandlers: { onPointerDown: noop, onPointerMove: noop, onPointerUp: noop, onPointerCancel: noop, onLostPointerCapture: noop },
      }));
    });
    const badge = container.querySelector('.app-version');
    // The header is one line: the provider/model moved into the composer's model pill.
    expect(container.querySelector('.identity > span')).toBeNull();
    expect(badge?.textContent).toBe(`v${packageVersion}`);
    expect(container.querySelector('h1')?.textContent).toContain(`v${packageVersion}`);
    await act(async () => root.unmount());
    container.remove();
  });
});
