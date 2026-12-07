// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { RevealSpeedSettings } from '../src/components/RevealSpeedSettings';
import { defaultRevealSpeed, revealSpeeds } from '../shared/protocol';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} });
});

async function renderSettings(value: number, onChange: (speed: number) => void = () => {}) {
  let next = value;
  const container = document.createElement('div');
  document.body.replaceChildren(container);
  const root = createRoot(container);
  const render = () => act(async () => { root.render(createElement(RevealSpeedSettings, { value: next as never, motion: 'on', onChange: speed => { next = speed; onChange(speed); }, onMotionChange: () => {} })); });
  await render();
  return { root, container, rerender: render, selected: () => next };
}

describe('RevealSpeedSettings', () => {
  it('offers every preset as an accessible radio, with the current one selected', async () => {
    const { root, container } = await renderSettings(defaultRevealSpeed);
    const radios = container.querySelectorAll<HTMLInputElement>('input[type="radio"][name="revealSpeed"]');
    expect(radios.length).toBe(revealSpeeds.length);
    const checked = [...radios].filter(radio => radio.checked);
    expect(checked.length).toBe(1);
    expect(Number(checked[0].value)).toBe(defaultRevealSpeed);
    // Labelled in plain language, and each preset says how fast it is.
    expect(container.textContent).toContain('Text speed');
    expect(container.textContent).toContain('chars/s');
    await act(async () => { root.unmount(); });
  });

  it('reports the chosen speed and marks it selected', async () => {
    const chosen: number[] = [];
    const { root, container, rerender, selected } = await renderSettings(defaultRevealSpeed, speed => chosen.push(speed));
    const slowest = container.querySelector<HTMLInputElement>('input[name="revealSpeed"][value="20"]')!;
    await act(async () => { slowest.click(); });
    expect(chosen).toEqual([20]);
    expect(selected()).toBe(20);
    await rerender();
    expect(slowest.checked).toBe(true);
    await act(async () => { root.unmount(); });
  });

  it('shows a sample that plays the reveal, with a replay control', async () => {
    const { root, container } = await renderSettings(defaultRevealSpeed);
    expect(container.querySelector('.reveal-preview')).not.toBeNull();
    const replay = [...container.querySelectorAll('button')].find(button => button.textContent === 'Play again');
    expect(replay).toBeTruthy();
    await act(async () => { replay!.click(); });
    await act(async () => { root.unmount(); });
  });
});
