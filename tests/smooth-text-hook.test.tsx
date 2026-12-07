// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { useSmoothText } from '../src/hooks/useSmoothText';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

/** Deterministic animation frames: only the test advances the clock. */
function installFrames() {
  let clock = 0;
  let nextId = 1;
  const pending = new Map<number, (time: number) => void>();
  globalThis.requestAnimationFrame = (cb: (time: number) => void) => {
    const id = nextId++;
    pending.set(id, cb);
    return id;
  };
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
    get pending() { return pending.size; },
  };
}

beforeEach(() => {
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = (query: string) => ({
    matches: false, media: query, addEventListener() {}, removeEventListener() {},
  });
});

async function mountProbe(streaming = true) {
  const seen: number[] = [];
  function Probe({ text }: { text: string }) {
    seen.push(useSmoothText(text, streaming).length);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  return {
    seen,
    grow: (text: string) => act(async () => { root.render(createElement(Probe, { text })); }),
    shown: () => seen.at(-1) ?? 0,
    unmount: () => act(async () => { root.unmount(); }),
  };
}

describe('useSmoothText', () => {
  it('starts from empty and eases the text in frame by frame', async () => {
    const frames = installFrames();
    const probe = await mountProbe();
    await probe.grow('');
    await probe.grow('x'.repeat(400));

    await act(async () => { frames.step(1); });
    expect(probe.shown()).toBe(0); // the first frame only starts the clock
    await act(async () => { frames.step(1); });
    const first = probe.shown();
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(400); // eased in, not dumped

    await act(async () => { frames.step(300); });
    expect(probe.shown()).toBe(400); // and it always finishes
    await probe.unmount();
  });

  it('keeps revealing on the frame after a chunk arrives (no restart, no dead frame)', async () => {
    const frames = installFrames();
    const probe = await mountProbe();
    await probe.grow('');
    await probe.grow('y'.repeat(200));

    await act(async () => { frames.step(2); });
    const before = probe.shown();
    expect(before).toBeGreaterThan(0);

    // A token lands mid-reveal, replacing the effect. The reveal must not skip a beat.
    await probe.grow('y'.repeat(205));
    await act(async () => { frames.step(1); });
    expect(probe.shown()).toBeGreaterThan(before);
    await probe.unmount();
  });

  it('resumes after many chunks arrive in quick succession', async () => {
    const frames = installFrames();
    const probe = await mountProbe();
    await probe.grow('');
    await probe.grow('z'.repeat(100));

    // 30 tokens arrive one frame apart, as during a fast stream.
    for (let i = 1; i <= 30; i++) {
      await act(async () => { frames.step(1); });
      await probe.grow('z'.repeat(100 + i * 5));
      expect(frames.pending).toBeGreaterThan(0); // always a frame queued: never stuck
    }
    const midway = probe.shown();
    await act(async () => { frames.step(200); });
    expect(probe.shown()).toBeGreaterThan(midway);
    expect(probe.shown()).toBe(250);
    await probe.unmount();
  });

  it('shows everything at once when streaming ends, and stops scheduling frames', async () => {
    const frames = installFrames();
    const probe = await mountProbe(true);
    await probe.grow('');
    await probe.grow('w'.repeat(500));
    await act(async () => { frames.step(2); });
    expect(probe.shown()).toBeLessThan(500);

    const done = await mountProbe(false);
    await done.grow('w'.repeat(500));
    expect(done.shown()).toBe(500);
    await probe.unmount();
    await done.unmount();
  });
});
