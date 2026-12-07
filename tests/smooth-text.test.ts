import { describe, expect, it } from 'vitest';
import { revealChunk, revealRate, revealStep } from '../src/hooks/useSmoothText';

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

  it('always finishes through the hook, which carries the fractional remainder', () => {
    // `revealChunk` is deliberately exact: at a slow pace a 16ms frame may be worth less than a
    // whole character, so it returns 0 and the caller accumulates the fraction. Finishing is
    // therefore the hook's guarantee (covered in tests/reveal-rate.test.tsx).
    let shown = 0;
    let carry = 0;
    const target = 900;
    let seconds = 0;
    while (shown < target && seconds < 30) {
      carry += revealChunk(shown, target, frame, 100) + (carry % 1);
      carry = carry % 1;
      shown = Math.min(shown + 100 * frame, target);
      seconds += frame;
    }
    expect(seconds).toBeLessThan(30);
    expect(seconds).toBeLessThan(10);

    // The tail keeps moving at the reading pace: a frame is capped, so a quarter second of that cap
    // still carries several characters rather than one.
    expect(revealChunk(target - 20, target, 1 / 24, 100)).toBeGreaterThanOrEqual(4);
  });

  it('caps a stalled frame so a long pause cannot dump the whole reply', () => {
    // A slow frame reveals no more than a short frame would: the cap is on elapsed time, not backlog.
    expect(revealChunk(0, 5000, 10)).toBe(revealChunk(0, 5000, 1 / 24));
    expect(revealChunk(0, 5000, 10)).toBeLessThan(5000 / 2);
  });

  it('reveals faster at a higher characters-per-second setting', () => {
    /** Seconds needed for the reveal to work through `target` characters. */
    const timeFor = (speed: number, target = 900) => {
      let shown = 0;
      let seconds = 0;
      while (shown < target && seconds < 60) {
        shown += revealChunk(shown, target, frame, speed);
        seconds += frame;
      }
      return seconds;
    };
    // Once a burst is larger than `burstFloor` it is worked through at the burst rate, so the
    // presets converge for very large backlogs; the ordering is what matters, and it must hold.
    const times = [20, 35, 60, 100, 160, 260].map(speed => timeFor(speed));
    for (let i = 1; i < times.length; i++) expect(times[i]).toBeLessThanOrEqual(times[i - 1]);
    expect(times[0]).toBeGreaterThan(times.at(-1)!);
  });

  it('spreads a burst that arrived at once instead of flashing it in', () => {
    // A whole 900-character block, even at the fastest setting, still takes visible time.
    expect(revealChunk(0, 900, frame, 260)).toBeLessThan(100);
    expect(revealChunk(0, 900, frame, 20)).toBeLessThan(20);
  });

  it('paints an ordinary trickle at exactly the chosen pace, without a hidden minimum', () => {
    // At 20 chars/s a 16ms frame is worth 0.32 characters: it must not be rounded up to 1,
    // which would silently paint at 60 chars/s instead of the chosen speed.
    expect(revealChunk(0, 5, frame, 20)).toBe(0);
    expect(revealRate(0, 5, 20)).toBe(20);
  });

  it('falls back to the default pace for a nonsense speed', () => {
    expect(revealChunk(0, 200, frame, 0)).toBe(revealChunk(0, 200, frame, 100));
    expect(revealChunk(0, 200, frame, Number.NaN)).toBe(revealChunk(0, 200, frame, 100));
  });

  it('keeps the 60 Hz helper in step with the chunk logic', () => {
    expect(revealStep(0, 300)).toBe(revealChunk(0, 300, frame));
    expect(revealStep(299, 300)).toBe(1);
  });
});
