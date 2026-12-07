// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSmoothText } from '../src/hooks/useSmoothText';
import { RevealSpeedSettings } from '../src/components/RevealSpeedSettings';
import type { RevealSpeed } from '../shared/protocol';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function installFrames() {
  let clock = 0;
  let nextId = 1;
  const pending = new Map<number, (time: number) => void>();
  globalThis.requestAnimationFrame = (cb: (time: number) => void) => { const id = nextId++; pending.set(id, cb); return id; };
  globalThis.cancelAnimationFrame = (id: number) => { pending.delete(id); };
  return {
    step(frames = 1) {
      for (let i = 0; i < frames; i++) {
        clock += 16;
        const due = [...pending.values()];
        pending.clear();
        for (const cb of due) cb(clock);
      }
    },
  };
}

beforeEach(() => {
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} });
});

/**
 * Measures how many characters per second the hook actually paints, with a model streaming 4-character
 * tokens every `tokenFrames` frames (so `4 / (tokenFrames / 60)` characters per second arrive).
 * `burst` instead hands over 4000 characters at once, as a model does when it returns a whole block.
 */
async function measureRate(
  speed: RevealSpeed,
  { tokenFrames = 3, burst = false }: { tokenFrames?: number; burst?: boolean } = {},
) {
  const frames = installFrames();
  const seen: number[] = [];
  function Probe({ text }: { text: string }) {
    seen.push(useSmoothText(text, true, speed).length);
    return null;
  }
  const node = document.createElement('div');
  const root = createRoot(node);
  await act(async () => { root.render(createElement(Probe, { text: '' })); });
  if (burst) await act(async () => { root.render(createElement(Probe, { text: 'x'.repeat(4000) })); });
  await act(async () => { frames.step(1); });
  const start = seen.at(-1)!;

  let target = burst ? 4000 : 0;
  for (let frame = 1; frame <= 120; frame++) {
    if (!burst && frame % tokenFrames === 0) {
      target += 4;
      await act(async () => { root.render(createElement(Probe, { text: 'x'.repeat(target) })); });
    }
    await act(async () => { frames.step(1); });
  }
  const gained = seen.at(-1)! - start;
  await act(async () => { root.unmount(); });
  return { gained, seconds: 120 / 60 };
}

describe('the chosen speed is the rate actually painted', () => {
  it('paints an ordinary token stream at the chosen characters per second', async () => {
    // Text arrives at 80 chars/s, so the slow settings are the ones that can keep up exactly.
    for (const speed of [20, 35, 60] as const) {
      const { gained, seconds } = await measureRate(speed);
      const rate = gained / seconds;
      expect(rate, `${speed} chars/s painted ${rate.toFixed(0)}`).toBeGreaterThanOrEqual(speed * 0.85);
      expect(rate, `${speed} chars/s painted ${rate.toFixed(0)}`).toBeLessThanOrEqual(speed * 1.1);
    }
  });

  it('does not let a slow setting be outrun by a per-frame minimum', async () => {
    // A one-character-per-frame floor (60 chars/s) or a catch-up that scaled with the setting used
    // to pin the slowest option far above its stated pace. It must paint at its own speed.
    const { gained, seconds } = await measureRate(20);
    expect(gained / seconds).toBeLessThan(24);
  });

  it('keeps the presets clearly ordered', async () => {
    const slow = (await measureRate(20)).gained;
    const natural = (await measureRate(60)).gained;
    expect(natural).toBeGreaterThan(slow * 2);
  });

  it('never trails behind a fast-setting stream that arrives faster than it can paint', async () => {
    // 4 chars every frame is 240 chars/s arriving: the reveal may lag, but it must keep moving.
    const { gained } = await measureRate(260, { tokenFrames: 1 });
    expect(gained).toBeGreaterThan(0);
  });

  it('works through a whole-paragraph burst faster, but bounded by the chosen pace', async () => {
    const slow = (await measureRate(20, { burst: true })).gained / 2;
    // Faster than 20 chars/s, so a burst does not take minutes...
    expect(slow).toBeGreaterThan(30);
    // ...but never more than a bounded multiple of the chosen pace.
    expect(slow).toBeLessThanOrEqual(20 * 3);
  });
});

