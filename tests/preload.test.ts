import { describe, expect, it, vi } from 'vitest';
import type { AgentTaskInput, Buddy, CaptureOverlayBridge } from '../shared/protocol';

const { exposeInMainWorld, invoke, on, removeListener, send, listeners } = vi.hoisted(() => {
  const listeners: Record<string, (...args: unknown[]) => void> = {};
  return {
    exposeInMainWorld: vi.fn(),
    invoke: vi.fn(async () => {}),
    on: vi.fn((channel: string, listener: (...args: unknown[]) => void) => {
      listeners[channel] = listener;
    }),
    removeListener: vi.fn(),
    send: vi.fn(),
    listeners,
  };
});

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld },
  ipcRenderer: { invoke, on, removeListener, send },
  webUtils: {},
}));

await import('../electron/preload');
const [bridgeName, exposed] = exposeInMainWorld.mock.calls[0];
const buddy = exposed as Buddy;

describe('push-to-talk preload bridge', () => {
  it('queues a startup shortcut and forwards toggles until unsubscribed', () => {
    const callback = vi.fn();
    const listener = listeners['buddy:voiceShortcut'];
    expect(listener).toBeDefined();
    listener!({ sender: 'shortcut before renderer subscribed' });
    const unsubscribe = buddy.onVoiceShortcut(callback);
    expect(callback).toHaveBeenCalledOnce();
    listener!({ sender: 'private IPC event' });
    expect(callback).toHaveBeenCalledTimes(2);
    unsubscribe();
    listener!({ sender: 'private IPC event' });
    expect(callback).toHaveBeenCalledTimes(2);
  });
});

describe('Agent streaming preload bridge', () => {
  it('forwards the per-turn run ID and streams response chunks until unsubscribed', async () => {
    const callback = vi.fn();
    const unsubscribe = buddy.onAgentChunk(callback);
    const listener = listeners['buddy:agentChunk'];
    expect(listener).toBeDefined();
    listener!({ sender: 'private IPC event' }, { runId: 'agent-run-1', text: 'It is working.' });
    expect(callback).toHaveBeenCalledWith({ runId: 'agent-run-1', text: 'It is working.' });
    unsubscribe();
    expect(removeListener).toHaveBeenCalledWith('buddy:agentChunk', listener);
    expect(callback).toHaveBeenCalledOnce();

    const input: AgentTaskInput = {
      turnId: 'agent-user-turn-1',
      task: 'Inspect this repository',
      message: { role: 'user', content: 'Inspect this repository' },
      search: true,
    };
    await buddy.agentTask('workspace-1', input, 'agent-run-1');
    expect(invoke).toHaveBeenLastCalledWith('buddy:agentTask', 'workspace-1', input, 'agent-run-1');
    await buddy.agentTask('workspace-1', input, 'agent-run-2', true);
    expect(invoke).toHaveBeenLastCalledWith('buddy:agentTask', 'workspace-1', input, 'agent-run-2', true);
    await buddy.chooseAgentRepository('workspace-1');
    expect(invoke).toHaveBeenLastCalledWith('buddy:chooseAgentRepository', 'workspace-1');
    await buddy.agentApplyLocally('workspace-1');
    expect(invoke).toHaveBeenLastCalledWith('buddy:agentApplyLocally', 'workspace-1');
    await buddy.agentRevertFile('workspace-1', 'src/one.ts');
    expect(invoke).toHaveBeenLastCalledWith('buddy:agentRevertFile', 'workspace-1', 'src/one.ts');
    await buddy.agentRefreshPullRequest('workspace-1');
    expect(invoke).toHaveBeenLastCalledWith('buddy:agentRefreshPullRequest', 'workspace-1');
  });
});

describe('clipboard preload bridge', () => {
  it('exposes a narrow native text-write method on buddy', async () => {
    expect(bridgeName).toBe('buddy');
    const text = 'Hello\\n**Markdown** $a^2$ — Agila';
    await buddy.writeClipboard(text);
    expect(invoke).toHaveBeenLastCalledWith('buddy:writeClipboard', text);
  });

  it('propagates native write errors so the UI can report failure', async () => {
    invoke.mockRejectedValueOnce(new Error('Clipboard unavailable'));
    await expect(buddy.writeClipboard('hello')).rejects.toThrow('Clipboard unavailable');
  });
});

describe('Eagle Eye preload bridges', () => {
  it('starts capture and forwards only the PNG bytes to the chat listener', async () => {
    await buddy.captureRegion();
    expect(invoke).toHaveBeenLastCalledWith('buddy:captureRegion');
    const callback = vi.fn();
    const unsubscribe = buddy.onCaptureImage(callback);
    const [channel, listener] = on.mock.lastCall!;
    const png = new Uint8Array([0x89]);
    listener({ sender: 'private IPC event' }, png);
    expect(channel).toBe('buddy:captureImage');
    expect(callback).toHaveBeenCalledExactlyOnceWith(png);
    unsubscribe();
    expect(removeListener).toHaveBeenLastCalledWith(channel, listener);
  });

  it('exposes only the capture methods to the selection overlay', async () => {
    await import('../electron/capture-preload');
    const [name, exposed] = exposeInMainWorld.mock.lastCall!;
    const overlay = exposed as CaptureOverlayBridge;
    expect(name).toBe('buddy');
    expect(Object.keys(overlay).sort()).toEqual(['finish', 'frame', 'ready']);
    await overlay.frame();
    expect(invoke).toHaveBeenLastCalledWith('buddy:captureFrame');
    overlay.ready();
    expect(send).toHaveBeenLastCalledWith('buddy:captureReady');
    overlay.finish(null);
    expect(send).toHaveBeenLastCalledWith('buddy:captureFinish', null);
  });
});
