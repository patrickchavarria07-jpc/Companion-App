// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { Markdown } from '../src/Markdown';

describe('diagram viewer', () => {
  it.each([
    ['geometry', {type:'geometry',points:[{x:0,y:0}]}],
    ['plot', {type:'plot',curves:[{expression:'x'}]}],
    ['flowchart', {type:'flowchart',nodes:[{id:'a',label:'Start'}],edges:[]}],
    ['legacy triangle', null],
  ])('opens and closes the enlarged %s view without collapsing the app', (_name, data) => {
    const container = document.createElement('div'); document.body.appendChild(container);
    const root = createRoot(container);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const text = data ? '```agila-diagram\n' + JSON.stringify(data) + '\n```' : '```agila-triangle\n{"a":"3","b":"4","c":"5"}\n```';
    act(() => root.render(<Markdown text={text} />));
    const button = container.querySelector<HTMLButtonElement>('[aria-label="Expand diagram"]')!;
    expect(button).toBeTruthy();
    act(() => button.click());
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Expanded diagram"]');
    expect(dialog?.querySelector('svg[role="img"]')).toBeTruthy();
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Close expanded diagram');
    const key = new KeyboardEvent('keydown', {key:'Escape',bubbles:true,cancelable:true});
    act(() => window.dispatchEvent(key));
    expect(key.defaultPrevented).toBe(true);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(button);
    act(() => button.click());
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Close expanded diagram"]')!.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    act(() => root.unmount()); container.remove();
  });
});

it('zooms with controls and Ctrl or Command plus wheel, without affecting regular scrolling', () => {
  const container = document.createElement('div'); document.body.appendChild(container);
  const root = createRoot(container);
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  act(() => root.render(<Markdown text={'```agila-diagram\n{"type":"plot","curves":[{"expression":"x"}]}\n```'} />));
  const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Expand diagram"]')!;
  act(() => trigger.click());
  const dialog = document.querySelector<HTMLElement>('[aria-label="Expanded diagram"]')!;
  const figure = dialog.querySelector<HTMLElement>('figure')!;
  const plus = dialog.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!;
  const minus = dialog.querySelector<HTMLButtonElement>('[aria-label="Zoom out"]')!;
  const reset = dialog.querySelector<HTMLButtonElement>('[aria-label="Reset diagram zoom"]')!;
  expect(figure.style.zoom).toBe('1');
  act(() => plus.click());
  expect(figure.style.zoom).toBe('1.25');
  expect(reset.textContent).toBe('125%');
  const wheel = new WheelEvent('wheel', { deltaY: 100, ctrlKey: true, bubbles: true, cancelable: true });
  // happy-dom does not populate modifier keys on WheelEvent; real Chromium does.
  Object.defineProperty(wheel, 'ctrlKey', { value: true });
  act(() => figure.dispatchEvent(wheel));
  expect(wheel.defaultPrevented).toBe(true);
  expect(figure.style.zoom).toBe('1');
  const macWheel = new WheelEvent('wheel', { deltaY: -100, metaKey: true, bubbles: true, cancelable: true });
  Object.defineProperty(macWheel, 'metaKey', { value: true });
  act(() => figure.dispatchEvent(macWheel));
  expect(figure.style.zoom).toBe('1.25');
  const ordinary = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
  act(() => figure.dispatchEvent(ordinary));
  expect(ordinary.defaultPrevented).toBe(false);
  expect(figure.style.zoom).toBe('1.25');
  act(() => { for (let i = 0; i < 20; i++) plus.click(); });
  expect(figure.style.zoom).toBe('3');
  expect(plus.disabled).toBe(true);
  act(() => reset.click());
  expect(figure.style.zoom).toBe('1');
  act(() => { for (let i = 0; i < 20; i++) minus.click(); });
  expect(figure.style.zoom).toBe('0.5');
  expect(minus.disabled).toBe(true);
  act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="Close expanded diagram"]')!.click());
  act(() => trigger.click());
  expect(document.querySelector<HTMLElement>('[aria-label="Expanded diagram"] figure')?.style.zoom).toBe('1');
  act(() => root.unmount()); container.remove();
});
