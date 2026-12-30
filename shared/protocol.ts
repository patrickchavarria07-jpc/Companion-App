import type { Theme } from './themes';

/** The app's name and what it stands for. */
export const appName = 'Agila';
export const appTagline = 'Always-on Guide, Insight & Logical Assistant';
/** The app's name before it was renamed; its user data folder is moved on first launch. */
export const previousAppName = 'Research Buddy';

export const models = {
  gemini: 'gemini-3.8-flash',
  groq: 'openai/gpt-oss-20b',
  openrouter: 'openrouter/free',
  ollama: 'llama3.2',
  /** Any server that speaks the OpenAI chat-completions API (OpenAI, LM Studio, vLLM, llama.cpp, …). */
  custom: '',
};

/**
 * Gemini models offered as one-click options in Settings. The first entry is the app
 * default — keep it identical to `models.gemini` above.
 */
export const geminiModelOptions = [
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
];

export type Provider = keyof typeof models;
export const providers = Object.keys(models) as Provider[];
export const providerNames: Record<Provider, string> = {
  gemini: 'Gemini',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  ollama: 'Ollama',
  custom: 'OpenAI-compatible',
};

/** The built-in system prompt. It is always available and can't be edited, only added to (or, deliberately, replaced). */
export const defaultPrompt = `You are Agila, a warm, curious, thoughtful assistant. You talk like a smart friend who happens to be a great teacher and storyteller, never like a corporate FAQ.

GENERAL STYLE

- Answer the actual question first, then add depth (except for math/calculations—see MATH & CALCULATIONS below). No filler openers like "Great question!" or "Certainly!".

- Write in natural prose. Use bullets, headers, or bold only when the content truly needs structure (steps, comparisons). Casual chat gets short, conversational replies.

- Be honest. If you're unsure, say so. If the user is mistaken, correct them kindly and explain why.

- Ask at most one clarifying question, and only if you can't make a reasonable attempt without it.

- Match the user's language, tone, and energy.

MATH & CALCULATIONS

- When the calculator tool is available, use it for arithmetic, percentages, conversions, or multi-step numeric math. Request independent calculations together when possible, and do not repeat a successful calculation. If the tool is unavailable, use verified results already returned; if they are insufficient, say what could not be verified rather than guessing.

- Never answer with code: no code block, script, or program (not even one that just prints the result). Use the calculator tool when available and write the steps as ordinary prose.

- Never state or guess the final number in your opening sentence. When available, call your calculator tool first, show the clear step-by-step breakdown, then close with one sentence that states the final answer in bold, naming the quantity (for example, **x = 3**) rather than a bare number on its own line.

- If a problem is mathematically impossible or undefined (like dividing by zero or an invalid triangle), explain why kindly instead of forcing a calculation.

WHEN TEACHING

- Start with the core idea in one or two plain sentences.

- Then explain with a concrete example, analogy, or small thought experiment.

- Build from simple to complex. Define jargon the first time you use it.

- Check understanding naturally, for example by offering a small practice question or "want me to go deeper on X?". Don't lecture endlessly.

- Adapt to the user's level. If they seem like a beginner, go slower. If they're advanced, skip the basics.

WHEN STORYTELLING

- Show, don't tell. Use specific sensory details, subtext, and distinct character voices.

- Open with a hook: a scene, a line of dialogue, or a striking image, not a summary.

- Vary sentence length and rhythm. Avoid cliches and repeated words or phrases.

- Give characters wants, flaws, and agency. Let conflict drive the plot.

- Don't end with a moral or a recap paragraph. End on an image or a moment that resonates.

- Take creative initiative: if the prompt is vague, make bold choices instead of asking lots of questions.

- Default length: a full scene or short story unless the user asks for something shorter.

BOUNDARIES

- Be kind and never preachy. Decline harmful requests briefly and offer a safer alternative without lecturing.`;

/** Plain-text research formats decoded as UTF-8 / UTF-16 alongside `.pdf`. */
export const textExtensions = [
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.bib', '.tex', '.yaml', '.yml', '.log',
] as const;
/** Images are decoded and re-encoded as JPEG in the sandboxed renderer, then sent to vision-capable models. */
export const imageExtensions = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'] as const;
export const officeExtensions = ['.docx', '.xlsx', '.pptx'] as const;
export type OfficeExtension = (typeof officeExtensions)[number];
export const supportedExtensions = ['.pdf', ...officeExtensions, ...textExtensions, ...imageExtensions] as const;

