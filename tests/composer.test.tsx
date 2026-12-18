// @vitest-environment happy-dom
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Composer } from '../src/components/Composer';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
let props: ComponentProps<typeof Composer>;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  props = {
    hidden: false, draft: 'Explain the theorem', files: [], images: [], busy: false,
    sending: false, copyingCapture: false, attaching: false, error: '', status: '', showJump: false,
    recording: false, transcribing: false,
    searchKeySource: 'saved', hasMessages: false,
    onDraft: vi.fn(), onJump: vi.fn(), onSend: vi.fn(), onStop: vi.fn(), onRecord: vi.fn(), onStopRecording: vi.fn(), onAttach: vi.fn(),
    onRemoveFile: vi.fn(), onRemoveImage: vi.fn(), onClipboard: vi.fn(), onCapture: vi.fn(), onExport: vi.fn(), onNewChat: vi.fn(),
    onCaptureAction: vi.fn(),
  };
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
async function render(overrides: Partial<typeof props> = {}) {
  props = { ...props, ...overrides };
  await act(async () => root.render(<Composer {...props} />));
}
const search = () => container.querySelector<HTMLButtonElement>('.search-toggle')!;
const send = () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
const input = () => container.querySelector('textarea')!;
async function enter(init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init });
  await act(async () => { input().dispatchEvent(event); });
  return event;
}

describe('unified composer', () => {
  it('groups input, attachment, clipboard, Eagle Eye, search and Send inside one form', async () => {
    await render();
    const form = container.querySelector('form')!;
    expect(form.contains(input())).toBe(true);
    expect(form.querySelector('button[aria-label="Attach PDF, Office file, image, or text file"]')).toBeTruthy();
    expect(form.querySelector('input[type="file"]')?.getAttribute('accept')?.split(',')).toEqual(
      expect.arrayContaining(['.docx', '.xlsx', '.pptx']),
    );
    const clipboard = form.querySelector<HTMLButtonElement>('button[aria-label="Ask about copied text or screenshot"]')!;
    await act(async () => clipboard.click());
    expect(props.onClipboard).toHaveBeenCalledOnce();
    const capture = form.querySelector<HTMLButtonElement>('button[aria-label="Eagle Eye: Capture region"]')!;
    await act(async () => capture.click());
    expect(props.onCapture).toHaveBeenCalledOnce();
    expect(form.contains(search())).toBe(true);
    expect(form.contains(send())).toBe(true);
  });

  it('toggles search without sending, and applies it consistently to Send and Enter', async () => {
    await render();
    expect(search().getAttribute('aria-pressed')).toBe('false');
    await act(async () => send().click());
    expect(props.onSend).toHaveBeenLastCalledWith(props.draft, false);
    vi.mocked(props.onSend).mockClear();
    await act(async () => search().click());
    expect(props.onSend).not.toHaveBeenCalled();
    expect(search().getAttribute('aria-pressed')).toBe('true');
    await act(async () => send().click());
    expect(props.onSend).toHaveBeenLastCalledWith(props.draft, true);
    await enter();
    expect(props.onSend).toHaveBeenCalledTimes(2);
    expect(props.onSend).toHaveBeenLastCalledWith(props.draft, true);
    await act(async () => search().click());
    await enter();
    expect(props.onSend).toHaveBeenLastCalledWith(props.draft, false);
  });

  it('does not submit Shift+Enter or an IME composition Enter', async () => {
    await render();
    expect((await enter({ shiftKey: true })).defaultPrevented).toBe(false);
    expect((await enter({ isComposing: true })).defaultPrevented).toBe(false);
    expect(props.onSend).not.toHaveBeenCalled();
  });

  it('prevents empty submissions but permits image-only messages', async () => {
    await render({ draft: '   ' });
    expect(send().disabled).toBe(true);
    await enter();
    expect(props.onSend).not.toHaveBeenCalled();
    await render({ images: [{ id: 'img', name: 'shot.png', width: 100, height: 100, url: 'blob:shot' }] });
    expect(send().disabled).toBe(false);
    await act(async () => send().click());
    expect(props.onSend).toHaveBeenCalledWith('   ', false);
  });

  it('keeps Stop and Cancel available while preventing duplicate keyboard sends', async () => {
    await render({ busy: true, sending: true });
    expect(input().readOnly).toBe(true);
    expect(search().disabled).toBe(true);
    await enter();
    expect(props.onSend).not.toHaveBeenCalled();
    await act(async () => container.querySelector<HTMLButtonElement>('.stop')!.click());
    expect(props.onStop).toHaveBeenCalledOnce();
    await render({ sending: false, attaching: true });
    expect(container.querySelector('.stop')?.textContent).toBe('Cancel');
    await act(async () => container.querySelector<HTMLButtonElement>('.stop')!.click());
    expect(props.onStop).toHaveBeenCalledTimes(2);
  });

  it('explains the missing search key and cannot send with search after the key is removed', async () => {
    await render();
    await act(async () => search().click());
    await render({ searchKeySource: 'none' });
    expect(search().disabled).toBe(true);
    expect(search().getAttribute('aria-pressed')).toBe('false');
    expect(search().title).toContain('Tavily API key in Settings');
    await enter();
    expect(props.onSend).toHaveBeenCalledWith(props.draft, false);
  });

  it('retains error, status, Latest, Export and New chat actions', async () => {
    await render({ error: 'Try again', status: 'Working…', showJump: true, hasMessages: true });
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Try again');
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Working…');
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.jump')!.click();
      [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Export')!.click();
      [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent.trim() === 'New chat')!.click();
    });
    expect(props.onJump).toHaveBeenCalledOnce();
    expect(props.onExport).toHaveBeenCalledOnce();
    expect(props.onNewChat).toHaveBeenCalledOnce();
  });

  it('offers local Whisper recording controls', async () => {
    await render();
    expect(input().getAttribute('aria-describedby')).toBe('composer-help');
    const record = container.querySelector<HTMLButtonElement>('button[aria-label="Record with local Whisper"]')!;
    expect(record).toBeTruthy();
    await act(async () => record.click());
    expect(props.onRecord).toHaveBeenCalledOnce();

    await render({ recording: true, busy: true });
    const stop = container.querySelector<HTMLButtonElement>('button[aria-label="Stop recording"]')!;
    expect(stop.disabled).toBe(false);
    await act(async () => stop.click());
    expect(props.onStopRecording).toHaveBeenCalledOnce();

    await render({ recording: false, transcribing: true, busy: true });
    const cancel = container.querySelector<HTMLButtonElement>('button[aria-label="Cancel transcription"]')!;
    expect(cancel.disabled).toBe(false);
    await act(async () => cancel.click());
    expect(props.onStopRecording).toHaveBeenCalledTimes(2);
  });
});
