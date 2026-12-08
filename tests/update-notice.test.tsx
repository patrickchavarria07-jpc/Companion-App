// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const listeners: Record<'available' | 'progress' | 'ready' | 'error', ((payload: never) => void)[]> = {
    available: [], progress: [], ready: [], error: [],
  };
  return {
    listeners,
    downloadUpdate: vi.fn(async () => {}),
    installUpdate: vi.fn(),
  };
});

vi.mock('../src/api', () => ({
  api: {
    onUpdateAvailable: (callback: (update: unknown) => void) => {
      mocks.listeners.available.push(callback as (payload: never) => void);
      return () => {};
    },
    onUpdateProgress: (callback: (progress: unknown) => void) => {
      mocks.listeners.progress.push(callback as (payload: never) => void);
      return () => {};
    },
    onUpdateReady: (callback: (update: unknown) => void) => {
      mocks.listeners.ready.push(callback as (payload: never) => void);
      return () => {};
    },
    onUpdateError: (callback: (message: string) => void) => {
      mocks.listeners.error.push(callback as (payload: never) => void);
      return () => {};
    },
    downloadUpdate: mocks.downloadUpdate,
    installUpdate: mocks.installUpdate,
  },
}));

const { UpdateNotice } = await import('../src/components/UpdateNotice');

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

async function renderNotice() {
  const container = document.createElement('div');
  document.body.replaceChildren(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(UpdateNotice)); });
  return { root, container };
}

function emit(kind: 'available' | 'progress' | 'ready' | 'error', payload: unknown) {
  for (const listener of mocks.listeners[kind]) listener(payload as never);
}

const update = { version: '1.0.1', releaseNotes: null };

beforeEach(() => {
  for (const list of Object.values(mocks.listeners)) list.length = 0;
  vi.clearAllMocks();
});

afterEach(async () => {
  document.body.replaceChildren();
});

describe('UpdateNotice', () => {
  it('says nothing until the main process reports an update', async () => {
    const { root, container } = await renderNotice();
    expect(container.querySelector('.notice')).toBeNull();
    expect(container.textContent).toBe('');
    await act(async () => { root.unmount(); });
  });

  it('offers to download a found update, then shows progress', async () => {
    const { root, container } = await renderNotice();
    await act(async () => { emit('available', update); });
    expect(container.textContent).toContain('Agila 1.0.1 is available');

    const download = [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find(button => button.textContent === 'Download')!;
    await act(async () => { download.click(); });
    expect(mocks.downloadUpdate).toHaveBeenCalledOnce();
    expect(container.textContent).toContain('Downloading Agila 1.0.1');

    await act(async () => { emit('progress', { percent: 42, bytesPerSecond: 10, transferred: 1, total: 2 }); });
    expect(container.textContent).toContain('42%');
    await act(async () => { root.unmount(); });
  });

  it('offers to restart once the update has downloaded', async () => {
    const { root, container } = await renderNotice();
    await act(async () => { emit('ready', update); });
    const restart = [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find(button => button.textContent === 'Restart to install')!;
    await act(async () => { restart.click(); });
    expect(mocks.installUpdate).toHaveBeenCalledOnce();
    await act(async () => { root.unmount(); });
  });

  it('can be put off, and then stays out of the way', async () => {
    const { root, container } = await renderNotice();
    await act(async () => { emit('available', update); });
    const later = [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find(button => button.textContent === 'Later')!;
    await act(async () => { later.click(); });
    expect(container.querySelector('.notice')).toBeNull();
    await act(async () => { root.unmount(); });
  });

  it('reports a failed check instead of failing silently', async () => {
    const { root, container } = await renderNotice();
    await act(async () => { emit('error', 'boom: no route to host'); });
    const notice = container.querySelector('.notice');
    expect(notice?.getAttribute('role')).toBe('alert');
    expect(container.textContent).toContain('no route to host');
    await act(async () => { root.unmount(); });
  });
});