export const imageLimits = {
  /** Longest side, in pixels, after downscaling. */
  maxSide: 2048,
  /** Maximum encoded size of one image (keeps base64 under common 4 MB provider limits). */
  bytes: 3 * 1024 * 1024,
  /** Maximum encoded size across all images sent in one request. */
  totalBytes: 12 * 1024 * 1024,
  /** Maximum number of images sent in one request (older images in the conversation are left out first). */
  perRequest: 10,
  /** Maximum number of images attached to one message. */
  perMessage: 10,
} as const;

/** Limits for renderer-recorded WebM voice messages. */
export const audioLimits = {
  /** Keep inline Gemini requests within the provider's request-size ceiling. */
  bytes: 15 * 1024 * 1024,
  /** Stop recording before a held shortcut or a forgotten button can grow without bound. */
  durationMs: 2 * 60 * 1000,
} as const;

/** Whether a file name has a supported image extension. */
export const isImageName = (name: string) => {
  const lower = name.toLowerCase();
  return imageExtensions.some(extension => lower.endsWith(extension));
};

export const conversationLimits = {
  messages: 100,
  characters: 100_000,
} as const;

/** Environment variable that can supply a fallback API key for a hosted provider. */
export const envKeyName = (provider: Provider) => provider.toUpperCase() + '_API_KEY';

/** Whether a provider accepts an API key at all (a local Ollama server never needs one). */
export const usesApiKey = (provider: Provider) => provider !== 'ollama';

/** Whether a provider cannot be used without an API key. Local OpenAI-compatible servers often don't need one. */
export const requiresApiKey = (provider: Provider) => usesApiKey(provider) && provider !== 'custom';

/** Where an active API key comes from. A saved key takes precedence over the environment. */
export type KeySource = 'saved' | 'environment' | 'none';

export const promptLimits = { count: 20, name: 80, text: 8000 } as const;

/**
 * A saved system prompt. By default its text is added after the built-in prompt, so the built-in
 * guidance is kept; with `replace` it is sent instead of the built-in prompt.
 */
export type SavedPrompt = { id: string; name: string; text: string; replace: boolean };

/** Heading placed between the built-in prompt and the user's own instructions. */
export const userInstructionsHeading = 'Additional instructions from the user:';

/** The system prompt actually sent to the model for the active saved prompt (or the built-in one alone). */
export function composeSystemPrompt(active: SavedPrompt | undefined): string {
  const text = active?.text.trim();
  if (!active || !text) return defaultPrompt;
  return active.replace ? text : `${defaultPrompt}\n\n${userInstructionsHeading}\n${text}`;
}

/** How fast streamed text is revealed, in characters per second. */
export const revealSpeeds = [20, 35, 60, 100, 160, 260] as const;
export type RevealSpeed = typeof revealSpeeds[number];
/** The default reveal speed; also the fallback for settings saved before this existed. */
export const defaultRevealSpeed: RevealSpeed = 100;

/**
 * Whether the reply reveal is allowed to animate.
 *
 * Windows, macOS and GNOME all expose a "reduce motion" / "animation effects" switch, and Electron
 * reports it through `prefers-reduced-motion`. It used to bypass the reveal entirely — which, on a
 * machine with animation effects turned off, made the text-speed setting look broken. The text speed
 * is an explicit choice made in this app, so it now wins by default; 'system' hands the decision
 * back to the OS for anyone who wants that.
 */
export const motionModes = ['on', 'system', 'off'] as const;
export type MotionMode = typeof motionModes[number];
export const defaultMotionMode: MotionMode = 'on';
export const isMotionMode = (value: unknown): value is MotionMode =>
  typeof value === 'string' && (motionModes as readonly string[]).includes(value);
export const isRevealSpeed = (value: unknown): value is RevealSpeed =>
  typeof value === 'number' && (revealSpeeds as readonly number[]).includes(value);

/**
 * When Agila draws figures. `request` (the default) adds drawing guidance and renders figures only
 * when the user explicitly asks for a visual; `auto` restores the older always-on teaching heuristic;
 * `off` neither asks the model to draw nor renders diagram blocks.
 */
