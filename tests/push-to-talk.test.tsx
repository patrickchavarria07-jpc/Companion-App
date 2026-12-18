// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { appendVoiceTranscript, usePushToTalk } from '../src/hooks/usePushToTalk';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

type ResultEvent = { results: { length: number; [index: number]: { 0: { transcript: string } } } };

class MockRecognition {
  static instances: MockRecognition[] = [];
  continuous = false;
  interimResults = false;
  lang = '';
  onresult: ((event: ResultEvent) => void) | null = null;
  onerror: ((event: { error?: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();

  constructor() {
    MockRecognition.instances.push(this);
  }

  result(...transcripts: string[]) {
    this.onresult?.({
      results: Object.assign(transcripts.map(transcript => ({ 0: { transcript } })), { length: transcripts.length }),
    });
  }

  end() { this.onend?.(); }
}

let container: HTMLDivElement;
let root: Root;
let voice: ReturnType<typeof usePushToTalk>;
let onTranscript: Mock<(text: string) => void>;
let requestMicrophone: Mock<() => Promise<boolean>>;

function Harness() {
  voice = usePushToTalk({ onTranscript, requestMicrophone });
  return null;
}

beforeEach(() => {
  MockRecognition.instances = [];
  Object.defineProperty(window, 'SpeechRecognition', { configurable: true, writable: true, value: MockRecognition });
  Object.defineProperty(window, 'webkitSpeechRecognition', { configurable: true, writable: true, value: undefined });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
  onTranscript = vi.fn();
  requestMicrophone = vi.fn(async () => true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

async function render() {
  await act(async () => { root.render(<Harness />); });
}

async function start() {
  await act(async () => { await voice.start(); });
}

describe('push to talk', () => {
  it('starts continuous recognition and publishes live transcripts', async () => {
    await render();
    await start();
    const recognition = MockRecognition.instances[0];
    expect(recognition.start).toHaveBeenCalledOnce();
    expect(recognition.continuous).toBe(true);
    expect(recognition.interimResults).toBe(true);
    expect(voice.active).toBe(true);
    expect(voice.status).toBe('Listening…');

    await act(async () => { recognition.result('Hello ', 'world'); });
    expect(onTranscript).toHaveBeenLastCalledWith('Hello world');

    await act(async () => {
      voice.stop();
      recognition.end();
    });
    expect(recognition.stop).toHaveBeenCalledOnce();
    expect(voice.active).toBe(false);
    expect(voice.status).toContain('Voice added');
  });

  it('reports denied microphone permission without starting recognition', async () => {
    requestMicrophone.mockResolvedValue(false);
    await render();
    await start();
    expect(MockRecognition.instances[0].start).not.toHaveBeenCalled();
    expect(voice.active).toBe(false);
    expect(voice.error).toContain('Microphone access is disabled');
  });

  it('reports recognition errors and aborts the session', async () => {
    await render();
    await start();
    const recognition = MockRecognition.instances[0];
    await act(async () => { recognition.onerror?.({ error: 'not-allowed' }); });
    expect(recognition.abort).toHaveBeenCalledOnce();
    expect(voice.active).toBe(false);
    expect(voice.error).toContain('Microphone access was denied');
  });

  it('appends dictation to an existing draft without losing it', () => {
    expect(appendVoiceTranscript('What is this?', 'A circle')).toBe('What is this? A circle');
    expect(appendVoiceTranscript('What is this?\n', 'A circle')).toBe('What is this?\nA circle');
    expect(appendVoiceTranscript('', ' A circle ')).toBe('A circle');
  });
});
