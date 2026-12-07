// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useReveal } from '../src/hooks/useSmoothText';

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

type Snap = { shown: number; streaming: boolean; ending: boolean };

async function mount() {
  const log: Snap[] = [];
  function Probe({ answer, busy }: { answer: string; busy: boolean }) {
    const { text, streaming, ending } = useReveal(answer, busy);
    log.push({ shown: text.length, streaming, ending });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  return {
    log,
    render: (answer: string, busy: boolean) => act(async () => { root.render(createElement(Probe, { answer, busy })); }),
    last: () => log.at(-1)!,
    unmount: () => act(async () => { root.unmount(); }),
  };
}

describe('useReveal at the end of a turn', () => {
  it('keeps revealing a fast reply after the turn ends instead of jumping to complete', async () => {
    const frames = installFrames();
    const probe = await mount();

    await probe.render('', true);
    // A fast model: the whole 600-character reply arrives at once.
    await probe.render('r'.repeat(600), true);
    await act(async () => { frames.step(3); });
    expect(probe.last().shown).toBeLessThan(600);
    expect(probe.last().streaming).toBe(true);

    // The turn ends: useChat clears `answer` and sets busy false in the same batch.
    await probe.render('', false);
    const atEnd = probe.last();
    console.log('at turn end:', atEnd);
    expect(atEnd.shown).toBeGreaterThan(0);   // the reply does not vanish
    expect(atEnd.ending).toBe(true);          // and the committed copy stays hidden for now

    // It keeps revealing rather than snapping to the full text.
    await act(async () => { frames.step(3); });
    const during = probe.last().shown;
    expect(during).toBeGreaterThan(atEnd.shown);
    expect(during).toBeLessThan(600);         // still animating, not jumped

    // Eventually it catches up and hands over.
    await act(async () => { frames.step(400); });
    await probe.render('', false);
    const done = probe.last();
    console.log('after catch-up:', done);
    expect(done.ending).toBe(false);
    expect(done.shown).toBe(0);               // the committed message owns the text now
    await probe.unmount();
  });

  it('hurries to the end rather than holding the transcript for a long time', async () => {
    vi.useFakeTimers();
    try {
      const frames = installFrames();
      const node = document.createElement('div');
      document.body.replaceChildren(node);
      let latest: Snap = { shown: 0, streaming: false, ending: false };
      function Probe({ answer, busy }: { answer: string; busy: boolean }) {
        const { text, streaming, ending } = useReveal(answer, busy, { speed: 20 }); // slowest setting
        latest = { shown: text.length, streaming, ending };
        return null;
      }
      const root = createRoot(node);
      const render = (answer: string, busy: boolean) => act(async () => { root.render(createElement(Probe, { answer, busy })); });

      await render('', true);
      await render('h'.repeat(900), true);
      await act(async () => { frames.step(3); });
      await render('', false); // turn ends
      expect(latest.ending).toBe(true);

      // After the grace period the reveal speeds up instead of crawling for ~45s. The pace ramps
      // over the next couple of seconds, so let both the clock and the frames advance together.
      await act(async () => { vi.advanceTimersByTime(4100); });
      const before = latest.shown;
      // ~4 seconds of frames and ramp intervals. At 20 chars/s that would be ~80 characters; the
      // ramped pace does several times that.
      await act(async () => {
        for (let tick = 0; tick < 60; tick++) {
          vi.advanceTimersByTime(100);
          frames.step(6);
        }
      });
      expect(latest.shown - before).toBeGreaterThan(80);
      await act(async () => { root.unmount(); });
    } finally {
      vi.useRealTimers();
    }
  });

  it('speeds a slow reveal up gradually at the end of a turn, never in one jump', async () => {
    vi.useFakeTimers();
    try {
      const frames = installFrames();
      const node = document.createElement('div');
      let shown = 0;
      function Probe({ answer, busy }: { answer: string; busy: boolean }) {
        shown = useReveal(answer, busy, { speed: 20 }).text.length;
        return null;
      }
      const root = createRoot(node);
      const render = (answer: string, busy: boolean) => act(async () => { root.render(createElement(Probe, { answer, busy })); });

      await render('', true);
      await render('w'.repeat(900), true); // the whole reply at once
      await act(async () => { frames.step(30); });
      await render('w'.repeat(900), false); // turn ends

      const perSecond: number[] = [];
      let previous = shown;
      for (let second = 0; second < 12; second++) {
        await act(async () => { frames.step(62); vi.advanceTimersByTime(1000); });
        perSecond.push(shown - previous);
        previous = shown;
      }
      const beforeHurry = perSecond.slice(0, 4);
      const afterHurry = perSecond.slice(5, 9);

      // The chosen pace holds for the first few seconds after the turn ends.
      for (const chars of beforeHurry) expect(chars).toBeLessThanOrEqual(22);
      // Then it climbs, but each second is a step up rather than a jump to the ceiling.
      expect(Math.max(...afterHurry)).toBeGreaterThan(60);
      // Only the frames before the reply is finished count: once it is complete the counter resets.
      const climbed: number[] = [];
      for (const chars of perSecond) {
        if (chars <= 0) break;
        climbed.push(chars);
      }
      for (let i = 1; i < climbed.length; i++) {
        expect(climbed[i] - climbed[i - 1], `second ${i} jumped from ${climbed[i - 1]} to ${climbed[i]}`)
          .toBeLessThanOrEqual(120);
      }
      await act(async () => { root.unmount(); });
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the whole reply immediately when there is nothing to animate', async () => {
    const frames = installFrames();
    const probe = await mount();
    await probe.render('', true);
    await probe.render('short', true);
    await act(async () => { frames.step(400); });
    await probe.render('', false);
    await act(async () => { frames.step(2); });
    expect(probe.last().ending).toBe(false);
    await probe.unmount();
  });
});
