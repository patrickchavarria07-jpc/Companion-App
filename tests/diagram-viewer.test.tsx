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
