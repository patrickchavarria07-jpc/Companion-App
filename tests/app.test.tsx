// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defaultPrompt, geminiModelOptions, models,
  type AgentChunk, type AgentProgress, type AgentChangedFile, type AgentTaskInput, type Buddy, type Conversation, type ConversationSummary, type Provider, type Settings, type StreamEvent,
} from '../shared/protocol';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const imagePayload = vi.hoisted(() => ({ mime: 'image/jpeg' as const, data: new Uint8Array([0xff, 0xd8, 0xff]), width: 1600, height: 900 }));
vi.mock('../src/image', async importOriginal => ({
  ...await importOriginal<typeof import('../src/image')>(),
  encodeImage: vi.fn(async () => imagePayload),
}));
let blobUrls = 0;
URL.createObjectURL = vi.fn(() => 'blob:thumb-' + ++blobUrls);
URL.revokeObjectURL = vi.fn();

function makeSettings(provider: Provider = 'gemini', overrides: Partial<Settings> = {}): Settings {
  return {
    theme: 'default',
    revealSpeed: 100,
    motion: 'on' as const,
    diagramMode: 'request' as const,
    provider,
    model: models[provider],
    prompts: [],
    activePromptId: null,
    systemPrompt: defaultPrompt,
    keySource: provider === 'ollama' ? 'none' : 'saved',
    searchKeySource: 'saved',
    ollamaHost: '',
    customBaseUrl: '',
    ...overrides,
  };
}

function summaryOf(conversation: Conversation): ConversationSummary {
  return {
    id: conversation.id,
    ...(conversation.mode ? { mode: conversation.mode } : {}),
    title: conversation.title,
    createdAt: conversation.createdAt,
    savedAt: Date.now(),
    messageCount: conversation.messages.length,
  };
}

function savedConversation(id: string, question: string, answer: string, overrides: Partial<Conversation> = {}): Conversation {
  return {
    version: 2,
    id,
    title: question,
    createdAt: 1000,
    savedAt: 1000,
    messages: [
      { id: id + '-u', role: 'user', content: question },
      { id: id + '-a', role: 'assistant', content: answer },
    ],
    attachments: [],
    ...overrides,
  };
}

let chunkListeners: ((chunk: StreamEvent) => void)[] = [];
let openListeners: ((open: boolean) => void)[] = [];
let selectionListeners: ((text: string) => void)[] = [];
let clipboardImageListeners: (() => void)[] = [];
let voiceShortcutListeners: (() => void)[] = [];
let captureImageListeners: ((png: Uint8Array) => void)[] = [];
let agentProgressListeners: ((event: AgentProgress) => void)[] = [];
let agentChunkListeners: ((chunk: AgentChunk) => void)[] = [];

/** Per-file review details; the panel renders these, and every fixture below keeps them in step. */
function agentFiles(paths: string[]): AgentChangedFile[] {
  return paths.map(path => ({
    path, status: 'modified' as const, additions: 3, deletions: 1,
    diff: `diff --git a/${path} b/${path}\n-index a/${path}\n+index b/${path}\n`,
  }));
}

const buddyMock: Buddy = {
  expand: vi.fn(async () => {}),
  drag: vi.fn(),
  resizeWindow: vi.fn(),
  resetPanelSize: vi.fn(),
  hide: vi.fn(),
  quit: vi.fn(),
  onBeforeQuit: vi.fn<NonNullable<Buddy['onBeforeQuit']>>(() => () => {}),
  settings: vi.fn(async (provider?: Provider) => makeSettings(provider ?? 'gemini')),
  save: vi.fn(async update => makeSettings(update.provider, {
    theme: update.theme ?? 'default',
    model: update.model,
    prompts: update.prompts ?? [],
    activePromptId: update.activePromptId ?? null,
    keySource: update.clearKey ? 'none' : 'saved',
    searchKeySource: update.clearTavilyKey ? 'none' : (update.tavilyApiKey ? 'saved' : 'saved'),
    ollamaHost: update.ollamaHost ?? '',
    customBaseUrl: update.customBaseUrl ?? '',
  })),
  attach: vi.fn(async (file: File) => ({ id: crypto.randomUUID(), name: file.name, characters: 120 })),
  clipboardImage: vi.fn(async () => ({ ...imagePayload, width: 1280, height: 720 })),
  captureRegion: vi.fn(async () => {}),
  onCaptureImage: callback => {
    captureImageListeners.push(callback);
    return () => { captureImageListeners = captureImageListeners.filter(item => item !== callback); };
  },
  remove: vi.fn(async () => {}),
  chat: vi.fn(async () => ({ text: 'Final answer [1]', sources: [{ title: 'Source One', url: 'https://example.com/1' }] })),
  chooseAgentRepository: vi.fn(async () => ({ name: 'Companion-App', path: '/tmp/Companion-App', branch: 'main' })),
  githubRepositories: vi.fn(async () => ({ login: 'example', repositories: [{ name: 'example/Companion-App', private: false }] })),
  chooseGitHubRepository: vi.fn(async () => ({ name: 'Companion-App', path: '/tmp/Companion-App', branch: 'main' })),
  agentTask: vi.fn(async (id: string, input: AgentTaskInput, runId: string) => {
    agentChunkListeners.forEach(callback => callback({ runId, text: 'Updated the requested code.' }));
    return {
      id, repositoryName: 'Companion-App', task: input.task, reply: 'Updated the requested code.', summary: 'Updated the requested code.', branch: 'agila/agent-test',
      changedFiles: ['src/example.ts'], files: agentFiles(['src/example.ts']), diff: 'diff --git a/src/example.ts b/src/example.ts',
      checks: [{ script: 'npm:typecheck', command: 'npm run typecheck', status: 'passed' as const, output: 'Found no type errors.' }],
    };
  }),
  agentApplyLocally: vi.fn(async (id: string) => ({
    id, repositoryName: 'Companion-App', task: 'Add 2 at the beginning of README.md', reply: 'Updated the requested code.',
    summary: 'Updated the requested code.', branch: 'agila/agent-test', changedFiles: ['src/example.ts'], files: agentFiles(['src/example.ts']),
    diff: 'diff --git a/src/example.ts b/src/example.ts', checks: [], appliedLocally: true,
  })),
  agentCreatePullRequest: vi.fn(async () => ({ number: 101, url: 'https://github.com/example/repo/pull/101', title: 'Agent task' })),
  agentRevertFile: vi.fn(async (id: string) => ({
    id, repositoryName: 'Companion-App', task: 'Add 2 at the beginning of README.md', reply: 'Updated the requested code.',
    summary: 'Updated the requested code.', branch: 'agila/agent-test', changedFiles: ['src/one.ts'],
    files: [{ path: 'src/one.ts', status: 'modified' as const, additions: 2, deletions: 1, diff: 'diff --git a/src/one.ts b/src/one.ts' }],
    diff: 'diff --git a/src/one.ts b/src/one.ts', checks: [],
  })),
  agentRefreshPullRequest: vi.fn(async () => ({
    number: 101, url: 'https://github.com/example/repo/pull/101', title: 'Agent task',
    state: 'OPEN' as const, mergeable: 'MERGEABLE' as const, checks: { passed: 2, failed: 0, pending: 0 },
  })),
  agentMergePullRequest: vi.fn(async () => true),
  agentDiscard: vi.fn(async () => true),
  onAgentProgress: callback => {
    agentProgressListeners.push(callback);
    return () => { agentProgressListeners = agentProgressListeners.filter(item => item !== callback); };
  },
  onAgentChunk: callback => {
    agentChunkListeners.push(callback);
    return () => { agentChunkListeners = agentChunkListeners.filter(item => item !== callback); };
  },
  cancel: vi.fn(),
  conversations: vi.fn(async () => ({ conversations: [] })),
  loadConversation: vi.fn(async () => null),
  saveConversation: vi.fn(async (conversation: Conversation) => summaryOf(conversation)),
  renameConversation: vi.fn(async () => null),
  deleteConversation: vi.fn(async () => {}),
  setActiveConversation: vi.fn(async () => {}),
  clipboard: vi.fn(async () => ''),
  writeClipboard: vi.fn(async () => {}),
  onChunk: callback => {
    chunkListeners.push(callback);
    return () => { chunkListeners = chunkListeners.filter(item => item !== callback); };
  },
  onOpen: callback => {
    openListeners.push(callback);
    return () => { openListeners = openListeners.filter(item => item !== callback); };
  },
  onVoiceShortcut: callback => {
    voiceShortcutListeners.push(callback);
    return () => { voiceShortcutListeners = voiceShortcutListeners.filter(item => item !== callback); };
  },
  onClipboardImage: callback => {
    clipboardImageListeners.push(callback);
    return () => { clipboardImageListeners = clipboardImageListeners.filter(item => item !== callback); };
  },
  onSelection: callback => {
    selectionListeners.push(callback);
    return () => { selectionListeners = selectionListeners.filter(item => item !== callback); };
  },
  checkForUpdates: vi.fn(async () => {}),
  downloadUpdate: vi.fn(async () => {}),
  installUpdate: vi.fn(),
  onUpdateAvailable: vi.fn(() => () => {}),
  onUpdateProgress: vi.fn(() => () => {}),
  onUpdateReady: vi.fn(() => () => {}),
  onUpdateError: vi.fn(() => () => {}),
};

window.buddy = buddyMock;
const { default: App } = await import('../src/App');

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  chunkListeners = [];
  openListeners = [];
  selectionListeners = [];
  clipboardImageListeners = [];
  voiceShortcutListeners = [];
  captureImageListeners = [];
  agentProgressListeners = [];
  agentChunkListeners = [];
  vi.clearAllMocks();
  vi.mocked(buddyMock.chat).mockImplementation(async () => ({ text: 'Final answer [1]', sources: [{ title: 'Source One', url: 'https://example.com/1' }] }));
  vi.mocked(buddyMock.settings).mockImplementation(async (provider?: Provider) => makeSettings(provider ?? 'gemini'));
  vi.mocked(buddyMock.loadConversation).mockImplementation(async () => null);
  vi.mocked(buddyMock.renameConversation).mockImplementation(async () => null);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
});

async function renderOpenedApp() {
  await act(async () => { root.render(<App />); });
  const openBtn = container.querySelector('button[aria-label^="Open Agila"]') as HTMLButtonElement;
  expect(openBtn).toBeTruthy();
  await act(async () => { openBtn.click(); });
}

/** Opens Settings from the header. */
async function collapseWidget() {
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Collapse"]')!.click());
  // App intentionally waits for the collapse animation before switching to the widget.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 260)); });
}

async function openSettings() {
  await act(async () => { (container.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click(); });
}

/** Switches to one Settings page by the label on its tab. Settings must already be open. */
async function selectSettingsTab(label: string) {
  await act(async () => {
    const tab = [...container.querySelectorAll<HTMLLabelElement>('.settings-tabs label')]
      .find(item => item.textContent === label)!;
    tab.querySelector('input')!.click();
  });
}

/** Opens Settings and switches to one of its pages. */
async function openSettingsPage(label: string) {
  await openSettings();
  await selectSettingsTab(label);
}

/** Flushes pending microtasks/macrotasks so async effect updates (history load, autosave) settle. */
async function flush() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}

async function addCapture() {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  await act(async () => { captureImageListeners.forEach(callback => callback(png)); });
}

async function clickCaptureAction(label: string) {
  const button = [...container.querySelectorAll<HTMLButtonElement>('.capture-actions button')]
    .find(item => item.textContent === label)!;
  await act(async () => button.click());
}

function setInputValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = element instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : element instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