describe('on a machine with OS animation effects turned off', () => {
  // Windows "Animation effects off", macOS "Reduce motion", GNOME etc. all report this. Deferring to
  // it silently disabled the reveal and made the text-speed setting look completely broken.
  beforeEach(() => {
    (globalThis as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({
      matches: q.includes('reduce-motion'), media: q, addEventListener() {}, removeEventListener() {},
    });
  });

  it('still animates at the chosen speed, because the app setting wins', async () => {
    const { gained, seconds } = await measureRate(20);
    const rate = gained / seconds;
    expect(rate, `painted ${rate.toFixed(0)} chars/s`).toBeGreaterThanOrEqual(20 * 0.85);
    expect(rate, `painted ${rate.toFixed(0)} chars/s`).toBeLessThanOrEqual(20 * 1.1);
  });

  it('stays at the chosen pace rather than snapping to complete', async () => {
    const { gained, seconds } = await measureRate(20);
    const rate = gained / seconds;
    // Snapping to complete would paint everything the model sent (480 characters).
    expect(gained).toBeLessThan(200);
    expect(rate).toBeGreaterThan(10);
  });

  it('animates the settings sample rather than showing it frozen', async () => {
    // This is the exact symptom: with the OS preference winning, the sample snapped from empty to
    // full and replayed instantly, so "Play again" looked like nothing happened.
    const frames = installFrames();
    const container = document.createElement('div');
    document.body.replaceChildren(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(createElement(RevealSpeedSettings, {
        value: 20, motion: 'on', onChange: () => {}, onMotionChange: () => {},
      }));
    });
    const shown = () => (container.querySelector('.reveal-sample p')?.textContent ?? '').length;
    const lengths: number[] = [];
    for (let frame = 0; frame < 40; frame++) {
      await act(async () => { frames.step(1); });
      lengths.push(shown());
    }
    // It must climb gradually, not jump straight to the whole sentence.
    expect(new Set(lengths).size).toBeGreaterThan(2);
    expect(lengths[0]).toBeLessThan(lengths.at(-1)!);
    expect(lengths.at(-1)!).toBeLessThan(lengths.length * 3);
    await act(async () => { root.unmount(); });
  });

  it('honours an explicit opt-out', async () => {
    // With motion 'off', everything shows at once even on the slowest speed.
    const frames = installFrames();
    const seen: number[] = [];
    function Probe() { seen.push(useSmoothText('x'.repeat(300), true, 20, 'off').length); return null; }
    const root = createRoot(document.createElement('div'));
    await act(async () => { root.render(createElement(Probe)); });
    await act(async () => { frames.step(4); });
    expect(seen.at(-1), `painted ${seen.join(',')}`).toBe(300);
    await act(async () => { root.unmount(); });
  });
});

describe('the settings sample', () => {
  it('restarts from the beginning when Play again is pressed', async () => {
    vi.useFakeTimers();
    try {
      const frames = installFrames();
      const container = document.createElement('div');
      document.body.replaceChildren(container);
      const root = createRoot(container);
      await act(async () => { root.render(createElement(RevealSpeedSettings, { value: 100, motion: 'on', onChange: () => {}, onMotionChange: () => {} })); });
      const shown = () => (container.querySelector('.reveal-sample p')?.textContent ?? '').length;

      // Let the sample play a bit, then finish it off.
      await act(async () => { frames.step(4); });
      expect(shown()).toBeGreaterThan(0);
      await act(async () => { frames.step(600); });
      const finished = shown();
      expect(finished).toBeGreaterThan(50);

      // Play again must start over from nothing, not sit on the finished sentence.
      const replay = [...container.querySelectorAll('button')].find(button => button.textContent === 'Play again')!;
      await act(async () => { replay.click(); });
      await act(async () => { frames.step(1); });
      expect(shown()).toBeLessThan(finished);
      expect(shown()).toBeLessThanOrEqual(2);
      await act(async () => { root.unmount(); });
    } finally {
      vi.useRealTimers();
    }
  });

  it('restarts the sample when a different speed is chosen', async () => {
    const frames = installFrames();
    const container = document.createElement('div');
    document.body.replaceChildren(container);
    const speeds: number[] = [];
    const root = createRoot(container);
    const render = (value: RevealSpeed) => act(async () => {
      root.render(createElement(RevealSpeedSettings, { value, motion: 'on', onChange: speed => speeds.push(speed), onMotionChange: () => {} }));
    });
    await render(100);
    await act(async () => { frames.step(400); });
    const shown = () => (container.querySelector('.reveal-sample p')?.textContent ?? '').length;
    const before = shown();
    expect(before).toBeGreaterThan(50);

    const slowest = container.querySelector<HTMLInputElement>('input[name="revealSpeed"][value="20"]')!;
    await act(async () => { slowest.click(); });
    await render(20);
    await act(async () => { frames.step(1); });
    expect(speeds).toEqual([20]);
    expect(shown()).toBeLessThan(before);
    await act(async () => { root.unmount(); });
  });
});
