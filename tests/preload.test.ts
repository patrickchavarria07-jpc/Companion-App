import { describe, expect, it, vi } from 'vitest';
import type { Buddy } from '../shared/protocol';

const { exposeInMainWorld, invoke } = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(async () => {}),
}));

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld },
  ipcRenderer: { invoke },
  webUtils: {},
}));

await import('../electron/preload');
const [bridgeName, exposed] = exposeInMainWorld.mock.calls[0];
const buddy = exposed as Buddy;

describe('clipboard preload bridge', () => {
  it('exposes a narrow native text-write method on buddy', async () => {
    expect(bridgeName).toBe('buddy');
    const text = 'Hello\n**Markdown** $a^2$ — Agila';
    await buddy.writeClipboard(text);
    expect(invoke).toHaveBeenLastCalledWith('buddy:writeClipboard', text);
  });

  it('propagates native write errors so the UI can report failure', async () => {
    invoke.mockRejectedValueOnce(new Error('Clipboard unavailable'));
    await expect(buddy.writeClipboard('hello')).rejects.toThrow('Clipboard unavailable');
  });
});