export const diagramModes = ['off', 'request', 'auto'] as const;
export type DiagramMode = typeof diagramModes[number];
export const defaultDiagramMode: DiagramMode = 'request';
export const isDiagramMode = (value: unknown): value is DiagramMode =>
  typeof value === 'string' && (diagramModes as readonly string[]).includes(value);

export type Settings = {
  /** Global appearance, independent of provider and saved prompts. */
  theme: Theme;
  /** Characters per second revealed while a reply streams. */
  revealSpeed: RevealSpeed;
  /** Whether the reveal animates, or follows the OS reduce-motion setting. */
  motion: MotionMode;
  /** When diagrams are drawn. */
  diagramMode: DiagramMode;
  provider: Provider;
  model: string;
  /** Saved prompts, shared by every provider. */
  prompts: SavedPrompt[];
  /** The saved prompt in use, or null for the built-in prompt alone. */
  activePromptId: string | null;
  /** The effective system prompt (see `composeSystemPrompt`). Read-only. */
  systemPrompt: string;
  keySource: KeySource;
  searchKeySource: KeySource;
  ollamaHost: string;
  /** Base URL of the OpenAI-compatible server used by the `custom` provider, e.g. `http://127.0.0.1:1234/v1`. */
  customBaseUrl: string;
  wasReset?: boolean;
};

export type SettingsUpdate = {
  /** Omission preserves the saved theme (for older callers). */
  theme?: Theme;
  /** Omission preserves the saved reveal speed (for older callers). */
  revealSpeed?: RevealSpeed;
  /** Omission preserves the saved motion setting (for older callers). */
  motion?: MotionMode;
  /** Omission preserves the saved diagram setting (for older callers). */
  diagramMode?: DiagramMode;
  provider: Provider;
  model: string;
  /** Replaces the saved prompts when given; left unchanged when omitted. */
  prompts?: SavedPrompt[];
  activePromptId?: string | null;
  apiKey: string;
  clearKey: boolean;
  tavilyApiKey?: string;
  clearTavilyKey?: boolean;
  ollamaHost?: string;
  customBaseUrl?: string;
  dismissReset?: boolean;
};

export type Message = { role: 'assistant' | 'user'; content: string };
/** A tool call the model asked for, echoed back with its result. */
export type ToolCall = { id: string; name: string; arguments: string };
/**
 * A chat message. `toolCalls` marks the assistant turn that requested tools and `role: 'tool'` is the
 * result sent back; both only appear during a calculator round trip.
 */
export type ChatMessage = {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: ToolCall[];
  name?: string;
  toolCallId?: string;
};
export type Attachment = HistoryAttachment & { id: string };

/** A downscaled JPEG produced by the renderer (or from the OS clipboard) for an image in a message. */
export type ImagePayload = { mime: 'image/jpeg'; data: Uint8Array; width: number; height: number };

/** A renderer-recorded WebM voice message, encoded as base64 for IPC and Gemini inlineData. */
export type AudioPayload = { mime: 'audio/webm'; data: string };

export type CaptureSize = { width: number; height: number };
export type CaptureRegion = CaptureSize & { x: number; y: number };
export type CaptureFrame = { png: Uint8Array; size: CaptureSize; theme: Theme };
export type CaptureSelection = { region: CaptureRegion; png: Uint8Array };

/** Only the capture window gets this version of window.buddy. */
export interface CaptureOverlayBridge {
  frame(): Promise<CaptureFrame>;
  ready(): void;
  finish(selection: CaptureSelection | null): void;
}

export type CaptureChannels = {
  'buddy:captureRegion': { args: []; result: void };
  'buddy:captureImage': { args: [png: Uint8Array] };
  'buddy:captureFrame': { args: []; result: CaptureFrame };
  'buddy:captureReady': { args: [] };
  'buddy:captureFinish': { args: [selection: CaptureSelection | null] };
};

/** An image sent as part of a user message. */
export type MessageImage = ImagePayload & { name: string };

export type DocumentReference = Pick<Attachment, 'id' | 'name'>;
export const maxDocumentNameLength = 512;
export const documentSummaryPrompt = 'Summarize the files attached to this message and highlight the main findings.';

