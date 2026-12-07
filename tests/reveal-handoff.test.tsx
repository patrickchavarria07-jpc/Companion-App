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

  it('keeps the chosen pace after the turn ends, with no end-of-turn speed-up', async () => {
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

      // The reveal used to accelerate a few seconds after the turn ended, which is exactly the
      // "chose Novel, went slow then fast" that was reported. It must stay at 20 chars/s to the end.
      const sample = async (seconds: number) => {
        const before = latest.shown;
        await act(async () => {
          for (let tick = 0; tick < seconds * 10; tick++) {
            vi.advanceTimersByTime(100);
            frames.step(6);
          }
        });
        return (latest.shown - before) / seconds;
      };

      // Well past the old four-second grace period, and past any ramp that might follow it.
      for (const window of [3, 10, 20]) {
        const rate = await sample(window);
        expect(rate, `painted ${rate.toFixed(1)} chars/s ${window}s after the turn ended`)
          .toBeLessThanOrEqual(20 * 1.15);
        expect(rate).toBeGreaterThan(20 * 0.7); // and it is still moving, not stalled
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