describe('App and SettingsView', () => {
  it('reports an empty successful response and restores the question', async () => {
    vi.mocked(buddyMock.chat).mockResolvedValueOnce({ text: '', usage: { totalTokens: 1382 } });
    await renderOpenedApp();
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea')!;
    await act(async () => { setInputValue(textarea, 'Plot the circle'); });
    await act(async () => { container.querySelector<HTMLButtonElement>('.composer button[type="submit"]')!.click(); });
    await flush();
    expect(container.textContent).toContain('The model returned no answer. Please retry.');
    expect(textarea.value).toBe('Plot the circle');
  });

  it('opens and focuses the composer for a snip, then lets the user remove it', async () => {
    await act(async () => root.render(<App />));
    expect(container.querySelector('textarea')).toBeNull();

    await addCapture();
    expect(document.activeElement).toBe(container.querySelector('textarea'));
    expect(container.querySelector('.pending-images img')?.getAttribute('src')).toMatch(/^blob:/);
    expect(buddyMock.chat).not.toHaveBeenCalled();
    const remove = container.querySelector<HTMLButtonElement>('button[aria-label="Remove image Eagle Eye screenshot.png"]')!;
    await act(async () => remove.click());
    expect(container.querySelector('.pending-images')).toBeNull();
  });

  it.each([
    ['Explain', 'Explain what is shown'],
    ['Translate', 'into English'],
  ])('sends only the capture with %s and preserves the rest of the composer', async (action, prompt) => {
    await renderOpenedApp();
    await act(async () => { clipboardImageListeners.forEach(callback => callback()); });
    expect(container.querySelector('.capture-actions')).toBeNull();
    await addCapture();
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea')!;
    await act(async () => setInputValue(textarea, 'Keep my draft'));
    await clickCaptureAction(action);

    const [, messages, search] = vi.mocked(buddyMock.chat).mock.calls[0];
    expect(search).toBe(false);
    expect(messages[0].content).toContain(prompt);
    expect(messages[0].images).toEqual([{ ...imagePayload, name: 'Eagle Eye screenshot.png' }]);
    expect(textarea.value).toBe('Keep my draft');
    expect(container.querySelector('.pending-images img')?.getAttribute('alt')).toBe('Clipboard image.jpg');
    expect(container.querySelector('.capture-actions')).toBeNull();
  });

  it('restores the capture and its actions when a quick chat request fails', async () => {
    vi.mocked(buddyMock.chat).mockResolvedValueOnce({ text: '', error: 'Provider unavailable.' });
    await renderOpenedApp();
    await addCapture();
    await clickCaptureAction('Explain');
    expect(container.querySelector('.capture-actions')).toBeTruthy();
    expect(container.querySelector('textarea')?.value).toBe('');
    expect(container.querySelector('.error')?.textContent).toBe('Provider unavailable.');
  });

  it('copies the transcription without adding a chat message or consuming the capture', async () => {
    const transcription = 'Shopping list\n  * Rice';
    vi.mocked(buddyMock.chat).mockResolvedValueOnce({ text: transcription });
    await renderOpenedApp();
    await addCapture();
    await clickCaptureAction('Copy text');
    expect(buddyMock.writeClipboard).toHaveBeenCalledWith(transcription);
    expect(container.textContent).toContain('Screenshot text copied to the clipboard.');
    expect(container.querySelector('.capture-actions')).toBeTruthy();
    expect(container.querySelector('.message')).toBeNull();
  });

  it('leaves the clipboard alone when a capture has no readable text', async () => {
    vi.mocked(buddyMock.chat).mockResolvedValueOnce({ text: '[NO READABLE TEXT]' });
    await renderOpenedApp();
    await addCapture();
    await clickCaptureAction('Copy text');
    expect(buddyMock.writeClipboard).not.toHaveBeenCalled();
    expect(container.textContent).toContain('No readable text found in the screenshot.');
  });

  it('leaves the clipboard alone when the user stops extraction', async () => {
    let resolveChat!: (value: { text: string }) => void;
    vi.mocked(buddyMock.chat).mockImplementationOnce(() => new Promise(resolve => { resolveChat = resolve; }));
    await renderOpenedApp();
    await addCapture();
    await clickCaptureAction('Copy text');
    await act(async () => container.querySelector<HTMLButtonElement>('.composer .stop')!.click());
    expect(buddyMock.cancel).toHaveBeenCalledOnce();
    await act(async () => resolveChat({ text: 'Partial transcription' }));
    expect(buddyMock.writeClipboard).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Text extraction stopped.');
    expect(container.querySelector('.capture-actions')).toBeTruthy();
  });

  it('copies the rendered reply, not its raw Markdown, and confirms success', async () => {
    const content = '**Pythagorean theorem**\n\n$a^2 + b^2 = c^2$';
    vi.mocked(buddyMock.conversations).mockResolvedValueOnce({ conversations: [], activeId: 'copy-test' });
    vi.mocked(buddyMock.loadConversation).mockResolvedValueOnce(savedConversation('copy-test', 'Explain it', content));
    await renderOpenedApp();
    await flush();

    const button = container.querySelector<HTMLButtonElement>('button[aria-label="Copy reply"]')!;
    expect(button).toBeTruthy();
    await act(async () => { button.click(); });
    // The reader never sees `$…$` or `**`, so the clipboard must not carry them either.
    expect(buddyMock.writeClipboard).toHaveBeenCalledExactlyOnceWith('Pythagorean theorem\n\na^2 + b^2 = c^2');
    expect(button.getAttribute('aria-label')).toBe('Copied');
  });

  it('copies your own message from its icon button', async () => {
    const question = 'Solve for x: 3(2x - 4) + 5 = 4x - 1';
    vi.mocked(buddyMock.conversations).mockResolvedValueOnce({ conversations: [], activeId: 'copy-user' });
    vi.mocked(buddyMock.loadConversation).mockResolvedValueOnce(savedConversation('copy-user', question, 'Answer'));
    await renderOpenedApp();
    await flush();

    const button = container.querySelector<HTMLButtonElement>('button[aria-label="Copy message"]')!;
    expect(button).toBeTruthy();
    await act(async () => { button.click(); });
    expect(buddyMock.writeClipboard).toHaveBeenCalledExactlyOnceWith(question);
    expect(button.getAttribute('aria-label')).toBe('Copied');
  });

  it('shows an error rather than success when the native clipboard write fails', async () => {
    vi.mocked(buddyMock.conversations).mockResolvedValueOnce({ conversations: [], activeId: 'copy-error' });
    vi.mocked(buddyMock.loadConversation).mockResolvedValueOnce(savedConversation('copy-error', 'Question', 'Answer'));
    vi.mocked(buddyMock.writeClipboard).mockRejectedValueOnce(new Error('Clipboard unavailable'));
    await renderOpenedApp();
    await flush();

    const button = container.querySelector<HTMLButtonElement>('button[aria-label="Copy reply"]')!;
    await act(async () => { button.click(); });
    expect(buddyMock.writeClipboard).toHaveBeenCalledExactlyOnceWith('Answer');
    expect(button.getAttribute('aria-label')).toBe('Copy reply');
    expect(container.textContent).toContain('Could not copy to the clipboard.');
  });

  it('streams a web-search reply, renders linked inline citations, and confirms before clearing or quitting', async () => {
    await renderOpenedApp();

    const textarea = container.querySelector('textarea[aria-label="Your message"]') as HTMLTextAreaElement;
    await act(async () => { setInputValue(textarea, 'Explain the study'); });

    const webSearchBtn = [...container.querySelectorAll('button')].find(btn => btn.textContent === 'Web search')!;
    await act(async () => { webSearchBtn.click(); });
    expect(buddyMock.chat).not.toHaveBeenCalled();
    await act(async () => { container.querySelector<HTMLButtonElement>('.composer button[type="submit"]')!.click(); });

    expect(buddyMock.chat).toHaveBeenCalledOnce();
    const citationLink = container.querySelector('.message.assistant .markdown a[href="https://example.com/1"]');
    expect(citationLink?.textContent).toBe('[1]');
    expect(citationLink?.classList.contains('citation')).toBe(true);
    const sources = container.querySelector<HTMLDetailsElement>('.web-sources')!;
    expect(sources.open).toBe(false);
    expect(sources.querySelector('summary')?.textContent).toContain('Web sources (1)');
    sources.open = true;
    expect(sources.querySelector('ol a')?.getAttribute('href')).toBe('https://example.com/1');

    // Quit asks for confirmation when messages exist, offering Hide to tray.
    const quitBtn = container.querySelector('button[aria-label="Quit"]') as HTMLButtonElement;
    await act(async () => { quitBtn.click(); });
    expect(buddyMock.quit).not.toHaveBeenCalled();
    const hideBtn = [...container.querySelectorAll<HTMLButtonElement>('.confirm-bar button')].find(btn => btn.textContent === 'Hide to tray')!;
    await act(async () => { hideBtn.click(); });
    expect(buddyMock.hide).toHaveBeenCalledOnce();

    // New chat saves the current conversation right away and starts an empty one.
    const newChatBtn = [...container.querySelectorAll('button')].find(btn => btn.textContent === 'New chat')!;
    await act(async () => { newChatBtn.click(); });
    expect(container.querySelectorAll('.message').length).toBe(0);
    expect(buddyMock.saveConversation).toHaveBeenCalledWith(expect.objectContaining({ title: 'Explain the study' }));
    expect(buddyMock.setActiveConversation).toHaveBeenCalledWith(null);
  });

  it('keeps active stream banner and Stop accessible when Settings is opened mid-stream', async () => {
    let resolveChat!: (value: { text: string }) => void;
    vi.mocked(buddyMock.chat).mockImplementationOnce((id) => new Promise(resolve => {
      resolveChat = resolve;
      setTimeout(() => chunkListeners.forEach(fn => fn({ id, text: 'Partial...' })), 0);
    }));

    await renderOpenedApp();
    const textarea = container.querySelector('textarea[aria-label="Your message"]') as HTMLTextAreaElement;
    await act(async () => { setInputValue(textarea, 'Stream test'); });
    const sendBtn = [...container.querySelectorAll('button')].find(btn => btn.getAttribute('aria-label') === 'Send')!;
    await act(async () => { sendBtn.click(); });

    // Open Settings while stream is still active.
    const settingsBtn = container.querySelector('button[aria-label="Settings"]') as HTMLButtonElement;
    await act(async () => { settingsBtn.click(); });

    // Conversation section remains mounted (hidden) and active-banner provides Stop button.
    expect(container.querySelector('section.conversation')?.hasAttribute('hidden')).toBe(true);
    const stopBannerBtn = container.querySelector('.active-banner button') as HTMLButtonElement;
    expect(stopBannerBtn?.textContent).toBe('Stop');
    await act(async () => { stopBannerBtn.click(); });
    expect(buddyMock.cancel).toHaveBeenCalledOnce();

    await act(async () => { resolveChat({ text: 'Stopped partial' }); });
  });

  it('preserves unsaved per-provider edits across provider switches and saves Tavily & Ollama settings', async () => {
    await renderOpenedApp();
    const settingsBtn = container.querySelector('button[aria-label="Settings"]') as HTMLButtonElement;
    await act(async () => { settingsBtn.click(); });

    const modelInput = container.querySelector('.settings input[required]') as HTMLInputElement;
    await act(async () => { setInputValue(modelInput, 'gemini-custom-pro'); });

    const select = container.querySelector('.settings select') as HTMLSelectElement;
    await act(async () => { setInputValue(select, 'ollama'); });
    const hostInput = container.querySelector('.settings input[placeholder="127.0.0.1:11434"]') as HTMLInputElement;
    expect(hostInput).toBeTruthy();
    await act(async () => { setInputValue(hostInput, 'gpu-box:11434'); });

    // Switch back to Gemini: custom model draft is preserved!
    await act(async () => { setInputValue(select, 'gemini'); });
    const restoredModelInput = container.querySelector('.settings input[required]') as HTMLInputElement;
    expect(restoredModelInput.value).toBe('gemini-custom-pro');

    // Save with a new Tavily key and custom Ollama host.
    const passwordInputs = container.querySelectorAll('.settings input[type="password"]');
    const tavilyInput = passwordInputs[1] as HTMLInputElement;
    await act(async () => { setInputValue(tavilyInput, 'tvly-new-secret'); });

    const form = container.querySelector('.settings form') as HTMLFormElement;
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });

    expect(buddyMock.save).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'gemini',
      model: 'gemini-custom-pro',
      tavilyApiKey: 'tvly-new-secret',
      ollamaHost: 'gpu-box:11434',
    }));
  });

  it('picks a Gemini model from the Model field dropdown, with no separate options list', async () => {
    await renderOpenedApp();
    await openSettings();
    // The old always-visible options list and the native datalist are gone.
    expect(container.querySelector('.gemini-model-options')).toBeNull();
    expect(container.querySelector('datalist')).toBeNull();

    // Non-Gemini providers get no toggle (their Model field is plain free text).
    await act(async () => { setInputValue(container.querySelector<HTMLSelectElement>('.settings select')!, 'ollama'); });
    expect(container.querySelector('.model-dropdown-toggle')).toBeNull();
    await act(async () => { setInputValue(container.querySelector<HTMLSelectElement>('.settings select')!, 'gemini'); });

    const toggle = container.querySelector<HTMLButtonElement>('.model-dropdown-toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('.model-dropdown')).toBeNull();
    await act(async () => toggle.click());
    expect(container.querySelector<HTMLButtonElement>('.model-dropdown-toggle')?.getAttribute('aria-expanded')).toBe('true');

    const options = [...container.querySelectorAll<HTMLButtonElement>('.model-dropdown button')];
    expect(options.map(option => option.textContent)).toEqual(geminiModelOptions);
    await act(async () => options.find(option => option.textContent === 'gemini-3.5-flash-lite')!.click());
    expect((container.querySelector('.settings input[required]') as HTMLInputElement).value).toBe('gemini-3.5-flash-lite');
    expect(container.querySelector('.model-dropdown')).toBeNull();
    expect(container.querySelector('.settings-actions .hint')?.textContent).toBe('Unsaved changes');

    // Escape closes the menu again without changing the field.
    await act(async () => container.querySelector<HTMLButtonElement>('.model-dropdown-toggle')!.click());
    expect(container.querySelector('.model-dropdown')).not.toBeNull();
    await act(async () => {
      (container.querySelector('.settings input[required]') as HTMLInputElement)
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('.model-dropdown')).toBeNull();
  });

  it('changes the model from the composer pill menu and saves it without opening Settings', async () => {
    await renderOpenedApp();
    expect(container.querySelector('.model-pill-label')?.textContent).toContain(models.gemini);

    await act(async () => container.querySelector<HTMLButtonElement>('.model-pill')!.click());
    const options = [...container.querySelectorAll<HTMLButtonElement>('.model-menu li[role="option"] button')];
    expect(options.map(option => option.textContent)).toEqual(geminiModelOptions);
    expect(container.querySelector('.model-dropdown')).toBeNull();

    await act(async () => options.find(option => option.textContent === 'gemini-3.5-flash-lite')!.click());
    await flush();
    expect(buddyMock.save).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'gemini', model: 'gemini-3.5-flash-lite', apiKey: '', clearKey: false,
    }));
    expect(container.querySelector('.settings')).toBeNull();
    expect(container.querySelector('.model-pill-label')?.textContent).toContain('gemini-3.5-flash-lite');
    expect(container.querySelector('.model-menu')).toBeNull();
  });

  it('splits settings into pages and keeps Save available on each', async () => {
    await renderOpenedApp();
    await openSettings();
    const tabs = () => [...container.querySelectorAll<HTMLLabelElement>('.settings-tabs label')];
    expect(tabs().map(tab => tab.textContent)).toEqual(['Chat', 'Replies', 'Diagrams', 'Appearance', 'System prompt']);

    // Chat is the page shown on open, and it holds the connection fields. Save/Cancel stay
    // hidden until something changes, then follow the user across pages.
    expect(container.querySelector('.settings select')).toBeTruthy();
    expect(container.querySelector('.settings-actions')).toBeNull();
    await act(async () => setInputValue(container.querySelector<HTMLSelectElement>('.settings select')!, 'groq'));
    expect(container.querySelector('.settings-actions .primary')?.textContent).toBe('Save settings');

    await selectSettingsTab('Appearance');
    expect(container.querySelectorAll('.theme-options input[type="radio"]')).toHaveLength(3);
    expect(container.querySelector('.settings select')).toBeNull();

    await selectSettingsTab('Replies');
    expect(container.querySelectorAll('.reveal-options input[type="radio"]')).toHaveLength(6);

    await selectSettingsTab('Diagrams');
    expect(container.querySelectorAll('.diagram-options input[type="radio"]')).toHaveLength(3);
    const checked = container.querySelector<HTMLInputElement>('.diagram-options input[type="radio"]:checked');
    expect(checked?.value).toBe('request');

    await selectSettingsTab('System prompt');
    expect(container.querySelector('[role="group"][aria-label="System prompt"]')).toBeTruthy();

    // The footer sits outside the scrolling page, so it is on screen whichever page you are on.
    expect(container.querySelector('.settings-actions .primary')?.textContent).toBe('Save settings');
  });

  it('notes unsaved changes and clears the note once settings are saved', async () => {
    await renderOpenedApp();
    await openSettings();
    expect(container.querySelector('.settings-actions .hint')).toBeNull();
    await act(async () => setInputValue(container.querySelector<HTMLSelectElement>('.settings select')!, 'groq'));
    expect(container.querySelector('.settings-actions .hint')?.textContent).toBe('Unsaved changes');
    await act(async () => container.querySelector('.settings form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(container.querySelector('.settings')).toBeNull();
  });

  it('returns to chat from a clean Settings via Back, with no Save/Cancel buttons shown', async () => {
    await renderOpenedApp();
    await openSettings();
    expect(container.querySelector('.settings-actions')).toBeNull();
    expect([...container.querySelectorAll('button')].some(b => b.textContent === 'Save settings')).toBe(false);

    const savesBefore = vi.mocked(buddyMock.save).mock.calls.length;
    await act(async () => container.querySelector<HTMLButtonElement>('.settings-back')!.click());
    expect(container.querySelector('.settings')).toBeNull();
    expect(vi.mocked(buddyMock.save).mock.calls.length).toBe(savesBefore);
  });

  it('prompts to save when Back is pressed with unsaved changes', async () => {
    await renderOpenedApp();
    await openSettings();
    await act(async () => setInputValue(container.querySelector<HTMLSelectElement>('.settings select')!, 'groq'));
    const back = () => container.querySelector<HTMLButtonElement>('.settings-back')!;
    const promptButton = (label: string) => [...container.querySelectorAll<HTMLButtonElement>('.confirm-bar button')].find(b => b.textContent === label)!;

    await act(async () => back().click());
    expect(container.querySelector('.settings')).not.toBeNull();
    expect(container.textContent).toContain('unsaved changes. Save them before going back?');

    await act(async () => promptButton('Keep editing').click());
    expect(container.querySelector('.confirm-bar')).toBeNull();
    expect(container.querySelector('.settings')).not.toBeNull();

    const savesBefore = vi.mocked(buddyMock.save).mock.calls.length;
    await act(async () => back().click());
    await act(async () => promptButton('Discard').click());
    expect(container.querySelector('.settings')).toBeNull();
    expect(vi.mocked(buddyMock.save).mock.calls.length).toBe(savesBefore);
  });

  it('saves from the leave prompt and returns to chat', async () => {
    await renderOpenedApp();
    await openSettings();
    await act(async () => setInputValue(container.querySelector<HTMLSelectElement>('.settings select')!, 'groq'));
    await act(async () => container.querySelector<HTMLButtonElement>('.settings-back')!.click());
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('.confirm-bar button')].find(b => b.textContent === 'Save changes')!.click(); });
    await flush();
    expect(buddyMock.save).toHaveBeenCalledWith(expect.objectContaining({ provider: 'groq' }));
    expect(container.querySelector('.settings')).toBeNull();
  });

  it('loads a saved eagle theme in the welcome, header, and collapsed companion', async () => {
    vi.mocked(buddyMock.settings).mockImplementation(async (provider?: Provider) => makeSettings(provider ?? 'gemini', { theme: 'eagle' }));
    await renderOpenedApp();
    expect(document.documentElement.dataset.theme).toBe('eagle');
    expect(container.querySelector('.welcome-avatar .eagle-icon')).not.toBeNull();
    expect(container.querySelector('.bar-bot .eagle-icon')).not.toBeNull();
    expect(container.querySelector('.bar-bot .bot')).toBeNull();
    await collapseWidget();
    expect(container.querySelector('.buddy-button .eagle-icon')).not.toBeNull();
    expect(document.documentElement.dataset.theme).toBe('eagle');
  });

  it('uses the golden eagle logo throughout the selected theme', async () => {
    vi.mocked(buddyMock.settings).mockImplementation(async (provider?: Provider) => makeSettings(provider ?? 'gemini', { theme: 'golden-eagle' }));
    await renderOpenedApp();
    expect(document.documentElement.dataset.theme).toBe('golden-eagle');
    expect(container.querySelector<HTMLImageElement>('.welcome-avatar .golden-eagle-icon')?.src).toContain('golden-eagle.jpg');
    expect(container.querySelector('.bar-bot .golden-eagle-icon')).not.toBeNull();
    await collapseWidget();
    expect(container.querySelector('.buddy-button .golden-eagle-icon')).not.toBeNull();
  });

  it('previews themes without saving and reverts on Cancel or leaving Settings', async () => {
    await renderOpenedApp();
    await openSettingsPage('Appearance');
    expect(container.querySelectorAll('.theme-options input[type="radio"]')).toHaveLength(3);
    await act(async () => container.querySelector<HTMLInputElement>('input[name="theme"][value="eagle"]')!.click());
    expect(document.documentElement.dataset.theme).toBe('eagle');
    expect(container.querySelector('.bar-bot .eagle-icon')).not.toBeNull();
    expect(buddyMock.save).not.toHaveBeenCalled();
    await act(async () => container.querySelector<HTMLButtonElement>('.settings-actions button[type="button"]')!.click());
    expect(document.documentElement.dataset.theme).toBe('default');
    expect(container.querySelector('.bar-bot .bot')).not.toBeNull();
    await openSettingsPage('Appearance');
    expect(container.querySelector<HTMLInputElement>('input[name="theme"][value="default"]')!.checked).toBe(true);
    await act(async () => container.querySelector<HTMLInputElement>('input[name="theme"][value="eagle"]')!.click());
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Chats"]')!.click());
    expect(document.documentElement.dataset.theme).toBe('default');
    expect(buddyMock.save).not.toHaveBeenCalled();
  });

  it('saves the theme independently of provider drafts and keeps it after collapsing', async () => {
    await renderOpenedApp();
    await openSettings();
    await act(async () => setInputValue(container.querySelector<HTMLSelectElement>('.settings select')!, 'groq'));
    await selectSettingsTab('Appearance');
    await act(async () => container.querySelector<HTMLInputElement>('input[name="theme"][value="eagle"]')!.click());
    expect(container.querySelector<HTMLInputElement>('input[name="theme"][value="eagle"]')!.checked).toBe(true);
    await act(async () => container.querySelector('.settings form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(buddyMock.save).toHaveBeenCalledWith(expect.objectContaining({ theme: 'eagle', provider: 'groq' }));
    expect(container.querySelector('.settings')).toBeNull();
    expect(document.documentElement.dataset.theme).toBe('eagle');
    await collapseWidget();
    expect(container.querySelector('.buddy-button .eagle-icon')).not.toBeNull();
  });

  it('badges the collapsed launcher with 1 while an update is unseen, then clears it on open', async () => {
    await act(async () => { root.render(<App />); });
    expect(container.querySelector('.buddy-badge')).toBeNull();

    const onReady = vi.mocked(buddyMock.onUpdateReady).mock.calls.at(-1)![0];
    await act(async () => { onReady({ version: '9.9.9', releaseNotes: null }); });
    expect(container.querySelector('.buddy-badge')?.textContent).toBe('1');

    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label^="Open Agila"]')!.click(); });
    await collapseWidget();
    expect(container.querySelector('.buddy-badge')).toBeNull();
  });

  it('dots the collapsed launcher when a response finishes while minimized, then clears it on open', async () => {
    let resolveChat!: (result: Awaited<ReturnType<typeof buddyMock.chat>>) => void;
    vi.mocked(buddyMock.chat).mockImplementation(() => new Promise(result => { resolveChat = result; }));
    await renderOpenedApp();
    await act(async () => setInputValue(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')!, 'Still thinking?'));
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.getAttribute('aria-label') === 'Send')!.click(); });
    await collapseWidget();
    // Still running: no dot yet.
    expect(container.querySelector('.buddy-dot')).toBeNull();

    await act(async () => { resolveChat({ text: 'Done', sources: [] }); });
    await flush();
    expect(container.querySelector('.buddy-dot')).not.toBeNull();
    expect(container.querySelector('button[aria-label^="Open Agila"]')?.getAttribute('aria-label')).toContain('a response finished');

    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label^="Open Agila"]')!.click(); });
    await collapseWidget();
    expect(container.querySelector('.buddy-dot')).toBeNull();
  });

  it('shows no launcher dot when a response finishes while the panel is open', async () => {
    let resolveChat!: (result: Awaited<ReturnType<typeof buddyMock.chat>>) => void;
    vi.mocked(buddyMock.chat).mockImplementation(() => new Promise(result => { resolveChat = result; }));
    await renderOpenedApp();
    await act(async () => setInputValue(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')!, 'Quick one'));
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.getAttribute('aria-label') === 'Send')!.click(); });
    await act(async () => { resolveChat({ text: 'Done', sources: [] }); });
    await flush();

    await collapseWidget();
    expect(container.querySelector('.buddy-dot')).toBeNull();
  });

  it('wears shades in the header and tints the panel in Agent mode, but not on the launcher', async () => {
    vi.mocked(buddyMock.settings).mockImplementation(async () => makeSettings('gemini', { theme: 'golden-eagle' }));
    await renderOpenedApp();
    const headerImg = () => container.querySelector<HTMLImageElement>('.bar-bot img')!;
    expect(headerImg().src).toContain('golden-eagle.jpg');
    expect(container.querySelector('.panel')?.classList.contains('agent-mode')).toBe(false);
    // Chat welcome keeps the normal emblem.
    expect(container.querySelector<HTMLImageElement>('.welcome-avatar img')!.src).not.toContain('shades');

    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')].find(b => b.textContent === 'Agent')!.click(); });
    expect(headerImg().src).toContain('golden-eagle-shades.jpg');
    expect(container.querySelector('.panel')?.classList.contains('agent-mode')).toBe(true);
    // The Agent welcome ("Code with Agila") wears shades too.
    expect(container.querySelector<HTMLImageElement>('.welcome-avatar img')!.src).toContain('golden-eagle-shades.jpg');

    // Header-only: the collapsed launcher keeps the normal emblem even in Agent mode.
    await collapseWidget();
    const launcherImg = container.querySelector<HTMLImageElement>('.buddy-button img')!;
    expect(launcherImg.src).toContain('golden-eagle.jpg');
    expect(launcherImg.src).not.toContain('shades');
  });

  it('resizes through the edge handles and resets the panel size from the header', async () => {
    await renderOpenedApp();
    expect(container.querySelectorAll('.resize-handle')).toHaveLength(8);

    const left = container.querySelector<HTMLDivElement>('.resize-handle.left')!;
    const fire = (type: string) => left.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, cancelable: true }));
    await act(async () => { fire('pointerdown'); });
    expect(buddyMock.resizeWindow).toHaveBeenCalledWith('left', 'start');
    await act(async () => { fire('pointermove'); });
    expect(buddyMock.resizeWindow).toHaveBeenCalledWith('left', 'move');
    await act(async () => { fire('pointerup'); });
    expect(buddyMock.resizeWindow).toHaveBeenCalledWith('left', 'end');

    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="Reset window size"]')!.click(); });
    expect(buddyMock.resetPanelSize).toHaveBeenCalledOnce();
  });

  it('discards an unsaved preview when collapsing Settings', async () => {
    await renderOpenedApp();
    await openSettingsPage('Appearance');
    await act(async () => container.querySelector<HTMLInputElement>('input[name="theme"][value="eagle"]')!.click());
    await collapseWidget();
    expect(document.documentElement.dataset.theme).toBe('default');
    expect(container.querySelector('.buddy-button .bot')).not.toBeNull();
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Open Agila"]')!.click());
    // Collapsing keeps the Settings page open underneath, so reopening does not need the header button.
    await selectSettingsTab('Appearance');
    expect(container.querySelector<HTMLInputElement>('input[name="theme"][value="default"]')!.checked).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('default');
  });

  it('keeps failed theme saves editable and allows cancelling back to the saved appearance', async () => {
    vi.mocked(buddyMock.save).mockRejectedValueOnce(new Error('Cannot save settings'));
    await renderOpenedApp();
    await openSettingsPage('Appearance');
    await act(async () => container.querySelector<HTMLInputElement>('input[name="theme"][value="eagle"]')!.click());
    await act(async () => container.querySelector('.settings form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(container.querySelector('.settings [role="alert"]')?.textContent).toContain('Cannot save settings');
    expect(document.documentElement.dataset.theme).toBe('eagle');
    expect(container.querySelector<HTMLInputElement>('input[name="theme"][value="eagle"]')!.disabled).toBe(false);
    await act(async () => container.querySelector<HTMLButtonElement>('.settings-actions button[type="button"]')!.click());
    expect(document.documentElement.dataset.theme).toBe('default');
  });

  it('fills and focuses the composer from welcome starters without sending', async () => {
    await renderOpenedApp();
    for (const [label, draft] of [['Explain', 'Help me understand '], ['Write', 'Help me write '], ['Explore', 'Help me explore ']]) {
      const button = [...container.querySelectorAll<HTMLButtonElement>('.welcome-starters button')].find(item => item.textContent.startsWith(label))!;
      await act(async () => button.click());
      const textarea = container.querySelector<HTMLTextAreaElement>('#chat-message')!;
      expect(textarea.value).toBe(draft);
      expect(document.activeElement).toBe(textarea);
      expect(buddyMock.chat).not.toHaveBeenCalled();
    }
  });

  it('shows the Agila identity, simplified welcome, and reply label', async () => {
    await renderOpenedApp();
    expect(container.querySelector('.identity h1')?.textContent).toMatch(/^Agila v\d+\.\d+\.\d+$/);
    expect(container.querySelector('.identity h1')?.getAttribute('title')).toBe('Always-on Guide, Insight & Logical Assistant');
    // No provider/model subtitle in the header; it lives in the composer's model pill instead.
    expect(container.querySelector('.identity > span')).toBeNull();
    expect(container.querySelector('.model-pill-label')?.textContent).toContain('gemini');
    expect(container.querySelector('.welcome h2')?.textContent).toBe('What’s on your mind?');
    expect(container.querySelector('.welcome .tagline')).toBeNull();
    const textarea = container.querySelector('textarea[aria-label="Your message"]') as HTMLTextAreaElement;
    await act(async () => { setInputValue(textarea, 'Hello'); });
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.getAttribute('aria-label') === 'Send')!.click(); });
    expect(container.querySelector('.message.assistant strong')?.textContent).toBe('Agila');
  });

  it('keeps the built-in prompt visible and saves your own prompts on top of it', async () => {
    vi.mocked(buddyMock.settings).mockImplementation(async (provider?: Provider) => makeSettings(provider ?? 'gemini', {
      prompts: [{ id: 'old', name: 'Pirate', text: 'Talk like a pirate.', replace: true }],
    }));
    await renderOpenedApp();
    await openSettingsPage('System prompt');
    await flush();

    const group = () => container.querySelector('[role="group"][aria-label="System prompt"]')!;
    const picker = () => group().querySelector('select') as HTMLSelectElement;
    const button = (text: string) => [...group().querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.textContent === text);
    expect([...picker().options].map(option => option.textContent)).toEqual(['Built-in only', 'Pirate']);
    expect(group().querySelector('.builtin-prompt')?.textContent).toContain(defaultPrompt);
    expect(group().textContent).toContain('The built-in prompt is used. Relevant requests may also receive a compact drawing format.');

    // New adds instructions after the built-in prompt; the preview shows both.
    await act(async () => { button('New')!.click(); });
    expect(picker().selectedOptions[0].textContent).toBe('My prompt');
    await act(async () => { setInputValue(group().querySelector('textarea')!, 'Answer in Tagalog.'); });
    const name = group().querySelector('input:not([type])') as HTMLInputElement;
    await act(async () => { setInputValue(name, 'Tagalog'); });
    const preview = group().querySelector('.prompt-preview pre')!.textContent!;
    expect(preview.startsWith(defaultPrompt)).toBe(true);
    expect(preview.endsWith('Answer in Tagalog.')).toBe(true);
    expect(group().querySelector('.builtin-prompt summary')?.textContent).toContain('always sent');

    // Duplicate, then switch the copy to replace mode, which warns that the built-in rules are dropped.
    await act(async () => { button('Duplicate')!.click(); });
    expect(picker().selectedOptions[0].textContent).toBe('Tagalog (copy)');
    const replace = [...group().querySelectorAll<HTMLInputElement>('input[type="checkbox"]')][0];
    await act(async () => { replace.click(); });
    expect(group().querySelector('.hint.warn')?.textContent).toContain('source material');
    expect(group().querySelector('.prompt-preview pre')!.textContent).toBe('Answer in Tagalog.');

    // Delete removes the selected prompt and falls back to the built-in one.
    await act(async () => { button('Delete')!.click(); });
    expect(picker().value).toBe('');
    const tagalogId = [...picker().options].find(option => option.textContent === 'Tagalog')!.value;
    await act(async () => { setInputValue(picker(), tagalogId); });

    const form = container.querySelector('.settings form') as HTMLFormElement;
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(buddyMock.save).toHaveBeenCalledWith(expect.objectContaining({
      prompts: [
        { id: 'old', name: 'Pirate', text: 'Talk like a pirate.', replace: true },
        { id: tagalogId, name: 'Tagalog', text: 'Answer in Tagalog.', replace: false },
      ],
      activePromptId: tagalogId,
    }));
  });

  it('surfaces a warning alert when corrupt settings were reset and closes Settings on Escape', async () => {
    vi.mocked(buddyMock.settings).mockResolvedValueOnce(makeSettings('gemini', { wasReset: true }));
    await renderOpenedApp();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('settings file was unreadable');

    const settingsBtn = container.querySelector('button[aria-label="Settings"]') as HTMLButtonElement;
    await act(async () => { settingsBtn.click(); });
    expect(container.querySelector('section.settings')).toBeTruthy();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('section.settings')).toBeNull();
  });

  it('restores the last open conversation on launch and shows a re-attach notice', async () => {
    const previous = savedConversation('c1', 'Previous question', 'Previous answer', {
      attachments: [{ name: 'notes.pdf', characters: 900 }],
    });
    vi.mocked(buddyMock.conversations).mockResolvedValueOnce({ activeId: 'c1', conversations: [summaryOf(previous)] });
    vi.mocked(buddyMock.loadConversation).mockResolvedValueOnce(previous);
    await renderOpenedApp();
    await flush();
    expect(buddyMock.loadConversation).toHaveBeenCalledWith('c1');
    expect(container.textContent).toContain('Previous question');
    expect(container.textContent).toContain('Previous answer');
    const notice = container.querySelector('.notice');
    expect(notice?.textContent).toContain('Re-attach 1 document');
    const dismiss = [...container.querySelectorAll<HTMLButtonElement>('.notice button')].find(btn => btn.textContent === 'Dismiss')!;
    await act(async () => { dismiss.click(); });
    expect(container.querySelector('.notice')).toBeNull();

    // Opening a conversation doesn't rewrite it.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 500)); });
    expect(buddyMock.saveConversation).not.toHaveBeenCalled();
  });

  it('flushes a completed reply before the debounce when quitting and preserves document reminders', async () => {
    const previous = savedConversation('c1', 'Previous question', 'Previous answer', {
      attachments: [{ name: 'notes.pdf', characters: 900 }],
    });
    vi.mocked(buddyMock.conversations).mockResolvedValueOnce({ activeId: 'c1', conversations: [summaryOf(previous)] });
    vi.mocked(buddyMock.loadConversation).mockResolvedValueOnce(previous);
    await renderOpenedApp();
    await flush();
    const textarea = container.querySelector('textarea[aria-label="Your message"]') as HTMLTextAreaElement;
    await act(async () => { setInputValue(textarea, 'Follow-up question'); });
    await act(async () => { [...container.querySelectorAll('button')].find(btn => btn.getAttribute('aria-label') === 'Send')!.click(); });
    expect(buddyMock.saveConversation).not.toHaveBeenCalled();
    const beforeQuit = vi.mocked(buddyMock.onBeforeQuit!).mock.calls.at(-1)![0];
    await act(async () => { await beforeQuit(); });
    const saved = vi.mocked(buddyMock.saveConversation).mock.calls.at(-1)![0];
    expect(saved.attachments).toEqual(previous.attachments);
    expect(saved.messages.some(message => message.content === 'Follow-up question')).toBe(true);
  });

  it('moves each summarized document into its own message and saves it with that turn', async () => {
    const previous = savedConversation('c1', 'Previous question', 'Previous answer', {
      attachments: Array.from({ length: 10 }, (_, index) => ({ name: `old-${index}.pdf`, characters: 900 })),
    });
    vi.mocked(buddyMock.conversations).mockResolvedValueOnce({ activeId: 'c1', conversations: [summaryOf(previous)] });
    vi.mocked(buddyMock.loadConversation).mockResolvedValueOnce(previous);
    await renderOpenedApp();
    await flush();
    const summarize = () => [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find(button => button.textContent?.trim() === 'Summarize attachments');
    for (const name of ['first.pdf', 'second.pdf']) {
      const drop = new Event('drop', { bubbles: true, cancelable: true });
      const file = new File(['text'], name, { type: 'application/pdf' });
      Object.defineProperty(drop, 'dataTransfer', { value: { files: [file], types: ['Files'] } });
      await act(async () => { container.querySelector('main.panel')!.dispatchEvent(drop); });
      expect(container.querySelector('footer .attachments')?.textContent).toContain(name);
      expect(container.querySelectorAll('footer .attachment')).toHaveLength(1);
      await act(async () => { summarize()!.click(); });
      expect(container.querySelector('footer .attachments')).toBeNull();
      expect(summarize()).toBeUndefined();
    }
    const renderedFiles = [...container.querySelectorAll('.message.user .attachment span')].map(item => item.getAttribute('title'));
    expect(renderedFiles).toEqual(['first.pdf', 'second.pdf']);
    expect(vi.mocked(buddyMock.chat).mock.calls.at(-1)?.[1].at(-1)?.documents?.map(file => file.name)).toEqual(['second.pdf']);
    const beforeQuit = vi.mocked(buddyMock.onBeforeQuit!).mock.calls.at(-1)![0];
    await act(async () => { await beforeQuit(); });
    const saved = vi.mocked(buddyMock.saveConversation).mock.calls.at(-1)![0];
    expect(saved.attachments).toEqual(previous.attachments);
    expect(saved.messages.flatMap(message => message.documents?.map(file => file.name) ?? [])).toEqual(renderedFiles);
  });

  it('saves the conversation to disk as messages and attachments change', async () => {
    await renderOpenedApp();
    const textarea = container.querySelector('textarea[aria-label="Your message"]') as HTMLTextAreaElement;
    await act(async () => { setInputValue(textarea, 'A question worth keeping'); });
    await act(async () => { [...container.querySelectorAll('button')].find(btn => btn.getAttribute('aria-label') === 'Send')!.click(); });
    // The autosave is debounced (~400ms); wait for it to flush.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 500)); });
    expect(buddyMock.saveConversation).toHaveBeenCalled();
    const saved = vi.mocked(buddyMock.saveConversation).mock.calls.at(-1)![0];
    expect(saved.messages.some(m => m.content === 'A question worth keeping')).toBe(true);
    expect(saved.title).toBe('A question worth keeping');
    expect(saved.version).toBe(2);
  });

  it('returns a PDF to the composer if sending it produces no reply', async () => {
    vi.mocked(buddyMock.chat).mockResolvedValueOnce({ text: '', error: 'Try again' });
    await renderOpenedApp();
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    const file = new File(['text'], 'retry.pdf', { type: 'application/pdf' });
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [file], types: ['Files'] } });
    await act(async () => { container.querySelector('main.panel')!.dispatchEvent(drop); });

    const send = () => container.querySelector<HTMLButtonElement>('button.send')!;
    expect(send().disabled).toBe(false);
    await act(async () => { send().click(); });
    expect(container.querySelector('footer .attachments')?.textContent).toContain('retry.pdf');
    expect(container.querySelector('.message.user')).toBeNull();
    await act(async () => { send().click(); });
    expect(container.querySelector('footer .attachments')).toBeNull();
    expect(container.querySelector('.message.user .attachments')?.textContent).toContain('retry.pdf');
  });

  it('retries the same question and renders a regenerated geometry diagram with an omitted type', async () => {
    const question = 'Plot a right-angled triangle with vertices A(0,0), B(4,0), and C(0,3). Label the lengths and display the interior angles.';
    const geometry = {
      polygons: [{ vertices: [[0, 0], [4, 0], [0, 3]] }],
      segments: [
        { from: [0, 0], to: [4, 0], label: '4', rightAngle: true },
        { from: [0, 0], to: [0, 3], label: '3' },
        { from: [0, 3], to: [4, 0], label: '5' },
      ],
    };
    const diagram = (value: unknown) => '\n\n```agila-diagram\n' + JSON.stringify(value) + '\n```';
    vi.mocked(buddyMock.chat)
      .mockResolvedValueOnce({ text: 'Original answer' + diagram({ type: 'geometry', ...geometry }), sources: [] })
      .mockResolvedValueOnce({ text: 'Regenerated answer' + diagram(geometry), sources: [] });
    await renderOpenedApp();
    const textarea = container.querySelector('textarea[aria-label="Your message"]') as HTMLTextAreaElement;
    await act(async () => { setInputValue(textarea, question); });
    await act(async () => { [...container.querySelectorAll('button')].find(btn => btn.getAttribute('aria-label') === 'Send')!.click(); });
    expect(container.querySelectorAll('.message').length).toBe(2);
    expect(container.querySelector('.geometry-right-angle')).toBeTruthy();

    const retry = [...container.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.getAttribute('aria-label') === 'Regenerate reply')!;
    await act(async () => { retry.click(); });

    expect(buddyMock.chat).toHaveBeenCalledTimes(2);
    const [first, retried] = vi.mocked(buddyMock.chat).mock.calls;
    expect(retried[1]).toEqual(first[1]);
    expect(retried[1]).toEqual([expect.objectContaining({ role: 'user', content: question })]);
    expect(container.querySelectorAll('.message')).toHaveLength(2);
    expect(container.textContent).toContain('Regenerated answer');
    expect(container.querySelector('.diagram-error')).toBeNull();
    expect(container.querySelector('.geometry-right-angle')).toBeTruthy();
    for (const text of ['3', '4', '5', '90°', '36.87°', '53.13°']) {
      expect([...container.querySelectorAll('.geometry-label')].map(label => label.textContent)).toContain(text);
    }
  });

  it('edits a user message and re-runs the conversation from that point', async () => {
    const replies = ['Original answer', 'Edited answer'];
    let calls = 0;
    vi.mocked(buddyMock.chat).mockImplementation(async () => ({ text: replies[calls++], sources: [] }));
    await renderOpenedApp();
    const textarea = container.querySelector('textarea[aria-label="Your message"]') as HTMLTextAreaElement;
    await act(async () => { setInputValue(textarea, 'Original question'); });
    await act(async () => { [...container.querySelectorAll('button')].find(btn => btn.getAttribute('aria-label') === 'Send')!.click(); });
    expect(container.textContent).toContain('Original answer');

    const editBtn = [...container.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.getAttribute('aria-label') === 'Edit message')!;
    await act(async () => { editBtn.click(); });
    const editBox = container.querySelector('.edit-box textarea') as HTMLTextAreaElement;
    expect(editBox).toBeTruthy();
    await act(async () => { setInputValue(editBox, 'Edited question'); });
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('.edit-box button')].find(btn => btn.textContent === 'Update')!.click(); });

    expect(buddyMock.chat).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('Edited answer');
    expect(container.textContent).toContain('Edited question');
    expect(container.textContent).not.toContain('Original question');
  });

  it('fills the composer when the global selection shortcut pushes text', async () => {
    await renderOpenedApp();
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
    await act(async () => { selectionListeners.forEach(fn => fn('Selected paragraph from a paper')); });
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Selected paragraph from a paper');
    expect(buddyMock.expand).toHaveBeenCalledWith(true);
  });

  it('shows token usage beside the model pill after a reply that reports it', async () => {
    vi.mocked(buddyMock.chat).mockImplementationOnce(async () => ({
      text: 'Answer',
      sources: [],
      usage: { totalTokens: 1234, promptTokens: 1000, completionTokens: 234 },
    }));
    await renderOpenedApp();
    const textarea = container.querySelector('textarea[aria-label="Your message"]') as HTMLTextAreaElement;
    await act(async () => { setInputValue(textarea, 'How many?'); });
    await act(async () => { [...container.querySelectorAll('button')].find(btn => btn.getAttribute('aria-label') === 'Send')!.click(); });
    expect(container.querySelector('.composer-tokens')?.textContent).toContain('1,234 tokens');
    expect(container.querySelector('.status')?.textContent ?? '').not.toContain('1,234 tokens');
  });

  it('lists saved chats and opens, renames, searches, and deletes them', async () => {
    const first = savedConversation('c1', 'Climate models', 'About climate');
    const second = savedConversation('c2', 'Protein folding', 'About proteins');
    vi.mocked(buddyMock.conversations).mockResolvedValueOnce({
      activeId: 'c1',
      conversations: [summaryOf(first), summaryOf(second)],
    });
    vi.mocked(buddyMock.loadConversation).mockImplementation(async id => (id === 'c1' ? first : id === 'c2' ? second : null));
    vi.mocked(buddyMock.renameConversation).mockImplementation(async (id, title) => ({ ...summaryOf(second), id, title }));
    await renderOpenedApp();
    await flush();
    expect(container.textContent).toContain('About climate');

    await act(async () => { (container.querySelector('button[aria-label="Chats"]') as HTMLButtonElement).click(); });
    const items = () => [...container.querySelectorAll('.chat-item')];
    expect(items().map(item => item.querySelector('.chat-title')?.textContent)).toEqual(['Climate models', 'Protein folding']);
    expect(items()[0].classList.contains('current')).toBe(true);
    expect(container.querySelector('section.conversation')?.hasAttribute('hidden')).toBe(true);

    // Search filters by title.
    const search = container.querySelector('input[aria-label="Search chats"]') as HTMLInputElement;
    await act(async () => { setInputValue(search, 'protein'); });
    expect(items()).toHaveLength(1);
    await act(async () => { setInputValue(search, ''); });

    // Open the second conversation.
    await act(async () => { (items()[1].querySelector('.chat-open') as HTMLButtonElement).click(); });
    expect(buddyMock.loadConversation).toHaveBeenLastCalledWith('c2');
    expect(container.querySelector('section.chats')).toBeNull();
    expect(container.textContent).toContain('About proteins');
    expect(container.textContent).not.toContain('About climate');

    // Rename it.
    await act(async () => { (container.querySelector('button[aria-label="Chats"]') as HTMLButtonElement).click(); });
    await act(async () => { (container.querySelector('button[aria-label="Rename Protein folding"]') as HTMLButtonElement).click(); });
    const titleInput = container.querySelector('input[aria-label="Chat title"]') as HTMLInputElement;
    await act(async () => { setInputValue(titleInput, 'Folding notes'); });
    await act(async () => { (container.querySelector('.chat-rename') as HTMLFormElement).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(buddyMock.renameConversation).toHaveBeenCalledWith('c2', 'Folding notes');
    expect(container.textContent).toContain('Folding notes');

    // Delete the open conversation after confirming; the panel starts a fresh chat.
    await act(async () => { (container.querySelector('button[aria-label="Delete Folding notes"]') as HTMLButtonElement).click(); });
    expect(buddyMock.deleteConversation).not.toHaveBeenCalled();
    const confirm = [...container.querySelectorAll<HTMLButtonElement>('.chat-confirm button')].find(btn => btn.textContent === 'Delete')!;
    await act(async () => { confirm.click(); });
    expect(buddyMock.deleteConversation).toHaveBeenCalledWith('c2');
    expect(items()).toHaveLength(1);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelectorAll('.message').length).toBe(0);
  });

  it('configures an OpenAI-compatible server with an optional key', async () => {
    await renderOpenedApp();
    await act(async () => { (container.querySelector('button[aria-label="Settings"]') as HTMLButtonElement).click(); });
    const select = container.querySelector('.settings select') as HTMLSelectElement;
    expect([...select.options].map(option => option.textContent)).toContain('OpenAI-compatible');
    vi.mocked(buddyMock.settings).mockResolvedValueOnce(makeSettings('custom', { model: '', keySource: 'none' }));
    await act(async () => { setInputValue(select, 'custom'); });

    expect(container.textContent).toContain('API key (optional)');
    const baseUrl = container.querySelector('.settings input[placeholder="https://api.openai.com/v1"]') as HTMLInputElement;
    expect(baseUrl).toBeTruthy();
    await act(async () => { setInputValue(baseUrl, 'http://127.0.0.1:1234/v1'); });
    const modelInput = container.querySelector('.settings input[required]') as HTMLInputElement;
    await act(async () => { setInputValue(modelInput, 'qwen2.5-7b-instruct'); });
    const form = container.querySelector('.settings form') as HTMLFormElement;
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });

    expect(buddyMock.save).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'custom',
      model: 'qwen2.5-7b-instruct',
      customBaseUrl: 'http://127.0.0.1:1234/v1',
    }));
    expect(container.querySelector('.model-pill-label')?.textContent).toBe('OpenAI-compatible · qwen2.5-7b-instruct');
  });

  it('downscales dropped images in the renderer and shows them above the composer until sent', async () => {
    const { encodeImage } = await import('../src/image');
    await renderOpenedApp();
    const photo = new File(['png-bytes'], 'chart.png', { type: 'image/png' });
    const notes = new File(['text'], 'notes.txt', { type: 'text/plain' });
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [photo, notes], types: ['Files'] } });
    await act(async () => { container.querySelector('main.panel')!.dispatchEvent(drop); });
    await flush();

    expect(encodeImage).toHaveBeenCalledWith(photo);
    // Only documents go to the main process; images wait in the renderer for the next message.
    expect(buddyMock.attach).toHaveBeenCalledOnce();
    expect(buddyMock.attach).toHaveBeenCalledWith(notes);
    expect([...container.querySelectorAll('.attachment span')].map(chip => chip.textContent)).toEqual(['📄 notes.txt']);
    const pending = container.querySelector('.pending-image')!;
    expect(pending.getAttribute('title')).toContain('chart.png · 1600×900');
    expect(pending.querySelector('img')?.getAttribute('src')).toMatch(/^blob:thumb-/);
    expect(container.querySelector('.status')?.textContent).toContain('Image ready');

    // Removing the image frees its thumbnail.
    await act(async () => { (container.querySelector('button[aria-label="Remove image chart.png"]') as HTMLButtonElement).click(); });
    expect(container.querySelector('.pending-image')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
    expect(container.querySelector('.status')?.textContent ?? '').toBe('');
    expect(container.querySelector('.attachment span')?.textContent).toBe('📄 notes.txt');
  });

  it('moves a pasted screenshot into the sent message and keeps it for follow-up questions', async () => {
    await renderOpenedApp();
    const textarea = container.querySelector('textarea[aria-label="Your message"]') as HTMLTextAreaElement;
    const shot = new File(['png'], 'image.png', { type: 'image/png' });
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { files: [shot], getData: () => '' } });
    await act(async () => { textarea.dispatchEvent(paste); });
    await flush();

    expect(paste.defaultPrevented).toBe(true);
    expect(buddyMock.attach).not.toHaveBeenCalled();
    expect(container.querySelector('.pending-image')?.getAttribute('title')).toContain('Pasted image.jpg');

    // Send works with only an image; the composer clears and the picture appears in the message.
    const sendBtn = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.getAttribute('aria-label') === 'Send')!;
    expect(sendBtn().disabled).toBe(false);
    await act(async () => { sendBtn().click(); });
    await flush();
    expect(container.querySelector('.pending-image')).toBeNull();
    const thumb = container.querySelector('.message.user .msg-image img');
    expect(thumb?.getAttribute('src')).toMatch(/^blob:thumb-/);
    expect(container.querySelector('.message.user .plain')).toBeNull();
    const first = vi.mocked(buddyMock.chat).mock.calls[0][1];
    expect(first).toEqual([{ role: 'user', content: 'Describe the attached image(s).', images: [{ ...imagePayload, name: 'Pasted image.jpg' }] }]);

    // A follow-up still sends the earlier picture on the turn it belongs to.
    await act(async () => { setInputValue(textarea, 'What is the peak value?'); });
    await act(async () => { sendBtn().click(); });
    await flush();
    const followUp = vi.mocked(buddyMock.chat).mock.calls[1][1];
    expect(followUp[0].images).toHaveLength(1);
    expect(followUp.at(-1)).toEqual({ role: 'user', content: 'What is the peak value?' });
    expect(container.querySelector('.pending-image')).toBeNull();

    // Clicking the thumbnail enlarges it; Escape closes the preview.
    await act(async () => { (container.querySelector('button[aria-label="View image Pasted image.jpg"]') as HTMLButtonElement).click(); });
    expect(container.querySelector('.lightbox img')).toBeTruthy();
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(container.querySelector('.lightbox')).toBeNull();

    // Only image names are saved to disk.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 500)); });
    const saved = vi.mocked(buddyMock.saveConversation).mock.calls.at(-1)![0];
    expect(saved.messages[0]).toEqual(expect.objectContaining({ content: '', images: [{ name: 'Pasted image.jpg', width: 1600, height: 900 }] }));
    expect(saved.title).toBe('Image: Pasted image.jpg');
  });

  it('puts the image back in the composer when sending fails', async () => {
    vi.mocked(buddyMock.chat).mockRejectedValueOnce(new Error('Model does not support images'));
    await renderOpenedApp();
    const clipboardBtn = container.querySelector('button[aria-label="Ask about copied text or screenshot"]') as HTMLButtonElement;
    await act(async () => { clipboardBtn.click(); });
    await flush();
    const textarea = container.querySelector('textarea[aria-label="Your message"]') as HTMLTextAreaElement;
    await act(async () => { setInputValue(textarea, 'What is this?'); });
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.getAttribute('aria-label') === 'Send')!.click(); });
    await flush();

    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Model does not support images');
    expect(container.querySelector('.message.user')).toBeNull();
    expect(textarea.value).toBe('What is this?');
    expect(container.querySelector('.pending-image')?.getAttribute('title')).toContain('Clipboard image.jpg');
  });

  it('shows a placeholder for images in chats restored after a restart', async () => {
    const previous = savedConversation('c1', '', 'It shows a chart.', {
      messages: [
        { id: 'u', role: 'user', content: '', images: [{ name: 'chart.png', width: 800, height: 600 }] },
        { id: 'a', role: 'assistant', content: 'It shows a chart.' },
      ],
    });
    vi.mocked(buddyMock.conversations).mockResolvedValueOnce({ activeId: 'c1', conversations: [summaryOf(previous)] });
    vi.mocked(buddyMock.loadConversation).mockResolvedValueOnce(previous);
    await renderOpenedApp();
    await flush();
    const placeholder = container.querySelector('.message.user .msg-image.missing');
    expect(placeholder?.textContent).toContain('chart.png');
    expect(placeholder?.textContent).toContain('Not kept after restart');

    // Follow-ups tell the model the picture is no longer available.
    const textarea = container.querySelector('textarea[aria-label="Your message"]') as HTMLTextAreaElement;
    await act(async () => { setInputValue(textarea, 'And the trend?'); });
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.getAttribute('aria-label') === 'Send')!.click(); });
    await flush();
    const payload = vi.mocked(buddyMock.chat).mock.calls[0][1];
    expect(payload[0]).toEqual({
      role: 'user', content: 'Describe the attached image(s).\n\n[Image(s) not included in this request: chart.png]',
    });
  });

  it('connects GitHub and chooses an existing local checkout from the repository picker', async () => {
    await renderOpenedApp();
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
      .find(button => button.textContent === 'Agent')!.click());
    await act(async () => container.querySelector<HTMLButtonElement>('.github-picker-button')!.click());
    expect(container.querySelector('.github-picker')?.textContent).toContain('gh auth login');
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>('.github-picker button')]
      .find(button => button.textContent === 'Connect GitHub')!.click());
    await flush();
    expect(container.querySelector('.github-picker')?.textContent).toContain('Connected as example');
    const select = container.querySelector<HTMLSelectElement>('.github-picker select')!;
    await act(async () => { select.value = 'example/Companion-App'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>('.github-picker button')]
      .find(button => button.textContent === 'Use existing local folder')!.click());
    await flush();
    expect(buddyMock.chooseGitHubRepository).toHaveBeenCalledWith('example/Companion-App', 'link', undefined);
    expect(container.querySelector('.github-picker')).toBeNull();
    expect(container.querySelector('.agent-repository')?.textContent).toContain('Companion-App');
  });

  it('keeps the GitHub picker open if cloning is canceled or fails', async () => {
    vi.mocked(buddyMock.chooseGitHubRepository).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('Clone failed'));
    await renderOpenedApp();
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
      .find(button => button.textContent === 'Agent')!.click());
    await act(async () => container.querySelector<HTMLButtonElement>('.github-picker-button')!.click());
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>('.github-picker button')]
      .find(button => button.textContent === 'Connect GitHub')!.click());
    await flush();
    const select = container.querySelector<HTMLSelectElement>('.github-picker select')!;
    await act(async () => { select.value = 'example/Companion-App'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    const clone = () => [...container.querySelectorAll<HTMLButtonElement>('.github-picker button')]
      .find(button => button.textContent === 'Clone new copy')!;
    await act(async () => clone().click());
    await flush();
    expect(container.querySelector('.github-picker')).toBeTruthy();
    expect(container.querySelector('.agent-repository-name')).toBeNull();
    expect(container.querySelector('.agent-repository-icon')).not.toBeNull();
    await act(async () => clone().click());
    await flush();
    expect(container.querySelector('.github-picker [role="alert"]')?.textContent).toContain('Clone failed');
  });

  it('shows a saved Agent inspection in Agent history', async () => {
    vi.mocked(buddyMock.agentTask).mockResolvedValueOnce({
      id: 'inspection', repositoryName: 'Companion-App', task: 'Explain this repository',
      reply: 'It is a desktop app.', summary: 'Repository overview', branch: 'main',
      changedFiles: [], files: agentFiles([]), diff: '', checks: [],
    });
    await renderOpenedApp();
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
      .find(button => button.textContent === 'Agent')!.click());
    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    await flush();
    await act(async () => setInputValue(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')!, 'Explain this repository'));
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find(button => button.getAttribute('aria-label') === 'Run task')!.click());
    await flush();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 500)); });
    expect(buddyMock.saveConversation).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'agent', messages: expect.arrayContaining([expect.objectContaining({ content: 'Explain this repository' })]),
    }));
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Chats"]')!.click());
    expect(container.textContent).toContain('Explain this repository');
  });

  it('runs a repository-scoped Agent task and offers explicit PR and merge actions', async () => {
    await renderOpenedApp();
    const agentToggle = [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
      .find(button => button.textContent === 'Agent')!;
    await act(async () => agentToggle.click());
    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    await flush();
    expect(buddyMock.chooseAgentRepository).toHaveBeenCalledOnce();
    expect(container.querySelector('.agent-workspace-heading')?.textContent).toContain('Companion-App');
    await act(async () => selectionListeners.forEach(listener => listener('text selected from another app')));
    expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')?.value).toBe('text selected from another app');

    const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')!;
    await act(async () => { setInputValue(textarea, 'Add a small greeting helper'); });
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.getAttribute('aria-label') === 'Run task')!.click(); });
    await flush();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 500)); });
    expect(buddyMock.agentTask).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      task: 'Add a small greeting helper',
      message: { role: 'user', content: 'Add a small greeting helper' },
      search: false,
    }), expect.any(String));
    expect(container.querySelector('.agent-result')?.textContent).not.toContain('Updated the requested code.');
    expect(container.querySelectorAll('.agent-conversation .message.user')).toHaveLength(1);
    expect(container.querySelectorAll('.agent-conversation .message.assistant')).toHaveLength(1);
    expect(container.querySelector('.agent-conversation .message.assistant')?.textContent).toContain('Updated the requested code.');
    expect(container.querySelector('.agent-conversation .message.assistant')?.textContent).toContain('Verified in the isolated Agent worktree');
    const copyReply = container.querySelector<HTMLButtonElement>('button[aria-label="Copy reply"]')!;
    await act(async () => copyReply.click());
    expect(buddyMock.writeClipboard).toHaveBeenCalledWith(expect.stringContaining('Updated the requested code.'));
    expect(container.querySelector('button[aria-label="Regenerate reply"]')).toBeNull();
    expect(container.querySelector('.agent-diff pre')?.textContent).toContain('src/example.ts');
    expect(container.querySelector('.agent-check')?.textContent).toContain('npm run typecheck');
    expect(container.querySelector('.agent-check pre')?.textContent).toContain('Found no type errors.');
    expect(container.querySelector<HTMLButtonElement>('.agent-repository')?.disabled).toBe(false);
    expect(container.querySelector<HTMLButtonElement>('.agent-repository')?.getAttribute('aria-label')).toContain('Switch repository');
    expect(container.querySelector('.model-pill-label')?.textContent).toContain(makeSettings().model);
    expect(container.querySelector('.identity > span')).toBeNull();
    expect(textarea.readOnly).toBe(false);
    const continueButton = () => [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find(button => button.getAttribute('aria-label') === 'Continue task')!;
    expect(continueButton().disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('.agent-scope-info')?.title).toContain('Follow-ups stay in this isolated workspace');

    const firstTaskId = vi.mocked(buddyMock.agentTask).mock.calls[0][0];
    await act(async () => { setInputValue(textarea, 'Add a regression test for the helper'); });
    expect(continueButton().disabled).toBe(false);
    await act(async () => { continueButton().click(); });
    await flush();
    expect(buddyMock.agentTask).toHaveBeenCalledTimes(2);
    expect(buddyMock.agentTask).toHaveBeenNthCalledWith(2, firstTaskId, expect.objectContaining({
      task: 'Add a regression test for the helper',
      message: { role: 'user', content: 'Add a regression test for the helper' },
      search: false,
    }), expect.any(String));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 500)); });
    expect(container.querySelector('.agent-task')?.textContent).toContain('Add a regression test');
    expect(container.querySelectorAll('.agent-conversation .message.user')).toHaveLength(2);
    expect(container.querySelectorAll('.agent-conversation .message.assistant')).toHaveLength(2);

    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Create PR')!.click(); });
    await flush();
    expect(buddyMock.agentCreatePullRequest).toHaveBeenCalledOnce();
    expect(container.querySelector('.agent-pr-card')?.textContent).toContain('PR #101 is open');
    expect(textarea.readOnly).toBe(true);
    expect([...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.getAttribute('aria-label') === 'PR created')?.disabled).toBe(true);

    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Merge PR #101')!.click(); });
    await flush();
    expect(buddyMock.agentMergePullRequest).toHaveBeenCalledOnce();
    expect(container.querySelector('.agent-pr-card')?.textContent).toContain('PR #101 merged');
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Quit"]')!.click());
    expect(container.querySelector('.confirm-bar')?.textContent).toContain('Agent PR #101 remains on GitHub');
  });

  it('shows a failed Create PR error inside the workspace panel, and treats cancel as a no-op', async () => {
    await renderOpenedApp();
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
        .find(button => button.textContent === 'Agent')!.click();
    });
    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    await flush();
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')!;
    vi.mocked(buddyMock.agentTask).mockResolvedValueOnce({
      id: 'task-1', repositoryName: 'Companion-App', task: 'Change the version to 1.5.7', reply: 'Updated the requested code.',
      summary: 'Updated the requested code.', branch: 'agila/agent-test', changedFiles: ['package.json'], files: agentFiles(['package.json']),
      diff: 'diff --git a/package.json b/package.json', checks: [], localEditOverlaps: ['package.json'],
    });
    await act(async () => { setInputValue(textarea, 'Change the version to 1.5.7'); });
    await act(async () => { container.querySelector<HTMLButtonElement>('.composer button[type="submit"]')!.click(); });
    await flush();
    expect(container.querySelector('.agent-result')).toBeTruthy();
    // The panel warns up front that the Agent change sits on the user's local edits to that file.
    expect(container.querySelector('.agent-workspace')?.textContent).toContain('sit on top of your uncommitted local edits');

    vi.mocked(buddyMock.agentCreatePullRequest).mockRejectedValueOnce(
      new Error('Publishing is blocked because the reviewed changes include package.json, which also carry your uncommitted local edits.'),
    );
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Create PR')!.click(); });
    await flush();
    // The failure is shown next to the buttons the user clicked, not in a banner scrolled off-screen.
    expect(container.querySelector('.agent-workspace .error.agent-error')?.textContent).toContain('Publishing is blocked');
    expect(container.querySelectorAll('.agent-error')).toHaveLength(1);

    // Cancelling the confirmation dialog is a silent no-op, not an error.
    vi.mocked(buddyMock.agentCreatePullRequest).mockResolvedValueOnce(null);
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Create PR')!.click(); });
    await flush();
    expect(container.querySelector('.agent-workspace .error.agent-error')).toBeNull();
    expect(container.querySelector('.agent-pr-card')).toBeNull();
    expect([...container.querySelectorAll<HTMLButtonElement>('.agent-actions button')].some(button => button.textContent === 'Discard local workspace')).toBe(true);
  });

  it('runs Agent tasks in an editable workspace with normal follow-ups and discard', async () => {
    const workspaceResult = {
      id: 'agent-workspace-1', repositoryName: 'Companion-App', task: 'What is in the repo?',
      reply: 'The repository contains a README and source files.', summary: 'Repository overview.', branch: 'agila/companion-app-1',
      changedFiles: [], files: agentFiles([]), diff: '', checks: [],
    };
    vi.mocked(buddyMock.agentTask).mockResolvedValueOnce(workspaceResult);
    vi.mocked(buddyMock.agentTask).mockResolvedValueOnce({
      ...workspaceResult, task: 'Summarize the README', reply: 'The README explains the project.', summary: 'README summary.',
    });
    await renderOpenedApp();
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
        .find(button => button.textContent === 'Agent')!.click();
    });
    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    await flush();
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')!;
    await act(async () => { setInputValue(textarea, 'What is in the repo?'); });
    await act(async () => { container.querySelector<HTMLButtonElement>('.composer button[type="submit"]')!.click(); });
    await flush();

    expect(container.querySelector('.agent-conversation .message.assistant')?.textContent).toContain('The repository contains a README');
    expect(container.querySelector('.agent-conversation .message.assistant')?.textContent).not.toContain('uncommitted local edits');
    expect(container.querySelector('.agent-branch')?.textContent).toContain('Branch');
    expect(container.querySelector('.agent-branch')?.textContent).toContain('agila/companion-app-1');
    expect(container.querySelector('.agent-review-details summary')?.textContent).toContain('Workspace review');
    expect(container.querySelector('.agent-actions button')?.textContent).toBe('Discard local workspace');
    // No changes yet, so there is nothing to apply or publish — but follow-ups stay editable.
    expect([...container.querySelectorAll<HTMLButtonElement>('.agent-actions button')]
      .some(button => button.textContent === 'Apply changes locally' || button.textContent === 'Create PR')).toBe(false);
    expect(textarea.placeholder).toContain('Describe a follow-up task');
    expect(container.querySelector('button[aria-label="Retry Agent task"]')).not.toBeNull();

    await act(async () => { setInputValue(textarea, 'Summarize the README'); });
    await act(async () => { container.querySelector<HTMLButtonElement>('.composer button[type="submit"]')!.click(); });
    await flush();

    expect(buddyMock.agentTask).toHaveBeenCalledTimes(2);
    expect(vi.mocked(buddyMock.agentTask).mock.calls[1][0]).toBe('agent-workspace-1');
    expect(container.querySelectorAll('.agent-conversation .message.assistant')).toHaveLength(2);

    await act(async () => { container.querySelector<HTMLButtonElement>('.agent-actions button')!.click(); });
    await flush();
    expect(buddyMock.agentDiscard).toHaveBeenCalledWith('agent-workspace-1');
    expect(container.querySelector('.agent-result')).toBeNull();
    // Discarding a workspace clears its transcript with it.
    expect(container.querySelectorAll('.agent-conversation .message.user')).toHaveLength(0);
    expect(container.querySelectorAll('.agent-conversation .message.assistant')).toHaveLength(0);
    expect(container.querySelector('.composer button[type="submit"]')?.getAttribute('aria-label')).toContain('Run task');
  });

  it('applies a reviewed Agent diff to the selected local checkout without creating a PR', async () => {
    await renderOpenedApp();
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
        .find(button => button.textContent === 'Agent')!.click();
    });
    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    await flush();
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')!;
    await act(async () => { setInputValue(textarea, 'Add 2 at the beginning of README.md'); });
    await act(async () => { container.querySelector<HTMLButtonElement>('.composer button[type="submit"]')!.click(); });
    await flush();

    const applyButton = [...container.querySelectorAll<HTMLButtonElement>('.agent-actions button')]
      .find(button => button.textContent === 'Apply changes locally')!;
    expect(applyButton).toBeTruthy();
    await act(async () => applyButton.click());
    await flush();

    expect(buddyMock.agentApplyLocally).toHaveBeenCalledOnce();
    expect(buddyMock.agentApplyLocally).toHaveBeenCalledWith(vi.mocked(buddyMock.agentTask).mock.calls[0][0]);
    expect(container.querySelector('.agent-applied-note')?.textContent).toContain('Nothing was committed or pushed');
    expect(container.querySelector('.agent-worktree-note')?.textContent).toContain('applied to your selected checkout');
    expect(container.querySelector('.agent-actions button')?.textContent).toBe('Discard local workspace');
    expect(textarea.readOnly).toBe(false);
    expect(container.querySelector('.agent-review-details')).toBeTruthy();
    expect([...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
      .find(button => button.textContent === 'Agent')?.getAttribute('aria-pressed')).toBe('true');
    expect(textarea.placeholder).toContain('read-only question');
    expect(container.querySelector<HTMLButtonElement>('.agent-scope-info')?.title).toContain('Read-only Agent questions remain available');

    // Applying locally must not leak the review into ordinary chat. Switching back retains it.
    const modeButton = (label: string) => [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
      .find(button => button.textContent === label)!;
    await act(async () => modeButton('Chat').click());
    expect(container.querySelector('.agent-review-details')).toBeNull();
    expect(container.querySelector('[aria-label="Agent workspace"]')).toBeNull();
    await act(async () => modeButton('Agent').click());
    expect(container.querySelector('.agent-review-details')).toBeTruthy();
    expect(container.querySelector('.agent-applied-note')?.textContent).toContain('Nothing was committed or pushed');
    expect(buddyMock.agentDiscard).not.toHaveBeenCalled();

    const taskId = vi.mocked(buddyMock.agentTask).mock.calls[0][0];
    vi.mocked(buddyMock.agentTask).mockResolvedValueOnce({
      id: taskId, repositoryName: 'Companion-App', task: 'Can you explain what changed?',
      reply: 'The README now starts with the requested line.', summary: 'Explained the README edit.',
      branch: 'agila/agent-test', changedFiles: ['src/example.ts'], files: agentFiles(['src/example.ts']),
      diff: 'diff --git a/src/example.ts b/src/example.ts', checks: [], appliedLocally: true,
    });
    expect(container.querySelector('.composer button[type="submit"]')?.getAttribute('aria-label')).toContain('Ask Agent');
    expect(buddyMock.agentCreatePullRequest).not.toHaveBeenCalled();

    await act(async () => { setInputValue(textarea, 'Can you explain what changed?'); });
    expect(container.querySelector<HTMLButtonElement>('.composer button[type="submit"]')?.disabled).toBe(false);
    await act(async () => { container.querySelector<HTMLButtonElement>('.composer button[type="submit"]')!.click(); });
    await flush();
    expect(buddyMock.agentTask).toHaveBeenCalledTimes(2);
    expect(buddyMock.agentTask).toHaveBeenNthCalledWith(2, taskId, expect.objectContaining({
      task: 'Can you explain what changed?',
      message: { role: 'user', content: 'Can you explain what changed?' },
    }), expect.any(String));
    expect(Array.from(container.querySelectorAll('.agent-conversation .message.assistant')).at(-1)?.textContent).toContain('Read-only Agent follow-up');
    expect(container.querySelector('.agent-result')?.textContent).toContain('Applied locally. Nothing was committed or pushed.');
    expect(buddyMock.chat).not.toHaveBeenCalled();
  });

  it('does not label unverified Agent edits as verified in the workspace review', async () => {
    vi.mocked(buddyMock.agentTask).mockResolvedValueOnce({
      id: 'agent-no-diff', repositoryName: 'Companion-App', task: 'Update the README',
      reply: 'I updated README.md.', summary: 'I updated README.md.', branch: 'agila/agent-test',
      changedFiles: [], files: agentFiles([]), diff: '', checks: [],
      verificationWarning: 'No new file changes were detected in the isolated worktree, so I cannot verify that this edit was applied.',
    });
    await renderOpenedApp();
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
        .find(button => button.textContent === 'Agent')!.click();
    });
    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    await flush();
    await act(async () => { setInputValue(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')!, 'Update the README'); });
    await act(async () => { container.querySelector<HTMLButtonElement>('.composer button[type="submit"]')!.click(); });
    await flush();

    const worktreeNote = container.querySelector('.agent-worktree-note')?.textContent ?? '';
    expect(worktreeNote).toContain('No file changes are verified');
    expect(worktreeNote).not.toContain('Edits are verified');
    expect(container.querySelector('.agent-verification-warning')?.textContent).toContain('cannot verify that this edit was applied');
  });

  it('routes Agent images, documents, and web search through the isolated task payload', async () => {
    vi.mocked(buddyMock.attach).mockResolvedValueOnce({ id: 'agent-doc-1', name: 'notes.txt', characters: 120 });
    await renderOpenedApp();
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
        .find(button => button.textContent === 'Agent')!.click();
    });
    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    await flush();

    const image = new File(['image'], 'chart.png', { type: 'image/png' });
    const document = new File(['notes'], 'notes.txt', { type: 'text/plain' });
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [image, document], types: ['Files'] } });
    await act(async () => { container.querySelector('main.panel')!.dispatchEvent(drop); });
    await flush();
    expect(container.querySelector('.pending-image')).toBeTruthy();
    expect(container.querySelector('.attachment span')?.textContent).toContain('notes.txt');

    const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')!;
    await act(async () => { setInputValue(textarea, 'Compare these notes with the chart'); });
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Web search')!.click(); });
    await act(async () => { container.querySelector<HTMLButtonElement>('.composer button[type="submit"]')!.click(); });
    await flush();

    const input = vi.mocked(buddyMock.agentTask).mock.calls[0][1] as AgentTaskInput;
    expect(input.task).toBe('Compare these notes with the chart');
    expect(input.search).toBe(true);
    expect(input.message).toMatchObject({
      role: 'user',
      content: 'Compare these notes with the chart',
      images: [{ ...imagePayload, name: 'chart.png' }],
      documents: [{ id: 'agent-doc-1', name: 'notes.txt' }],
    });
    expect(buddyMock.chat).not.toHaveBeenCalled();
    expect(container.querySelector('.pending-image')).toBeNull();
    expect(container.querySelector('.message.user .attachments')?.textContent).toContain('notes.txt');
  });

  it('routes Eagle Eye capture actions through Agent instead of normal chat', async () => {
    await renderOpenedApp();
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
        .find(button => button.textContent === 'Agent')!.click();
    });
    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    await flush();
    await addCapture();
    expect(container.querySelector('.pending-image')).toBeTruthy();

    await clickCaptureAction('Explain');
    await flush();
    const input = vi.mocked(buddyMock.agentTask).mock.calls[0][1] as AgentTaskInput;
    expect(input.task).toContain('Explain what is shown in this Eagle Eye screenshot');
    expect(input.message.images?.[0]).toMatchObject({ name: 'Eagle Eye screenshot.png', ...imagePayload });
    expect(buddyMock.chat).not.toHaveBeenCalled();
    expect(container.querySelector('.pending-image')).toBeNull();
  });

  it('retries a failed Agent task in place and does not duplicate its chat turn', async () => {
    vi.mocked(buddyMock.agentTask).mockRejectedValueOnce(new Error('Provider quota reached.'));
    await renderOpenedApp();
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
        .find(button => button.textContent === 'Agent')!.click();
    });
    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    await flush();

    const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')!;
    await act(async () => { setInputValue(textarea, 'Add a retryable helper'); });
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.getAttribute('aria-label') === 'Run task')!.click(); });
    await flush();
    expect(container.querySelectorAll('.agent-conversation .message.user')).toHaveLength(1);
    expect(container.querySelector('.agent-conversation .message.assistant')?.textContent).toContain('Provider quota reached.');

    const retryButton = container.querySelector<HTMLButtonElement>('button[aria-label="Retry Agent task"]')!;
    expect(retryButton.title).toContain('may use tokens');
    await act(async () => retryButton.click());
    await flush();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 500)); });

    expect(buddyMock.agentTask).toHaveBeenCalledTimes(2);
    const firstCall = vi.mocked(buddyMock.agentTask).mock.calls[0];
    const retryCall = vi.mocked(buddyMock.agentTask).mock.calls[1];
    expect(retryCall[0]).toBe(firstCall[0]);
    expect((retryCall[1] as AgentTaskInput).task).toBe('Add a retryable helper');
    expect(retryCall[2]).not.toBe(firstCall[2]);
    expect((retryCall[1] as AgentTaskInput).turnId).toBe((firstCall[1] as AgentTaskInput).turnId);
    expect(buddyMock.agentTask).toHaveBeenNthCalledWith(2, firstCall[0], expect.objectContaining({
      task: 'Add a retryable helper',
      message: { role: 'user', content: 'Add a retryable helper' },
      search: false,
    }), expect.any(String), true);
    expect(container.querySelectorAll('.agent-conversation .message.user')).toHaveLength(1);
    expect(container.querySelectorAll('.agent-conversation .message.assistant')).toHaveLength(1);
    expect(container.querySelector('.agent-conversation .message.assistant')?.textContent).toContain('Updated the requested code.');
  });

  it('switches repositories from the visible selector and clears the previous workspace transcript', async () => {
    await renderOpenedApp();
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
        .find(button => button.textContent === 'Agent')!.click();
    });
    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    await flush();

    const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')!;
    await act(async () => { setInputValue(textarea, 'Add a helper'); });
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.getAttribute('aria-label') === 'Run task')!.click(); });
    await flush();
    const workspaceId = vi.mocked(buddyMock.agentTask).mock.calls[0][0];
    vi.mocked(buddyMock.chooseAgentRepository).mockResolvedValueOnce({ name: 'Other-Repo', path: '/tmp/Other-Repo', branch: 'main' });

    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    await flush();

    expect(buddyMock.chooseAgentRepository).toHaveBeenNthCalledWith(2, workspaceId);
    expect(container.querySelector<HTMLButtonElement>('.agent-repository')?.textContent).toContain('Other-Repo');
    expect(container.querySelectorAll('.agent-conversation .message.user')).toHaveLength(0);
    expect(container.querySelector('.agent-result')).toBeNull();
  });

  it('clears screenshot guidance only after the final pending screenshot is removed', async () => {
    await renderOpenedApp();
    const add = container.querySelector<HTMLButtonElement>('button[aria-label="Ask about copied text or screenshot"]')!;
    await act(async () => { add.click(); });
    await flush();
    await act(async () => { add.click(); });
    await flush();
    expect(container.querySelectorAll('.pending-image')).toHaveLength(2);
    expect(container.querySelector('.status')?.textContent).toContain('Screenshot added');

    await act(async () => { container.querySelector<HTMLButtonElement>('.pending-image button')!.click(); });
    expect(container.querySelectorAll('.pending-image')).toHaveLength(1);
    expect(container.querySelector('.status')?.textContent).toContain('Screenshot added');

    await act(async () => { container.querySelector<HTMLButtonElement>('.pending-image button')!.click(); });
    expect(container.querySelector('.pending-image')).toBeNull();
    expect(container.querySelector('.status')?.textContent ?? '').toBe('');
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(container.querySelector<HTMLButtonElement>('.composer button[type="submit"]')!.disabled).toBe(true);
  });

  it('preserves unrelated chat status when removing a pending image after retrying a reply', async () => {
    vi.mocked(buddyMock.conversations).mockResolvedValueOnce({ conversations: [], activeId: 'retry-image' });
    vi.mocked(buddyMock.loadConversation).mockResolvedValueOnce(savedConversation('retry-image', 'Question', 'Answer'));
    vi.mocked(buddyMock.chat).mockResolvedValueOnce({ text: 'New answer', trimmed: 2 });
    await renderOpenedApp();
    await flush();
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="Ask about copied text or screenshot"]')!.click(); });
    await flush();
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label="Regenerate reply"]')!.click(); });
    await flush();
    const status = container.querySelector('.status')?.textContent;
    expect(status).toContain('Older messages');
    expect(container.querySelector('.pending-image')).not.toBeNull();
    await act(async () => { container.querySelector<HTMLButtonElement>('.pending-image button')!.click(); });
    expect(container.querySelector('.pending-image')).toBeNull();
    expect(container.querySelector('.status')?.textContent).toBe(status);
  });

  it('adds a clipboard screenshot from the clipboard button and the global shortcut', async () => {
    await renderOpenedApp();
    const clipboardBtn = container.querySelector('button[aria-label="Ask about copied text or screenshot"]') as HTMLButtonElement;
    await act(async () => { clipboardBtn.click(); });
    await flush();
    expect(buddyMock.clipboardImage).toHaveBeenCalledOnce();
    expect(container.querySelector('.pending-image')?.getAttribute('title')).toContain('Clipboard image.jpg · 1280×720');
    expect(container.querySelector('.status')?.textContent).toContain('Screenshot added');

    // With only images waiting, the welcome shortcut asks for a description.
    const summarize = [...container.querySelectorAll('button')].find(btn => btn.textContent === 'Summarize attachments')!;
    await act(async () => { summarize.click(); });
    await flush();
    const payload = vi.mocked(buddyMock.chat).mock.calls[0][1];
    expect(payload.at(-1)?.content).toContain('Describe the attached images');
    expect(payload.at(-1)?.images).toHaveLength(1);

    vi.mocked(buddyMock.clipboardImage).mockResolvedValueOnce(null);
    await act(async () => { clipboardImageListeners.forEach(fn => fn()); });
    await flush();
    expect(buddyMock.clipboardImage).toHaveBeenCalledTimes(2);

    vi.mocked(buddyMock.clipboardImage).mockResolvedValueOnce(null);
    await act(async () => { clipboardBtn.click(); });
    await flush();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('take a screenshot');
  });

  it('reviews each changed file, reverts one, and keeps the transcript in step', async () => {
    vi.mocked(buddyMock.agentTask).mockResolvedValueOnce({
      id: 'workspace-review', repositoryName: 'Companion-App', task: 'Refactor the helpers',
      reply: 'Refactored both helpers.', summary: 'Refactored both helpers.', branch: 'agila/companion-app-1',
      changedFiles: ['src/one.ts', 'src/two.ts'],
      files: [
        { path: 'src/one.ts', status: 'modified', additions: 2, deletions: 1, diff: 'diff --git a/src/one.ts b/src/one.ts\n-old helper\n+new helper' },
        { path: 'src/two.ts', status: 'added', additions: 5, deletions: 0, diff: 'diff --git a/src/two.ts b/src/two.ts\n+export const two = 2;' },
      ],
      diff: 'diff --git a/src/one.ts b/src/one.ts',
      checks: [],
    });
    await renderOpenedApp();
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
        .find(button => button.textContent === 'Agent')!.click();
    });
    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    await flush();
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')!;
    await act(async () => { setInputValue(textarea, 'Refactor the helpers'); });
    await act(async () => { container.querySelector<HTMLButtonElement>('.composer button[type="submit"]')!.click(); });
    await flush();

    const files = [...container.querySelectorAll('.agent-file')];
    expect(files).toHaveLength(2);
    expect(files[0].querySelector('.agent-file-status')?.textContent).toBe('Modified');
    expect(files[1].querySelector('.agent-file-status')?.textContent).toBe('Added');
    expect(files[0].querySelector('.agent-file-counts')?.textContent).toContain('+2');
    expect(files[0].querySelector('.agent-file-counts')?.textContent).toContain('−1');
    expect(files[1].querySelector('.agent-file pre')?.textContent).toContain('export const two = 2;');

    // Reverting acts on one file, through the API, and rewrites the derived change note.
    const revertButtons = [...container.querySelectorAll<HTMLButtonElement>('.agent-file-revert')];
    expect(revertButtons).toHaveLength(2);
    await act(async () => revertButtons[1].click());
    await flush();
    expect(buddyMock.agentRevertFile).toHaveBeenCalledWith('workspace-review', 'src/two.ts');
    const remaining = [...container.querySelectorAll('.agent-file')];
    expect(remaining).toHaveLength(1);
    expect(remaining[0].textContent).toContain('src/one.ts');
    // The reply text is rebuilt from the new result rather than patched as a string.
    expect(Array.from(container.querySelectorAll('.agent-conversation .message.assistant')).at(-1)?.textContent)
      .toContain('Verified in the isolated Agent worktree: src/one.ts');
  });

  it('shows GitHub pull request status and refreshes it on demand', async () => {
    vi.mocked(buddyMock.agentTask).mockResolvedValueOnce({
      id: 'workspace-pr', repositoryName: 'Companion-App', task: 'Add the helper',
      reply: 'Added the helper.', summary: 'Added the helper.', branch: 'agila/companion-app-2',
      changedFiles: ['src/helper.ts'],
      files: [{ path: 'src/helper.ts', status: 'added', additions: 3, deletions: 0, diff: 'diff --git a/src/helper.ts b/src/helper.ts\n+export const helper = 1;' }],
      diff: 'diff --git a/src/helper.ts b/src/helper.ts',
      checks: [],
      pullRequest: {
        number: 42, url: 'https://github.com/example/repo/pull/42', title: 'Add the helper',
        state: 'OPEN', mergeable: 'CONFLICTING', checks: { passed: 1, failed: 0, pending: 0 },
      },
    });
    await renderOpenedApp();
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>('.mode-switch button')]
        .find(button => button.textContent === 'Agent')!.click();
    });
    await act(async () => container.querySelector<HTMLButtonElement>('.agent-repository')!.click());
    await flush();
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your message"]')!;
    await act(async () => { setInputValue(textarea, 'Add the helper'); });
    await act(async () => { container.querySelector<HTMLButtonElement>('.composer button[type="submit"]')!.click(); });
    await flush();

    const card = () => container.querySelector('.agent-pr-card')?.textContent ?? '';
    expect(card()).toContain('PR #42 is open');
    expect(card()).toContain('merge conflicts');
    expect(card()).toContain('checks: 1 passed, 0 failed, 0 pending');
    // Conflicts block the merge button, and a published change cannot be reverted in the worktree.
    const mergeButton = [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find(button => button.textContent === 'Merge PR #42')!;
    expect(mergeButton.disabled).toBe(true);
    expect(container.querySelectorAll('.agent-file-revert')).toHaveLength(0);

    const refresh = [...container.querySelectorAll<HTMLButtonElement>('button')]
      .find(button => button.textContent === 'Refresh status')!;
    await act(async () => refresh.click());
    await flush();

    expect(buddyMock.agentRefreshPullRequest).toHaveBeenCalledWith('workspace-pr');
    expect(card()).toContain('mergeable');
    expect(card()).not.toContain('merge conflicts');
    expect(card()).toContain('checks: 2 passed, 0 failed, 0 pending');
  });
});
