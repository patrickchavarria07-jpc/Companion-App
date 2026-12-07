import { describe, expect, it } from 'vitest';
import { revealStep } from '../src/hooks/useSmoothText';

describe('revealStep', () => {
  it('shows nothing when the text is already fully visible', () => {
    expect(revealStep(40, 40)).toBe(0);
    expect(revealStep(80, 40)).toBe(0);
  });

  it('never overruns the received text', () => {
    for (let target = 1; target < 200; target += 7) {
      expect(revealStep(0, target)).toBeLessThanOrEqual(target);
    }
  });

  it('eases: the step shrinks as the backlog shrinks, and always finishes', () => {
    let shown = 0;
    const target = 900;
    let frames = 0;
    while (shown < target && frames < 400) {
      shown += revealStep(shown, target);
      frames++;
    }
    expect(shown).toBe(target);
    // A whole paragraph arriving at once still reveals within ~a second of frames.
    expect(frames).toBeLessThan(180);
  });

  it('keeps small arrivals moving rather than stalling', () => {
    expect(revealStep(0, 1)).toBe(1);
    expect(revealStep(0, 6)).toBe(6);
    expect(revealStep(10, 12)).toBe(2);
  });

  it('caps bursts so very large jumps do not flash the whole reply', () => {
    expect(revealStep(0, 1000)).toBeLessThanOrEqual(90);
  });
});