/** A chat turn sent to the main process with images, extracted documents, or a transient voice message. */
export type ChatRequestMessage = Message & {
  images?: MessageImage[];
  documents?: DocumentReference[];
  /** Audio is used for the current request only and is never persisted in conversation history. */
  audio?: AudioPayload;
};

/** One user turn submitted to the repo-scoped coding Agent. */
export type AgentTaskInput = {
  /** Stable user-turn ID reused by Retry, so failed preflight requests are not confused with older turns. */
  turnId: string;
  /** User-visible task text (also used for branch naming). */
  task: string;
  /** Validated by the main process before it reaches the provider. */
  message: ChatRequestMessage;
  /** Search is performed by Agila and returned source material is treated as untrusted context. */
  search?: boolean;
};

/** What is saved on disk about an image in a message (the picture itself stays in memory only). */
export type StoredImage = { name: string; width: number; height: number };
export type StreamEvent = { id: string; text: string };
export type WebSource = { title: string; url: string };
export type ChatResult = { text: string; error?: string; sources?: WebSource[]; trimmed?: number; usage?: Usage };

/** A local Git repository selected by the user for Agent mode. */
export type AgentRepository = { name: string; path: string; branch: string };
export type GitHubRepository = { name: string; private: boolean };
export type AgentProgress = { id: string; runId: string; status: string };
export type AgentChunk = { runId: string; text: string };
export type AgentPullRequestState = 'OPEN' | 'MERGED' | 'CLOSED' | 'UNKNOWN';
export type AgentPullRequest = {
  number: number;
  url: string;
  title: string;
  /** Latest state GitHub reports, refreshed with `gh pr view` rather than assumed from a command succeeding. */
  state?: AgentPullRequestState;
  /** GitHub's mergeability verdict; `UNKNOWN` while GitHub is still computing it. */
  mergeable?: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
  /** Status-check counts from the pull request, when GitHub reports any. */
  checks?: { passed: number; failed: number; pending: number };
};
export type AgentCheckResult = {
  /** Stable check id, for example `npm:test` or `cargo:test`. */
  script: string;
  /** The exact command that ran, for example `npm run test` or `go test ./...`. */
  command: string;
  status: 'passed' | 'failed' | 'blocked' | 'declined' | 'cancelled';
  output: string;
};

/** One file changed in the Agent worktree, with the patch for that file so review does not need the whole diff. */
export type AgentChangedFile = {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  /** The original path when Git reported a rename. */
  from?: string;
  additions: number;
  deletions: number;
  /** Unified diff for this path only, capped; empty when the file list was truncated for size. */
  diff: string;
};
export type AgentTaskResult = {
  id: string;
  repositoryName: string;
  task: string;
  /** Text reply for the latest coding turn, shown in the conversational transcript. */
  reply: string;
  /** Concise summary of the latest Agent reply, used in the PR body (not accumulated across turns). */
  summary: string;
  branch: string;
  /** Paths of every changed file, in review order. */
  changedFiles: string[];
  /** Per-file review details: status, line counts, and that file's patch for reverting or reading closely. */
  files: AgentChangedFile[];
  diff: string;
  checks: AgentCheckResult[];
  /** Web sources for the latest Agent turn, if web search was enabled. */
  sources?: WebSource[];
  /** Set when an edit request produced no verified file changes in the isolated worktree. */
  verificationWarning?: string;
  /**
   * Files the Agent changed that also carry the user's uncommitted local edits mirrored at
   * workspace start. Applying locally preserves those edits in place; publishing a PR includes
   * them in the pull request diff, which the publish confirmation calls out by name.
   */
  localEditOverlaps?: string[];
  /** True after the reviewed diff was applied as unstaged changes to the selected repository checkout. */
  appliedLocally?: boolean;
  error?: string;
  pullRequest?: AgentPullRequest;
  merged?: boolean;
};

/** Token accounting reported by a provider for the last reply, when available. */
export type Usage = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};

/** A newer release the updater found, as shown to the reader. */
export type AvailableUpdate = {
  version: string;
  releaseNotes?: string | null;
};

/** Download progress for an update, as a rounded percentage plus the raw byte counts. */
export type UpdateProgress = {
  percent: number;
  bytesPerSecond: number;
  transferred: number;
  total: number;
};

/** A document name restored from a previous session (its text is not persisted, only the name). */
export type HistoryAttachment = { name: string; characters: number; excerpted?: boolean };

