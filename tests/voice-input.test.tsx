// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { audioLimits, type AudioPayload, type Buddy } from '../shared/protocol';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const shortcutListeners: (() => void)[] = [];
const voiceBridge = {
  onVoiceShortcut: (callback: () => void) => {
    shortcutListeners.push(callback);
    return () => {
      const index = shortcutListeners.indexOf(callback);
      if (index >= 0) shortcutListeners.splice(index, 1);
    };
  },
} as unknown as Buddy;
window.buddy = voiceBridge;
const { useVoiceInput } = await import('../src/hooks/useVoiceInput');

type Options = Parameters<typeof useVoiceInput>[0];
let container: HTMLDivElement;
let root: Root;
let options: Options;
let trackStop: ReturnType<typeof vi.fn>;

class FakeMediaRecorder {
  static last: FakeMediaRecorder | undefined;
  static isTypeSupported = vi.fn((mime: string) => mime.startsWith('audio/webm'));
  state: RecordingState = 'inactive';
  ondataavailable: ((event: BlobEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onstop: (() => void) | null = null;
  startTimeslice = 0;
  stopCalls = 0;

  constructor(stream: MediaStream, options?: MediaRecorderOptions) {
    void stream;
    void options;
    FakeMediaRecorder.last = this;
  }

  start(timeslice = 0) {
    this.startTimeslice = timeslice;
    this.state = 'recording';
  }

  stop() {
    this.stopCalls++;
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1])]) } as BlobEvent);
    this.onstop?.();
  }
}

function Harness({ onAudio, onError, onStatus, onShortcut, enabled = true, shortcutReady = true, busy = false }: Options) {
  const voice = useVoiceInput({ enabled, shortcutReady, busy, onAudio, onError, onStatus, onShortcut });
  return (
    <div>
      <button type="button" onClick={() => void voice.start()}>Start recording</button>
      <button type="button" onClick={voice.release}>Release</button>
      <button type="button" onClick={voice.cancel}>Cancel</button>
      <span data-testid="recording">{String(voice.recording)}</span>
      <span data-testid="starting">{String(voice.starting)}</span>
      <span data-testid="processing">{String(voice.processing)}</span>
    </div>
  );
}

beforeEach(() => {
  shortcutListeners.length = 0;
  FakeMediaRecorder.last = undefined;
  trackStop = vi.fn();
  options = {
    enabled: true,
    shortcutReady: true,
    busy: false,
    onAudio: vi.fn<(audio: AudioPayload) => void>(),
    onError: vi.fn(),
    onStatus: vi.fn(),
    onShortcut: vi.fn(),
  };
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: trackStop }] })) },
  });
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  vi.stubGlobal('FileReader', class {
    result: string | ArrayBuffer | null = null;
    error: DOMException | null = null;
    onload: ((event: ProgressEvent<FileReader>) => void) | null = null;
    onerror: ((event: ProgressEvent<FileReader>) => void) | null = null;
    readAsDataURL(blob: Blob) {
      void blob.arrayBuffer().then(buffer => {
        this.result = 'data:audio/webm;base64,' + Buffer.from(buffer).toString('base64');
        this.onload?.({} as ProgressEvent<FileReader>);
      });
    }
  });
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function render(overrides: Partial<Options> = {}) {
  options = { ...options, ...overrides };
  await act(async () => root.render(<Harness {...options} />));
}

async function start() {
  await act(async () => { container.querySelector<HTMLButtonElement>('button')!.click(); });
}

