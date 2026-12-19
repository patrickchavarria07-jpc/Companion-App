import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { whisperLimits } from '../shared/protocol';
import { normalizeWhisperSamples, transcribeWithWhisper, type WhisperLoader } from '../electron/whisper';

const cacheDirs: string[] = [];
async function cacheDir() {
  const directory = await mkdtemp(join(tmpdir(), 'agila-whisper-'));
  cacheDirs.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(cacheDirs.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

describe('Whisper audio input', () => {
  it('accepts and owns Float32Array, ArrayBuffer, and typed-array IPC payloads', () => {
    const original = new Float32Array([0.25, -0.5]);
    const fromArray = normalizeWhisperSamples(original);
    expect(Array.from(fromArray)).toEqual([0.25, -0.5]);
    expect(fromArray).not.toBe(original);
    expect(Array.from(normalizeWhisperSamples(original.buffer))).toEqual([0.25, -0.5]);
    expect(Array.from(normalizeWhisperSamples(new Uint8Array(original.buffer)))).toEqual([0.25, -0.5]);
  });

  it('rejects empty, non-finite, and overlong recordings', () => {
    expect(() => normalizeWhisperSamples(new Float32Array())).toThrow('No audio');
    expect(() => normalizeWhisperSamples(new Float32Array([Number.NaN]))).toThrow('Invalid audio data');
    expect(() => normalizeWhisperSamples(new Float32Array(whisperLimits.sampleRate * whisperLimits.maxSeconds + 1)))
      .toThrow('limited to 60 seconds');
    expect(() => normalizeWhisperSamples('not audio')).toThrow('Invalid audio data');
  });
});

describe('local Whisper transcription', () => {
  it('loads the cached pipeline and returns trimmed transcript text', async () => {
    const directory = await cacheDir();
    const transcribe = vi.fn(async () => ({ text: '  Hello from Whisper.  ' }));
    const load = vi.fn(async () => transcribe);
    const samples = new Float32Array([0.1, 0.2]);
    await expect(transcribeWithWhisper(samples, directory, undefined, load)).resolves.toBe('Hello from Whisper.');
    expect(load).toHaveBeenCalledWith(directory);
    expect(transcribe).toHaveBeenCalledWith(samples, {
      chunk_length_s: 30,
      stride_length_s: 5,
      task: 'transcribe',
    });
  });

  it('accepts a string result and rejects an empty transcript', async () => {
    const directory = await cacheDir();
    const stringLoader: WhisperLoader = async () => async () => ' A string result ';
    await expect(transcribeWithWhisper(new Float32Array([0]), directory, undefined, stringLoader))
      .resolves.toBe('A string result');
    const emptyLoader: WhisperLoader = async () => async () => ({ text: '   ' });
    await expect(transcribeWithWhisper(new Float32Array([0]), directory, undefined, emptyLoader))
      .rejects.toThrow('did not hear anything');
  });

  it('explains runtime loading failures and preserves the underlying error', async () => {
    const directory = await cacheDir();
    const load: WhisperLoader = async () => { throw new Error("Cannot find module '@huggingface/transformers'"); };
    await expect(transcribeWithWhisper(new Float32Array([0]), directory, undefined, load))
      .rejects.toThrow(/local Whisper runtime.*Cannot find module/);
  });

  it('identifies model download network failures and includes the cause', async () => {
    const directory = await cacheDir();
    const cause = Object.assign(new Error('Client network socket disconnected'), { code: 'ECONNRESET' });
    const load: WhisperLoader = async () => { throw new Error('fetch failed', { cause }); };
    await expect(transcribeWithWhisper(new Float32Array([0]), directory, undefined, load))
      .rejects.toThrow(/Check your internet connection.*ECONNRESET/);
  });

  it('cancels an in-flight transcription', async () => {
    const directory = await cacheDir();
    const controller = new AbortController();
    const load: WhisperLoader = async () => async () => new Promise<string>(() => {});
    const pending = transcribeWithWhisper(new Float32Array([0]), directory, controller.signal, load);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
