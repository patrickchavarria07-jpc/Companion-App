# Architecture

Agila (Always-on Guide, Insight & Logical Assistant, formerly Research Buddy) is an Electron app with three kinds of processes and one shared type module. User-facing names come from `appName` and `appTagline` in `shared/protocol.ts`. Internal identifiers such as `window.buddy`, the `Buddy` type, and the `buddy:*` IPC channels keep their original names.

```
┌──────────────────────────── main process (electron/main.ts) ─────────────────────────────┐
│ window + tray + hotkey · IPC handlers · settings.ts · chat.ts · provider.ts · attachments│
│                    │                                        │                             │
│        utilityProcess.fork (per PDF)               fetch (streaming)                      │
│                    ▼                                        ▼                             │
│    pdf-worker.ts → pdf.ts (pdf.js)  Gemini · Groq · OpenRouter · Ollama · Custom · Tavily │
└──────────────────────────────────────▲───────────────────────────────────────────────────┘
                                       │ IPC (contextBridge, validated in main)
┌──────────────── renderer (sandboxed, src/) ─────────────────┐
│ preload.ts exposes window.buddy → React UI (App, Settings)  │
└──────────────────────────────────────────────────────────────┘
```

| Path | Responsibility |
|---|---|
| `electron/main.ts` | Creates the frameless always-on-top window, system tray, global summon and push-to-talk shortcuts; positions and drags the window across displays; grants audio-only microphone access to the trusted main frame; registers IPC handlers; owns attachments and active stream/extraction controllers. |
| `electron/preload.ts` | Exposes the `window.buddy` API (typed by `Buddy` in `shared/protocol.ts`) to the sandboxed renderer. |
| `electron/capture.ts`, `electron/capture-preload.ts`, `src/capture.ts` | Eagle Eye freezes the display under the cursor and opens a sandboxed selection window with its own bridge. The selected PNG passes through main to the composer, which encodes it through the shared JPEG pipeline. |
| `electron/validation.ts` | Limits, validation, prefix-stable attachment formatting, and smart query-relevant document excerpting. |
| `electron/chat.ts` | Prepares validated chat requests: sliding-window conversation trimming, document injection, contextual web search queries, and 1-indexed web citations. |
| `electron/attachments.ts` | In-memory attachment store for document text: canonical path deduplication, unique names, count and character limits. |
| `src/image.ts`, `shared/images.ts` | Message images: the sandboxed renderer decodes dropped/pasted images (`createImageBitmap` + canvas) and re-encodes a downscaled JPEG (`fitJpeg`, ≤ 2048 px / 3 MB), shown via `blob:` thumbnails. `selectRecentImages` picks the newest images that fit the per-request limits (10 images / 12 MB). OS clipboard screenshots are downscaled in main with `nativeImage`. |
| `electron/documents.ts` | Reads plain-text research files as UTF-8/UTF-16 and dispatches PDF and Office attachments to their readers. |
| `electron/document-process.ts` | Runs PDF and Office readers in short-lived utility processes killed on completion, abort, or a 60 s timeout. |
| `electron/pdf-process.ts`, `pdf-worker.ts`, `pdf.ts` | Parse PDFs with `pdf.js`, packed CMaps, and span-gap reconstruction. |
| `electron/office-worker.ts`, `office.ts` | Extract readable Word, Excel, and PowerPoint content from bounded Office XML parts. Package relationships resolve to entries in the attached file. |
| `electron/provider.ts`, `stream.ts` | Build provider requests (including Gemini's native `audio/webm` inlineData and any OpenAI-compatible base URL via `customEndpoint`), stream bounded SSE/NDJSON replies, unwrap array/object errors, map status codes, and enforce a two-minute idle timeout. |
| `electron/agent.ts` | Agent mode: resolves the selected checkout, runs every editing task in an isolated `git worktree`, enforces the file/exec tool surface, prepares the review, and applies or publishes the reviewed diff. Described in [Agent mode](#agent-mode). |
| `electron/github.ts` | GitHub CLI helpers shared by the repository picker and Agent publishing: remote detection and `gh` invocation without interactive prompts. |
| `electron/web-search.ts` | Queries Tavily with bounded excerpts, contextualizing short follow-ups and condensing >400-char prompts. |
| `electron/settings.ts` | Serialized atomic reads/writes of `settings.json` in userData, encrypting provider and Tavily API keys with `safeStorage` and surfacing recovery notices when corrupt files are reset. Saved system prompts (`SavedPrompt`, global across providers, ≤ 20) are validated here. `composeSystemPrompt` (shared) builds the effective prompt: the built-in `defaultPrompt` followed by the active prompt's text, or that text alone when `replace` is set. Legacy per-provider `systemPrompt` values are migrated once to `replace` prompts. |
| `electron/conversations.ts` | Conversation store in `userData/conversations/`: one `c-<id>.json` per conversation plus an `index.json` of summaries (rebuilt from the files if missing or corrupt). Serialized atomic writes, untrusted-JSON normalization, id validation (ids are file names), and one-time migration of the legacy single `history.json`. Attachment *text* is intentionally not persisted (it stays in memory only, like the security model assumes); only message text, attachment names, and image names and sizes survive a restart. Image pixels are never written to disk. |
| `electron/rename.ts` | `migrateUserData` runs before the app is ready. It moves `<appData>/Research Buddy` to `<appData>/Agila`, or copies just the app's files (settings, chats, window state, and the `Local State` key file that unlocks saved keys on Windows) when the old folder is locked. It never overwrites existing data and never throws. `build.appId` is unchanged, so installers upgrade in place. |
| `electron/window-state.ts`, `icon.ts` | Computes clamped window/anchor bounds, persists widget position, and renders the RGBA PNG icon. |
| `src/App.tsx` | Composes the panel: view switching (chat / chats / settings), the Escape key, quit confirmation, and wiring between hooks and components. |
| `src/hooks/` | State and side effects: `useChat` (messages, streaming, Send/Retry/Edit through one `runTurn`), `useConversations` (restore on launch, debounced autosave with flush-before-switch, open/rename/delete), `useAttachments` (extraction and cancel), `useActivity` (shared busy lock, status, error), `useAutoScroll`, `useWindowDrag`. |
| `src/components/` | Presentational pieces: `Widget` (collapsed bot), `Header`, `MessageList` (message tools and inline edit), `Composer` (footer), `ConversationList` (Chats view). `Drawing.tsx` composes diagram rendering; `Plot.tsx` and `Flowchart.tsx` handle those diagram types, with frame sizes in `drawing-layout.ts`. `SettingsView.tsx` is the settings form, `Markdown.tsx` memoized Markdown + inline citation linker, and `format.ts` holds formatting helpers. |
| `shared/protocol.ts` | Types, supported extensions, conversation fitting, and constants shared across the IPC boundary. |

## IPC channels

Handlers accept calls only from the relevant window's main frame and treat every argument as untrusted. The chat and capture windows have separate IPC permissions.

| Channel | Kind | Arguments → result |
|---|---|---|
| `buddy:expand` | invoke | `open: boolean` → resizes between widget and panel |
| `buddy:drag` | send | `'start' \| 'move' \| 'end'`; the main process reads the cursor position itself and clamps final bounds to the display work area |
| `buddy:hide` | send | — hides the floating window to the system tray without clearing session state |
| `buddy:quit` | send | — |
| `buddy:settings` | invoke | `provider?` → `Settings` (the saved profile for that provider, plus search/Ollama settings and reset flag) |
| `buddy:save` | invoke | `SettingsUpdate` → `Settings` |
| `buddy:attach` | invoke | absolute document path (from `webUtils.getPathForFile`) → `Attachment`. Images never go through here; they travel with the chat message |
| `buddy:clipboardImage` | invoke | — → `ImagePayload \| null`: the image on the OS clipboard (e.g. a screenshot), downscaled to a JPEG for the renderer to add to the next message |
| `buddy:captureRegion` | invoke | — starts Eagle Eye from the composer |
| `buddy:captureFrame`, `buddy:captureReady`, `buddy:captureFinish` | overlay → main | Fetches the frozen PNG, signals that the overlay is ready to show, and submits validated crop bounds with PNG bytes or cancels |
| `buddy:captureImage` | main → renderer | PNG crop bytes for the composer to encode and attach |
| `buddy:remove` | invoke | attachment name |
| `buddy:chat` | invoke | `id, ChatRequestMessage[], search?` → `ChatResult` (`{ text, error?, sources?, trimmed?, usage? }`) when the reply ends |
| `buddy:cancel` | send | aborts the active reply stream or in-flight document extraction |
| `buddy:conversations` | invoke | — → `ConversationIndex` (summaries newest first, plus the `activeId` open last) |
| `buddy:loadConversation` | invoke | `id` → `Conversation \| null`, and marks it as open |
| `buddy:saveConversation` | invoke | `Conversation` → `ConversationSummary \| null`; stamps `savedAt` and marks it as open; a conversation without messages is deleted instead |
| `buddy:renameConversation` | invoke | `id, title` → `ConversationSummary \| null` without reordering the list |
| `buddy:deleteConversation` | invoke | `id` — permanently deletes a conversation |
| `buddy:setActiveConversation` | invoke | `id \| null` — records the open conversation (null for an unsaved new chat) |
| `buddy:clipboard` | invoke | — → the OS text selection or clipboard contents, for "ask about this" flows |
| `buddy:chunk` | main → renderer | `{ id, text }` for each streamed piece of the reply |
| `buddy:selection` | main → renderer | `text` when the global shortcut or tray menu pushes selected/clipboard text into the composer |
| `buddy:clipboardImage` | main → renderer | — when the global shortcut finds an image (no text) on the clipboard; the renderer then invokes `buddy:clipboardImage` to fetch it |
| `buddy:open` | main → renderer | `open: boolean` when the tray menu or global shortcut expands or collapses the window |
| `buddy:voiceShortcut` | main → renderer | — toggles push-to-talk; the renderer records audio and sends it through `buddy:chat` |
| `buddy:chooseAgentRepository`, `buddy:chooseGitHubRepository` | invoke | workspace id → `AgentRepository \| null`; opening a folder (or linking/cloning a repository) scopes Agent mode and asks before discarding an existing workspace |
| `buddy:agentTask` | invoke | task id, `AgentTaskInput`, run id, `retry?` → `AgentTaskResult`; the only channel that writes files, and only inside the workspace worktree |
| `buddy:agentApplyLocally` | invoke | task id → `AgentTaskResult \| null` after a confirmation dialog; copies the reviewed patch into the checkout as unstaged edits |
| `buddy:agentRevertFile` | invoke | task id, path → `AgentTaskResult`; restores one file in the worktree from the base commit |
| `buddy:agentCreatePullRequest`, `buddy:agentRefreshPullRequest`, `buddy:agentMergePullRequest` | invoke | task id → `AgentPullRequest` / updated `AgentPullRequest` / merged state; publishing and merging each show a dialog first |
| `buddy:agentDiscard` | invoke | task id → removes the worktree and its `agila/…` branch |
| `buddy:agentProgress`, `buddy:agentChunk` | main → renderer | progress text and streamed reply text for the active run id |

## Chat flow

1. The renderer fits the conversation within context limits (`fitConversation`) and sends it with a fresh request id. `prepareChat` validates and fits it again in the main process.
2. When total attached text fits within 60,000 characters, it is placed on the first user message so follow-up turns share an identical prefix (preserving local Ollama KV caches and hosted prompt caches). When attached documents exceed 60,000 characters (up to 300,000 per document / 600,000 total), `excerptDocument` selects up to 60,000 characters of the most query-relevant pages/sections in document order.
3. If web search is requested, `buildSearchQuery` constructs a `<= 400`-character Tavily query and adds 1-indexed excerpts (`id: 1..5`) to the latest turn.
4. Images ride on the user turn they were sent with (`ChatRequestMessage.images`). The renderer sends only the most recent ones within the per-request limits and notes any that were left out in text. Main re-validates every payload (`validateMessageImages`: JPEG magic bytes, dimensions, user turns only, ≤ 10 per message and per request, ≤ 12 MB total) and forwards them as labelled `image_url` parts (OpenAI format), `inlineData` parts (Gemini), or an `images` array (Ollama, whose `num_ctx` estimate budgets each image). A 400/404/415/422 or image-related error on a request with images gets a "choose a vision-capable model" hint.
5. Push-to-talk records WebM in the sandboxed renderer (at most two minutes/15 MiB). The base64 payload is size- and signature-validated in main, sent only with the latest user turn as Gemini `inlineData`, and never persisted; audio requests use low thinking and a 512-token reply cap, with voice-specific guidance when Gemini times out, returns no text, or rejects the audio.
6. `streamReply` builds the provider request, streams the reply, and forwards each piece as `buddy:chunk` (batched per animation frame in the renderer).
7. The handler resolves with the full text, plus an `error` if the reply failed, was cut off, or was blocked. Partial text is kept.

## Agent mode

Agent mode is a separate surface from chat: the model gets a small file/exec tool surface scoped to one
Git repository, and every state change is reviewed by the user before it leaves the app.

**Workspace lifecycle.** `buddy:agentTask` resolves the selected folder to its Git root
(`resolveAgentRepository`) and records the branch and `HEAD` as the workspace base. A clean checkout gets
`git worktree add -b agila/<slug>-<id8> <userData>/agent-workspaces/<id> <base>`, so the model reads and
writes a real checkout that shares the repository's object database but is not the user's checkout. A
checkout with uncommitted changes is inspected **read-only** instead: the workspace points at the checkout
and only reading tools are offered. Each workspace writes a `{repository, worktree, branch}` record beside
the worktree so `pruneStaleWorkspaces` (called at startup) can remove worktrees and `agila/…` branches left
by a previous run; records are validated before anything is deleted.

**Tool surface.** `list_files` and `read_file` read one path, `read_files` reads up to eight paths with a
combined size cap, and `search_files` matches a literal string across the files Git would show (line
numbers, 40 matches by default, bounded file count and bytes). `write_file` and `delete_file` write inside
the worktree. `git_status`, `git_log`, and `git_diff` read history and pending changes. `run_project_check`
runs one allowlisted check from `approvedChecks` — npm (`test`, `typecheck`, `lint`, `build`), cargo
(`test`, `check`, `clippy`), go (`test`, `build`, `vet`), Python (`pytest`), or Deno (`check`, `test`,
`lint`) — after a per-run approval dialog. The model picks a check id and never an argv; the dialog names
everything else the command will execute (npm `pre`/`post` hooks, `build.rs`/proc macros, `conftest.py`),
and a repository without the check's marker files is refused with the list of checks that do apply.
Paths are repository-relative, canonicalised, and confined to the workspace; `.git`, dependency, build and
cache directories are excluded, as are known secret filenames and anything `.gitignore` excludes but Git
does not track. Writes are re-read and compared before they count as done. The loop is bounded (12 rounds,
24 tool calls) and abortable. Before each turn the Agent is also given the repository's convention files
(`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, `.github/copilot-instructions.md`, capped and truncated) as
untrusted project data, and the list of project checks this repository actually offers.

**Review.** `refreshReview` seeds a scratch index (`GIT_INDEX_FILE`) from the base commit, lists changed
paths with `git status --porcelain=v1 -z` (verbatim filenames, no C-quoting), and takes both a combined
patch and one `git diff` per file. Every diff is taken **against the base commit**, not the index: the
scratch index records intent-to-add, which also stages deletions, so an index diff would silently drop
them. Each `AgentChangedFile` carries its status, line counts, and patch, which the review panel shows
per file with a revert action. Reverting restores one path from the base commit (or deletes a file the
Agent created) inside the worktree only.

**Apply and publish.** "Apply changes locally" checks that the checkout is still at the workspace base
commit and still clean in the paths the review covers (the same `reviewPathspec`, so a local edit inside a
generated directory neither creates nor blocks an applyable workspace), drops the patch chunks for
sensitive or generated paths so only reviewed content is copied, checks the patch with `git apply --check`,
refuses symlink-creating patches, then applies it as unstaged edits. When chunks were dropped the result
carries a warning saying so. "Create PR" checks the GitHub remote and `gh` login, commits inside the
worktree (generated directories excluded from staging), pushes only `agila/…`, and runs
`gh pr create --head <agent branch> --base <user branch>`. It then re-reads the pull request with
`gh pr view` for `state`, `mergeable`, and the status-check rollup. Merging re-reads that state first and
refuses on a closed, conflicting, or red pull request; after `gh pr merge --squash` it confirms the merge
with GitHub instead of assuming it landed.

**Data leaving the machine.** Repository snippets returned by tools, and the output of an approved check,
travel to the user's configured model provider. Nothing is uploaded by the tools themselves, and no
network request is made on the model's behalf.

## Security model

- The renderer is sandboxed, context-isolated, and has no Node access. It can't navigate or open windows. Electron grants audio-only microphone permission to the trusted main frame; the CSP allows only the app's own scripts.
- Links in replies (including inline `[1]` web citations) open in the system browser, and only for `http`, `https`, and `mailto` URLs (`isExternalUrl`). Raw HTML in replies is shown as text, and images are shown as links.
- Untrusted images are decoded only in sandboxed renderers. Eagle Eye validates the crop bounds and PNG header in main before delivering the bytes to the composer. Chat requests accept size-limited JPEGs, and re-encoding strips EXIF metadata before anything reaches a provider. The CSP allows `img-src 'self' blob:` for local thumbnails and the frozen screen frame. Saved conversations store image names and sizes, never pixels or raw voice recordings.
- PDF and Office parsing run outside the main process (`pdfjs-dist` is unpacked from ASAR for utility process execution). Extracted document text is labelled as source material in the message it is attached to. Web search results receive explicit untrusted-source and citation guidance at request time.
- When the window reloads or the renderer crashes, attachments are cleared and active streams/extractions are aborted. That way the main process never holds documents the UI no longer shows.
- Provider and Tavily API keys saved in Settings are stored encrypted with `safeStorage`. Packaged builds disable Electron's `RunAsNode`, `NODE_OPTIONS`, and inspector fuses.

## Testing

Logic lives in modules that don't import Electron (`chat.ts`, `provider.ts`, `validation.ts`, `documents.ts`, `pdf.ts`, `web-search.ts`, `window-state.ts`, `icon.ts`), while `settings.ts`, `conversations.ts`, and `pdf-process.ts` run against mocked `electron` modules and `src/` runs against `happy-dom` in Vitest (`tests/`). Agent mode is covered end to end in
`tests/agent.test.ts`, which builds real repositories (including a bare `origin` and a stub `gh`) to assert
worktree isolation, per-file review and revert, prune-on-restart, and the apply/publish refusals.

### Calculator round trips

Provider requests ask the model to batch independent calculator calls and reuse prior results. The loop allows three normal tool rounds, followed by a no-tool finalization request with an explicit instruction to use verified results and disclose missing calculations. If a provider nevertheless emits calculator calls, up to two additional recovery rounds are processed, with a total cap of 16 calls. After the cap, Agila reports that the answer is incomplete rather than inventing one. Gemini function-call parts and thought signatures are preserved for every continuation. Finalization prose is buffered until the provider stops requesting tools, preventing provisional text from being presented twice; provider errors can still surface partial text. These safeguards cannot guarantee a model will obey the instruction or that its final reasoning is correct.
