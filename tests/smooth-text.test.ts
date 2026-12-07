import { describe, expect, it } from 'vitest';
import { revealChunk, revealStep } from '../src/hooks/useSmoothText';

const frame = 1 / 60;

describe('revealChunk', () => {
  it('shows nothing when the text is already fully visible', () => {
    expect(revealChunk(40, 40, frame)).toBe(0);
    expect(revealChunk(80, 40, frame)).toBe(0);
  });

  it('never overruns the text that has arrived', () => {
    for (let target = 1; target < 200; target += 7) {
      expect(revealChunk(0, target, frame)).toBeLessThanOrEqual(target);
    }
  });

  it('reveals a little every frame, so the motion never stutters', () => {
    // Even a one-character trickle moves on the next frame.
    expect(revealChunk(10, 11, frame)).toBe(1);
    // And a paragraph arriving at once is spread across many frames, not one.
    expect(revealChunk(0, 600, frame)).toBeLessThan(600 / 4);
  });

  it('is time-based: the same elapsed time reveals the same amount at any frame rate', () => {
    const at60 = revealChunk(0, 1200, frame);
    // Two frames at 120 Hz cover the same time as one at 60 Hz and reveal a comparable amount.
    const half = revealChunk(0, 1200, frame / 2);
    expect(Math.abs(at60 - half * 2)).toBeLessThanOrEqual(4);
  });

  it('always finishes, at a pace that does not drag', () => {
    let shown = 0;
    const target = 900;
    let seconds = 0;
    while (shown < target && seconds < 5) {
      shown += revealChunk(shown, target, frame);
      seconds += frame;
    }
    expect(shown).toBe(target);
    // A whole 900-character burst lands within a few seconds, and never stalls short of the end.
    expect(seconds).toBeLessThan(3.5);

    // The tail keeps moving at the floor rate: no crawl of single characters for seconds on end.
    expect(revealChunk(target - 20, target, frame)).toBeGreaterThanOrEqual(2);
  });

  it('caps a stalled frame so a long pause cannot dump the whole reply', () => {
    // A slow frame reveals no more than a short frame would: the cap is on elapsed time, not backlog.
    expect(revealChunk(0, 5000, 10)).toBe(revealChunk(0, 5000, 1 / 24));
    expect(revealChunk(0, 5000, 10)).toBeLessThan(5000 / 2);
  });

  it('keeps the 60 Hz helper in step with the chunk logic', () => {
    expect(revealStep(0, 300)).toBe(revealChunk(0, 300, frame));
    expect(revealStep(299, 300)).toBe(1);
  });
});