describe('push-to-talk recording', () => {
  it('waits for settings and the open conversation to load before subscribing to shortcuts', async () => {
    await render({ shortcutReady: false });
    expect(shortcutListeners).toHaveLength(0);

    await render({ shortcutReady: true });
    expect(shortcutListeners).toHaveLength(1);
  });

  it('cancels instead of sending a near-empty clip if released before microphone startup finishes', async () => {
    let resolveStream!: (stream: MediaStream) => void;
    const pendingStream = new Promise<MediaStream>(resolve => { resolveStream = resolve; });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn(() => pendingStream) },
    });

    await render();
    await start();
    expect(container.querySelector('[data-testid="starting"]')?.textContent).toBe('true');
    await act(async () => { container.querySelectorAll('button')[1].click(); });
    expect(options.onStatus).toHaveBeenLastCalledWith('Wait until “Listening…” appears before speaking; this recording was cancelled.');
    expect(options.onAudio).not.toHaveBeenCalled();

    await act(async () => {
      resolveStream({ getTracks: () => [{ stop: trackStop }] } as unknown as MediaStream);
      await pendingStream;
    });
    expect(trackStop).toHaveBeenCalledOnce();
    expect(FakeMediaRecorder.last).toBeUndefined();
  });

  it('records WebM audio, waits 250ms after release, then sends base64 to chat', async () => {
    await render();
    await start();
    expect(FakeMediaRecorder.last?.state).toBe('recording');
    expect(FakeMediaRecorder.last?.startTimeslice).toBe(250);
    expect(container.querySelector('[data-testid="recording"]')?.textContent).toBe('true');

    await act(async () => {
      container.querySelectorAll('button')[1].click();
      await vi.advanceTimersByTimeAsync(249);
    });
    expect(FakeMediaRecorder.last?.stopCalls).toBe(0);
    expect(options.onAudio).not.toHaveBeenCalled();

    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    await act(async () => { await Promise.resolve(); });
    expect(FakeMediaRecorder.last?.stopCalls).toBe(1);
    expect(trackStop).toHaveBeenCalledOnce();
    expect(options.onAudio).toHaveBeenCalledOnce();
    expect(options.onAudio).toHaveBeenCalledWith({
      mime: 'audio/webm', data: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1]).toString('base64'),
    });
  });

  it('stops automatically at the two-minute recording limit', async () => {
    await render();
    await start();
    const recorder = FakeMediaRecorder.last!;

    await act(async () => { await vi.advanceTimersByTimeAsync(audioLimits.durationMs); });
    expect(recorder.stopCalls).toBe(1);
    expect(trackStop).toHaveBeenCalledOnce();
    expect(options.onAudio).toHaveBeenCalledOnce();
  });

  it('cancels if WebM chunks exceed the 15 MiB recording limit', async () => {
    await render();
    await start();
    const recorder = FakeMediaRecorder.last!;

    await act(async () => {
      recorder.ondataavailable?.({ data: { size: audioLimits.bytes + 1 } as Blob } as BlobEvent);
    });
    expect(recorder.state).toBe('inactive');
    expect(trackStop).toHaveBeenCalledOnce();
    expect(options.onError).toHaveBeenLastCalledWith('That voice message is too large. Try recording a shorter message.');
    expect(options.onAudio).not.toHaveBeenCalled();
  });

  it('routes the global shortcut to the toggle and Escape cancels without sending', async () => {
    await render();
    expect(shortcutListeners).toHaveLength(1);
    await act(async () => shortcutListeners[0]());
    expect(options.onShortcut).toHaveBeenCalledOnce();
    expect(FakeMediaRecorder.last?.state).toBe('recording');

    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    await act(async () => { window.dispatchEvent(escape); });
    expect(escape.defaultPrevented).toBe(true);
    expect(FakeMediaRecorder.last?.stopCalls).toBe(1);
    expect(trackStop).toHaveBeenCalledOnce();
    expect(options.onAudio).not.toHaveBeenCalled();
  });

  it('reports unsupported providers and does not request microphone access while busy', async () => {
    await render({ enabled: false });
    await start();
    expect(options.onError).toHaveBeenCalledWith('Voice input requires Gemini.');
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();

    await render({ enabled: true, busy: true });
    await start();
    expect(options.onError).toHaveBeenLastCalledWith('Wait for the current operation to finish before recording a voice message.');
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  });
});
