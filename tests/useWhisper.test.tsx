// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requestMicrophone: vi.fn(),
  transcribe: vi.fn(),
  cancel: vi.fn(),
  decodeRecordedAudio: vi.fn(),
  recordingMimeType: vi.fn(),
}));

vi.mock('../src/api', () => ({
  api: {
    requestMicrophone: mocks.requestMicrophone,
    transcribe: mocks.transcribe,
    cancel: mocks.cancel,
  },
  errorText: (error: unknown) => error instanceof Error ? error.message : 'Something went wrong.',
}));
vi.mock('../src/audio', () => ({
  decodeRecordedAudio: mocks.decodeRecordedAudio,
  recordingMimeType: mocks.recordingMimeType,
}));

import { useWhisper } from '../src/hooks/useWhisper';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

class MockRecorder {
  static instances: MockRecorder[] = [];
  static isTypeSupported = vi.fn(() => true);
  state: RecordingState = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  startArgs: unknown[][] = [];

  constructor() {
    MockRecorder.instances.push(this);
  }
  start(...args: unknown[]) {
    this.startArgs.push(args);
    this.state = 'recording';
    this.ondataavailable?.({ data: new Blob(['microphone audio'], { type: 'audio/webm' }) });
  }
  stop() {
    this.state = 'inactive';
    this.onstop?.();
  }
}

const callbacks = { onTranscript: vi.fn(), onError: vi.fn(), onStatus: vi.fn() };
let voice!: ReturnType<typeof useWhisper>;
let container: HTMLDivElement;
let root: Root;
let track: { stop: ReturnType<typeof vi.fn> };
let getUserMedia: ReturnType<typeof vi.fn>;
const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

function Harness() {
  voice = useWhisper(callbacks);
  return null;
}

beforeEach(() => {
  vi.clearAllMocks();
  MockRecorder.instances = [];
  mocks.requestMicrophone.mockResolvedValue(true);
  mocks.transcribe.mockResolvedValue('  Hello from Whisper.  ');
  mocks.decodeRecordedAudio.mockResolvedValue(new Float32Array([0.1, 0.2]));
  mocks.recordingMimeType.mockReturnValue('audio/webm');
  track = { stop: vi.fn() };
  getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }) as unknown as MediaStream);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  vi.stubGlobal('MediaRecorder', MockRecorder);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  if (originalMediaDevices) Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
  else Reflect.deleteProperty(navigator, 'mediaDevices');
});

async function renderHook() {
  await act(async () => { root.render(<Harness />); });
}
async function startRecording() {
  await act(async () => { await voice.start(); });
}

describe('useWhisper', () => {
  it('records, stops the microphone, and returns a trimmed local transcript', async () => {
    await renderHook();
    await startRecording();
    expect(voice.recording).toBe(true);
    expect(mocks.requestMicrophone).toHaveBeenCalledOnce();
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(MockRecorder.instances).toHaveLength(1);
    expect(MockRecorder.instances[0].startArgs).toEqual([[]]);

    await act(async () => { voice.stop(); });
    await vi.waitFor(() => expect(mocks.transcribe).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(voice.transcribing).toBe(false));
    expect(callbacks.onTranscript).toHaveBeenCalledWith('Hello from Whisper.');
    expect(track.stop).toHaveBeenCalled();
  });

  it('cancels recording without sending audio to transcription', async () => {
    await renderHook();
    await startRecording();
    await act(async () => { voice.cancel(); });
    expect(voice.recording).toBe(false);
    expect(mocks.cancel).toHaveBeenCalledOnce();
    expect(mocks.transcribe).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalled();
  });

  it('reports denied microphone permission without requesting a stream', async () => {
    mocks.requestMicrophone.mockResolvedValueOnce(false);
    await renderHook();
    await startRecording();
    expect(voice.recording).toBe(false);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(callbacks.onError).toHaveBeenCalledWith(expect.stringContaining('Microphone access'));
  });
});
