import { describe, expect, it, vi } from 'vitest';
import type { Buddy, CaptureOverlayBridge } from '../shared/protocol';

const { exposeInMainWorld, invoke, on, removeListener, send } = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(async () => {}),
  on: vi.fn(),
  removeListener: vi.fn(),
  send: vi.fn(),
}));

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld },
  ipcRenderer: { invoke, on, removeListener, send },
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

  it('forwards microphone permission and local Whisper PCM samples', async () => {
    await buddy.requestMicrophone();
    expect(invoke).toHaveBeenLastCalledWith('buddy:requestMicrophone');
    const samples = new Float32Array([0.25, -0.5]);
    await buddy.transcribe(samples);
    expect(invoke).toHaveBeenLastCalledWith('buddy:transcribe', samples);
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