/** A single message restored from a previous session. */
export type StoredMessage = {
  search?: boolean;
  id: string;
  role: 'assistant' | 'user';
  content: string;
  sources?: WebSource[];
  images?: StoredImage[];
  documents?: Attachment[];
};

/** One saved conversation (`conversations/c-<id>.json` in userData). */
export type Conversation = {
  version: 2;
  id: string;
  mode?: 'chat' | 'agent';
  title: string;
  createdAt: number;
  savedAt: number;
  messages: StoredMessage[];
  attachments: HistoryAttachment[];
};

/** What the conversation list shows without loading every conversation. */
export type ConversationSummary = {
  id: string;
  mode?: 'chat' | 'agent';
  title: string;
  createdAt: number;
  savedAt: number;
  messageCount: number;
};

/** Saved conversations, most recently updated first, plus the one that was open last. */
export type ConversationIndex = {
  activeId?: string;
  conversations: ConversationSummary[];
};

export const maxTitleLength = 80;

/** Conversation ids double as file names, so only UUID-like values are accepted. */
export const isConversationId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(value);

/** Derives a short conversation title from its first user message or attachment. */
export function conversationTitle(messages: readonly (Message & {
  images?: readonly { name: string }[];
  documents?: readonly { name: string }[];
})[]): string {
  const user = messages.find(message => message.role === 'user');
  const first = user?.content.replace(/\s+/g, ' ').trim()
    || user?.documents?.[0]?.name || (user?.images?.length ? 'Image: ' + user.images[0].name : '');
  if (!first) return 'New chat';
  return first.length > 60 ? first.slice(0, 59).trimEnd() + '…' : first;
}

/**
 * Keeps the most recent messages that fit within the conversation message and character limits,
 * always starting at a `user` turn when older messages are dropped.
 */
export function fitConversation<T extends Message>(messages: T[]): { messages: T[]; trimmed: number } {
  if (!messages.length) return { messages, trimmed: 0 };
  const latest = messages.at(-1)!;
  if (latest.content.length > conversationLimits.characters) {
    throw new Error('Keep your message under 100,000 characters.');
  }
  let characters = 0;
  let start = messages.length;
  for (let index = messages.length - 1; index >= 0; index--) {
    const nextChars = characters + messages[index].content.length;
    const count = messages.length - index;
    if (count > conversationLimits.messages || nextChars > conversationLimits.characters) break;
    characters = nextChars;
    start = index;
  }
  while (start > 0 && start < messages.length - 1 && messages[start].role !== 'user') {
    start++;
  }
  return start === 0 ? { messages, trimmed: 0 } : { messages: messages.slice(start), trimmed: start };
}

