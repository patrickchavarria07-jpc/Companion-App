import { describe, expect, it, vi } from 'vitest';
import { decodeRecordedAudio, resampleToMono } from '../src/audio';

describe('microphone audio conversion', () => {
  it('downmixes channels without changing an already compatible sample rate', () => {
    const result = resampleToMono([
      new Float32Array([1, -1, 0.5]),
      new Float32Array([0, 1, 0.5]),
    ], 16_000);
    expect(Array.from(result)).toEqual([0.5, 0, 0.5]);
  });

  it('resamples mono audio linearly to Whisper’s 16 kHz input', () => {
    const result = resampleToMono([new Float32Array([0, 1])], 2, 4);
    expect(Array.from(result)).toEqual([0, 0.5, 1, 1]);
  });

  it('rejects empty audio and invalid rates', () => {
    expect(() => resampleToMono([], 16_000)).toThrow('did not contain any audio');
    expect(() => resampleToMono([new Float32Array([1])], 0)).toThrow('invalid audio sample rate');
  });

  it('asks the decoder for 16 kHz audio before downmixing', async () => {
    const decoded = {
      numberOfChannels: 2,
      sampleRate: 16_000,
      getChannelData: (index: number) => index === 0
        ? new Float32Array([1, -1])
        : new Float32Array([0, 1]),
    };
    const context = {
      decodeAudioData: vi.fn(async () => decoded),
      close: vi.fn(async () => undefined),
    };
    const AudioContext = vi.fn(function () { return context; });
    vi.stubGlobal('window', { AudioContext });
    try {
      const result = await decodeRecordedAudio(new Blob(['recorded audio']));
      expect(AudioContext).toHaveBeenCalledWith({ sampleRate: 16_000 });
      expect(Array.from(result)).toEqual([0.5, 0]);
      expect(context.close).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
