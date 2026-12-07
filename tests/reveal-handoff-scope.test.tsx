// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { MessageList } from '../src/components/MessageList';
import type { ChatMessage } from '../src/types';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let stepFrames: (count?: number) => void;

beforeEach(() => {
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({
    matches: false, media: q, addEventListener() {}, removeEventListener() {},
  });
  let clock = 0;
  let nextId = 1;
  const pending = new Map<number, (time: number) => void>();
  globalThis.requestAnimationFrame = (cb: (time: number) => void) => { const id = nextId++; pending.set(id, cb); return id; };
  globalThis.cancelAnimationFrame = (id: number) => { pending.delete(id); };
  stepFrames = (count = 1) => {
    for (let i = 0; i < count; i++) {
      clock += 16;
      const due = [...pending.values()];
      pending.clear();
      for (const cb of due) cb(clock);
    }
  };
});

const user = (id: string, content: string): ChatMessage => ({ id, role: 'user', content });
const reply = (id: string, content: string): ChatMessage => ({ id, role: 'assistant', content });

/** Renders the transcript the way App does, with the slowest text speed so reveals are visible. */
async function mount(list: ChatMessage[]) {
  const node = document.createElement('div');
  document.body.replaceChildren(node);
  const root = createRoot(node);
  const props = { messages: list, busy: false, revealSpeed: 20 as const, motion: 'on' as const };
  return {
    node,
    render: (next: { answer?: string; busy?: boolean; messages?: ChatMessage[] }) => act(async () => {
      root.render(createElement(MessageList, {
        ...props, answer: '', ...next, empty: null,
        onRetry: () => {}, onResend: () => {}, onRemove: () => {}, onCopyError: () => {},
      } as unknown as Parameters<typeof MessageList>[0]));
    }),
    /** The body text of every message on screen, in order. */
    bodies: () => [...node.querySelectorAll('article.message')]
      .map(article => article.querySelector('.markdown, .plain')?.textContent ?? ''),
    /** The body text of the message whose reveal is still running, if any. */
    revealing: () => [...node.querySelectorAll('article.message.reveal-handoff')]
      .map(article => article.querySelector('.markdown, .plain')?.textContent ?? ''),
    unmount: () => act(async () => { root.unmount(); }),
  };
}

const earlier: ChatMessage[] = [
  user('u1', 'hello'),
  reply('a1', 'Hey there! How is your day going? What are you working on right now?'),
  user('u2', 'when was the wild west'),
];

describe('the reveal hand-off only touches the reply it belongs to', () => {
  const hello = earlier[1].content;

  it('leaves earlier replies untouched while the retried reply animates', async () => {
    const list = await mount(earlier);
    await list.render({});

    // Retry: the old reply drops out of the transcript and a new one starts streaming.
    await list.render({ messages: earlier, busy: true });
    const replyText = 'The Wild West era is generally pinned to 1865 through 1890. '.repeat(4);
    await list.render({ messages: earlier, busy: true, answer: replyText });
    await act(async () => { stepFrames(3); });

    // The turn ends and the reply is committed; the reveal still has text to paint.
    const committed = [...earlier, reply('a2', replyText)];
    await list.render({ messages: committed, busy: false, answer: '' });
    await act(async () => { stepFrames(2); });

    // The earlier "hello" reply keeps its place and its full text — it is never blanked out.
    expect(list.bodies()).toContain(hello);
    expect(list.bodies()).toHaveLength(4);
    // Only the new reply is mid-reveal, and it reveals in its own message rather than below a gap.
    expect(list.revealing()).toHaveLength(1);
    const partially = list.revealing()[0];
    expect(partially.length).toBeGreaterThan(0);
    expect(partially.length).toBeLessThan(replyText.length);

    await act(async () => { stepFrames(1500); });
    await list.render({ messages: committed, busy: false, answer: '' });
    // Handover: the same message, now complete, with nothing left over.
    expect(list.revealing()).toEqual([]);
    expect(list.bodies()).toContain(hello);
    expect(list.bodies().at(-1)).toBe(replyText.trim());
    expect(list.bodies()).toHaveLength(4);
    await list.unmount();
  });

  it('shows the whole transcript once a retry of an older reply is done', async () => {
    const longTail = 'A different hello entirely, with a long tail that keeps animating to the end.';
    const list = await mount(earlier);
    await list.render({});

    // Retry the *first* reply: everything after it is discarded while the new one is written.
    await list.render({ messages: [earlier[0]], busy: true });
    await list.render({ messages: [earlier[0]], busy: true, answer: longTail });
    await act(async () => { stepFrames(120); });
    expect(list.bodies()).toHaveLength(2);

    const replaced = [earlier[0], reply('a1b', longTail)];
    await list.render({ messages: replaced, busy: false, answer: '' });
    await act(async () => { stepFrames(10); });
    // The discarded replies are gone for good; the new one animates in its own message.
    expect(list.bodies()[0]).toBe('hello');
    expect(list.revealing()).toHaveLength(1);
    expect(list.bodies()).toHaveLength(2);

    await act(async () => { stepFrames(1500); });
    await list.render({ messages: replaced, busy: false, answer: '' });
    expect(list.revealing()).toEqual([]);
    expect(list.bodies()).toEqual(['hello', longTail]);
    await list.unmount();
  });
});
