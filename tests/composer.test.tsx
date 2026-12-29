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
    searchKeySource: 'saved', voiceEnabled: true, voiceAudio: null, voiceRecording: false, voiceStarting: false,
    voiceProcessing: false, agentMode: false, agentBusy: false, agentRepository: null,
    canInteractWithAgent: true, agentWorkspaceActive: false, agentWorkspaceAppliedLocally: false,
    agentWorkspaceReadOnlySnapshot: false, hasMessages: false,
    modelLabel: 'Gemini · gemini-3.5-flash-lite', usageLabel: '914 tokens',
    modelOptions: ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-custom-x'], selectedModel: 'gemini-3.5-flash-lite',
    onSelectModel: vi.fn(), onOpenModelSettings: vi.fn(),
    onDraft: vi.fn(), onJump: vi.fn(), onSend: vi.fn(), onAgentModeChange: vi.fn(),
    onChooseAgentRepository: vi.fn(), onOpenGitHubPicker: vi.fn(), onAgentSend: vi.fn(), onVoiceStart: vi.fn(), onVoiceStop: vi.fn(),
    onVoiceCancel: vi.fn(), onRemoveVoice: vi.fn(), onStop: vi.fn(), onAttach: vi.fn(),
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
const voice = () => container.querySelector<HTMLButtonElement>('.voice-button')!;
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

  it('shows the model pill and token usage, and the pill opens a model menu', async () => {
    await render();
    const primary = container.querySelector('.composer-mode-primary')!;
    const pill = primary.querySelector<HTMLButtonElement>('.model-pill')!;
    expect(pill.textContent).toContain('Gemini · gemini-3.5-flash-lite');
    expect(pill.title).toContain('Choose model');
    expect(primary.querySelector('.composer-tokens')?.textContent).toContain('914 tokens');
    expect(primary.querySelector('.mode-switch')).toBeTruthy();
    expect(input().getAttribute('rows')).toBe('2');
    // Chat mode has no repository button, scope info, or GitHub toolbar button.
    expect(primary.querySelector('.agent-repository')).toBeNull();
    expect(container.querySelector('.agent-scope-info')).toBeNull();
    expect(container.querySelector('.github-picker-button')).toBeNull();

    // Clicking the pill opens the menu in place — Settings is not opened.
    await act(async () => pill.click());
    expect(props.onOpenModelSettings).not.toHaveBeenCalled();
    expect(pill.getAttribute('aria-expanded')).toBe('true');
    const options = [...primary.querySelectorAll<HTMLButtonElement>('.model-menu li[role="option"] button')];
    expect(options.map(option => option.textContent)).toEqual(props.modelOptions);
    expect(primary.querySelector('.model-menu button.is-selected')?.textContent).toBe('gemini-3.5-flash-lite');

    // Picking a model reports it and closes the menu.
    await act(async () => options.find(option => option.textContent === 'gemini-3.8-flash')!.click());
    expect(props.onSelectModel).toHaveBeenCalledWith('gemini-3.8-flash');
    expect(primary.querySelector('.model-menu')).toBeNull();

    // The menu footer still offers the full Settings page (provider/keys/custom models).
    await act(async () => pill.click());
    const footer = [...primary.querySelectorAll<HTMLButtonElement>('.model-menu button')]
      .find(button => button.textContent === 'Model settings…')!;
    await act(async () => footer.click());
    expect(props.onOpenModelSettings).toHaveBeenCalledOnce();
    expect(primary.querySelector('.model-menu')).toBeNull();

    await render({ usageLabel: undefined });
    expect(container.querySelector('.composer-tokens')).toBeNull();
    await render({ busy: true });
    expect(container.querySelector<HTMLButtonElement>('.model-pill')?.disabled).toBe(true);
  });

  it('puts a compact repository button and scope info on the primary row, GitHub in the toolbar', async () => {
    // App passes no usageLabel in Agent mode (agent turns report no token usage).
    await render({ agentMode: true, usageLabel: undefined });
    const primary = container.querySelector('.composer-mode-primary')!;
    expect(primary.querySelector('.model-pill')).toBeTruthy();
    expect(primary.querySelector('.mode-switch')).toBeTruthy();
    // Compact placeholder: the repo icon only, no "Repo" text or Browse/Switch suffix.
    expect(primary.querySelector('.agent-repository-name')).toBeNull();
    expect(primary.querySelector('.agent-repository-icon')).not.toBeNull();
    // The scope/privacy text is the ⓘ tooltip, not a visible multi-line note.
    const info = primary.querySelector<HTMLButtonElement>('.agent-scope-info')!;
    expect(info.title).toContain('Only this repository is in scope');
    expect(info.title).toContain('approved check output may be sent to your selected model');
    expect(info.title).toContain('Agent mode needs a model that supports tools (function calling)');
    expect(container.querySelector('.agent-scope-note')).toBeNull();
    // GitHub moved out of the mode bar into the toolbar, beside the submit button.
    const github = container.querySelector('.composer-toolbar')!.querySelector<HTMLButtonElement>('.github-picker-button')!;
    expect(github.textContent).toContain('GitHub');
    expect(primary.querySelector('.github-picker-button')).toBeNull();
    await act(async () => github.click());
    expect(props.onOpenGitHubPicker).toHaveBeenCalledOnce();
    // Agent turns report no chat usage, so no stale token count rides along.
    expect(container.querySelector('.composer-tokens')).toBeNull();
    // Same starting textarea as Chat (2 rows in both modes; it still auto-grows as you type),
    // so switching modes does not change the empty composer's height.
    expect(input().getAttribute('rows')).toBe('2');
  });

  it('switches to repo-scoped Agent mode and routes task submissions separately', async () => {
    await render();
    const agentToggle = Array.from(container.querySelectorAll<HTMLButtonElement>('.mode-switch button'))
      .find(button => button.textContent === 'Agent')!;
    await act(async () => agentToggle.click());
    expect(props.onAgentModeChange).toHaveBeenCalledWith(true);

    await render({ agentMode: true });
    expect(input().placeholder).toContain('repository');
    expect(container.querySelector('.agent-repository-name')).toBeNull();
    expect(container.querySelector('.agent-repository-icon')).not.toBeNull();
    expect(send().disabled).toBe(true);
    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    expect(props.onChooseAgentRepository).toHaveBeenCalledOnce();

    await render({ agentMode: true, agentRepository: { name: 'Companion-App', path: '/work/Companion-App', branch: 'main' } });
    expect(send().disabled).toBe(false);
    await act(async () => send().click());
    expect(props.onAgentSend).toHaveBeenCalledWith(props.draft, false);
    expect(props.onSend).not.toHaveBeenCalled();
    expect(send().getAttribute('aria-label')).toContain('Run task');
    // Arrow-only submit: no visible text in any mode; the label lives in aria-label/title.
    expect(send().textContent).toBe('');

    await render({ agentWorkspaceActive: true });
    expect(input().readOnly).toBe(false);
    expect(container.querySelector<HTMLButtonElement>('.agent-repository')?.disabled).toBe(false);
    // Selected state shows the repo icon plus the real repository name (no Switch suffix;
    // the aria-label carries it).
    expect(container.querySelector('.agent-repository-icon')).not.toBeNull();
    expect(container.querySelector('.agent-repository-name')?.textContent).toBe('Companion-App');
    expect(container.querySelector<HTMLButtonElement>('.agent-repository')?.getAttribute('aria-label')).toContain('Switch repository');
    expect(send().getAttribute('aria-label')).toContain('Continue task');
    expect(send().disabled).toBe(false);
    await act(async () => send().click());
    expect(props.onAgentSend).toHaveBeenCalledTimes(2);

    await render({ canInteractWithAgent: false });
    expect(send().disabled).toBe(true);
    expect(send().getAttribute('aria-label')).toContain('PR created');
    expect(input().readOnly).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('.agent-scope-info')?.title).toContain('the pull request stays on GitHub');

    await render({ canInteractWithAgent: true, agentWorkspaceAppliedLocally: true });
    expect(send().getAttribute('aria-label')).toContain('Ask Agent');
    expect(send().disabled).toBe(false);
    expect(input().readOnly).toBe(false);
    expect(input().placeholder).toContain('read-only question');
    expect(container.querySelector<HTMLButtonElement>('.agent-scope-info')?.title).toContain('Read-only Agent questions remain available');
    await act(async () => send().click());
    expect(props.onAgentSend).toHaveBeenCalledTimes(3);

    await render({
      agentMode: true, agentWorkspaceActive: true, canInteractWithAgent: true,
      agentWorkspaceAppliedLocally: false, agentWorkspaceReadOnlySnapshot: true,
      agentRepository: { name: 'Companion-App', path: '/work/Companion-App', branch: 'main' },
    });
    expect(input().readOnly).toBe(false);
    expect(input().placeholder).toContain('read-only follow-up');
    expect(container.querySelector<HTMLButtonElement>('.agent-scope-info')?.title).toContain('including local edits');
    expect(send().getAttribute('aria-label')).toContain('Ask Agent');
  });

  it('keeps normal chat inputs available in Agent mode and forwards web search with the task', async () => {
    await render({
      agentMode: true,
      agentRepository: { name: 'Companion-App', path: '/work/Companion-App', branch: 'main' },
    });
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="Attach PDF, Office file, image, or text file"]')?.disabled).toBe(false);
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="Ask about copied text or screenshot"]')?.disabled).toBe(false);
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="Eagle Eye: Capture region"]')?.disabled).toBe(false);
    expect(voice().disabled).toBe(false);
    expect(search().disabled).toBe(false);

    await act(async () => search().click());
    await act(async () => send().click());
    expect(props.onAgentSend).toHaveBeenCalledWith(props.draft, true);
    expect(props.onSend).not.toHaveBeenCalled();

    await render({ draft: '', images: [{ id: 'agent-image', name: 'diagram.png', width: 320, height: 200 }] });
    expect(send().disabled).toBe(false);
  });

  it('keeps recording when the pointer leaves the button and sends on pointer release', async () => {
    await render();
    const capturePointer = vi.fn();
    Object.defineProperty(voice(), 'setPointerCapture', { configurable: true, value: capturePointer });
    const down = new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true });
    Object.defineProperty(down, 'pointerId', { value: 7 });
    await act(async () => { voice().dispatchEvent(down); });
    expect(down.defaultPrevented).toBe(true);
    expect(capturePointer).toHaveBeenCalledWith(7);
    expect(props.onVoiceStart).toHaveBeenCalledOnce();

    await act(async () => { voice().dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body })); });
    expect(props.onVoiceStop).not.toHaveBeenCalled();
    await act(async () => { voice().dispatchEvent(new MouseEvent('pointerup', { button: 0, bubbles: true })); });
    expect(props.onVoiceStop).toHaveBeenCalledOnce();
    expect(voice().title).toContain('Hold to talk');

    await render({ voiceEnabled: false });
    expect(voice().disabled).toBe(true);
    expect(voice().parentElement?.getAttribute('title')).toContain('Voice input requires Gemini');
  });

  it('supports a keyboard hold-to-talk press and release', async () => {
    await render();
    const down = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    await act(async () => { voice().dispatchEvent(down); });
    expect(down.defaultPrevented).toBe(true);
    expect(props.onVoiceStart).toHaveBeenCalledOnce();

    const up = new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true });
    await act(async () => { voice().dispatchEvent(up); });
    expect(up.defaultPrevented).toBe(true);
    expect(props.onVoiceStop).toHaveBeenCalledOnce();
  });

  it('keeps a failed voice message available to send or remove', async () => {
    await render({ draft: '', voiceAudio: { mime: 'audio/webm', data: 'aGVsbG8=' } });
    expect(container.textContent).toContain('Voice message · ready to send');
    expect(send().disabled).toBe(false);
    await act(async () => send().click());
    expect(props.onSend).toHaveBeenLastCalledWith('', false, { mime: 'audio/webm', data: 'aGVsbG8=' });
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Remove voice message"]')!.click());
    expect(props.onRemoveVoice).toHaveBeenCalledOnce();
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
    expect(container.querySelector('.status-strip .status')?.textContent).toBe('Working…');
    expect(container.querySelector('.status-strip .jump')?.textContent).toBe('↓ Latest');
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.jump')!.click();
      [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Export')!.click();
      [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent.trim() === 'New chat')!.click();
    });
    expect(props.onJump).toHaveBeenCalledOnce();
    expect(props.onExport).toHaveBeenCalledOnce();
    expect(props.onNewChat).toHaveBeenCalledOnce();
    await render({ status: '', showJump: false });
    // No status and no jump target: the strip is not rendered at all, so it reserves no height
    // above the composer (that space belongs to the conversation area).
    expect(container.querySelector('.status-strip')).toBeNull();
  });
});