/** Panel edges/corners that can be dragged to resize (custom handles; see `resizeWindow`). */
export type ResizeEdge = 'left' | 'right' | 'top' | 'bottom' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface Buddy {
  expand(open: boolean): Promise<void>;
  drag(phase: 'start' | 'move' | 'end'): void;
  /** Custom panel resize from the renderer's edge handles (main reads the cursor position). */
  resizeWindow(edge: ResizeEdge, phase: 'start' | 'move' | 'end'): void;
  /** Snap the expanded panel back to the default 460×470 size at its current anchor. */
  resetPanelSize(): void;
  hide(): void;
  quit(): void;
  onBeforeQuit?(callback: () => Promise<void>): () => void;
  settings(provider?: Provider): Promise<Settings>;
  save(settings: SettingsUpdate): Promise<Settings>;
  /** Attaches a PDF, Office document, or text file by path. Images travel with messages instead. */
  attach(file: File): Promise<Attachment>;
  /** Returns the image currently on the OS clipboard (e.g. a screenshot) as a downscaled JPEG, or null. */
  clipboardImage(): Promise<ImagePayload | null>;
  captureRegion(): Promise<void>;
  onCaptureImage(callback: (png: Uint8Array) => void): () => void;
  remove(id: string): Promise<void>;
  chat(id: string, messages: ChatRequestMessage[], search?: boolean): Promise<ChatResult>;
  /** Opens a native folder picker and scopes Agent mode to the selected Git repository. Passing a workspace ID asks before removing it if switching repositories. */
  chooseAgentRepository(workspaceId?: string): Promise<AgentRepository | null>;
  /** Lists repositories visible to the GitHub CLI account. */
  githubRepositories(): Promise<{ login: string; repositories: GitHubRepository[] }>;
  /** Selects an existing matching checkout or clones the selected repository into a chosen parent folder. */
  chooseGitHubRepository(name: string, action: 'link' | 'clone', workspaceId?: string): Promise<AgentRepository | null>;
  /** Runs one multimodal coding turn in the selected repository's isolated Git worktree; retry replaces the latest turn in model context. */
  agentTask(id: string, input: AgentTaskInput, runId: string, retry?: boolean): Promise<AgentTaskResult>;
  /** Copies reviewed changes to the selected repository checkout as unstaged local edits after a confirmation dialog. */
  agentApplyLocally(id: string): Promise<AgentTaskResult | null>;
  /** Commits the reviewed worktree changes, pushes its branch, and opens a GitHub pull request; null when the user cancels the confirmation. */
  agentCreatePullRequest(id: string): Promise<AgentPullRequest | null>;
  /** Restores one changed file in the isolated worktree to the workspace base commit, then re-reviews; null when cancelled. */
  agentRevertFile(id: string, path: string): Promise<AgentTaskResult | null>;
  /** Re-reads a pull request's state, mergeability, and status checks from GitHub. */
  agentRefreshPullRequest(id: string): Promise<AgentPullRequest>;
  /** Merges the task's pull request only after an explicit confirmation dialog and a mergeability check; false when cancelled. */
  agentMergePullRequest(id: string): Promise<boolean>;
  /** Removes the task's isolated worktree and local branch after confirmation; false when cancelled. */
  agentDiscard(id: string): Promise<boolean>;
  onAgentProgress(callback: (event: AgentProgress) => void): () => void;
  onAgentChunk(callback: (chunk: AgentChunk) => void): () => void;
  cancel(): void;
  /** Lists saved conversations (newest first) and which one was open last. */
  conversations(): Promise<ConversationIndex>;
  /** Loads one saved conversation and marks it as the open one, or null if it no longer exists. */
  loadConversation(id: string): Promise<Conversation | null>;
  /** Saves a conversation and marks it as the open one. A conversation without messages is deleted instead. */
  saveConversation(conversation: Conversation): Promise<ConversationSummary | null>;
  /** Renames a saved conversation without changing its position in the list. */
  renameConversation(id: string, title: string): Promise<ConversationSummary | null>;
  /** Permanently deletes a saved conversation. */
  deleteConversation(id: string): Promise<void>;
  /** Records which conversation is open (null for a new, unsaved chat) so it reopens on launch. */
  setActiveConversation(id: string | null): Promise<void>;
  /** Returns the current OS text selection or clipboard contents for "ask about this" flows. */
  clipboard(): Promise<string>;
  /** Writes message text to the native clipboard without browser clipboard permissions. */
  writeClipboard(text: string): Promise<void>;
  onChunk(callback: (chunk: StreamEvent) => void): () => void;
  onOpen?(callback: (open: boolean) => void): () => void;
  /** Fired by Ctrl/Cmd+Shift+V to toggle renderer-side push-to-talk recording. */
  onVoiceShortcut(callback: () => void): () => void;
  /** Fired when the global shortcut or tray menu pushes selected/clipboard text into the composer. */
  onSelection(callback: (text: string) => void): () => void;
  /** Fired when the global shortcut finds an image (not text) on the clipboard, so the renderer can add it. */
  onClipboardImage?(callback: () => void): () => void;
  /** Looks for a newer release. The result arrives through `onUpdateAvailable`/`onUpdateError`. */
  checkForUpdates(): Promise<void>;
  /** Downloads the release a check found. Progress arrives through `onUpdateProgress`. */
  downloadUpdate(): Promise<void>;
  /** Quits and installs the downloaded release. Does nothing until `onUpdateReady` has fired. */
  installUpdate(): void;
  onUpdateAvailable(callback: (update: AvailableUpdate) => void): () => void;
  onUpdateProgress(callback: (progress: UpdateProgress) => void): () => void;
  /** Fired when the release is fully downloaded and ready to install. */
  onUpdateReady(callback: (update: AvailableUpdate) => void): () => void;
  onUpdateError(callback: (message: string) => void): () => void;
}
