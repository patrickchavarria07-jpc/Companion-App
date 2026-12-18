import { describe, expect, it } from 'vitest';
import { resampleToMono } from '../src/audio';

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
});
