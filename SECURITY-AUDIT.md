# Security audit — Agila (Companion-App)

**Date:** 2026-12-27 · **Scope:** `electron/` (main process, IPC, providers, Agent mode, document
parsers, updater), `src/` (renderer), `shared/`, build/release configuration (`package.json`,
`.github/workflows/`). **Method:** manual source review of the full tree, plus the existing test
suite. No live exploitation was attempted against a running instance; findings below are code-level
and were reproduced through the unit-test harness (`tests/agent.test.ts`) where noted.

**Overall:** the baseline hardening is unusually good for an Electron app (see
[What was already strong](#what-was-already-strong)). The serious problems were concentrated in
**Agent mode**, where attacks that steer the model — malicious repository files/comments, attached
documents or images, web-search results, a compromised provider endpoint — could turn into writes
to the user's real files. Those are fixed in this branch. Residual risks that need product or
release-process decisions are listed at the end.

---

## Critical / high findings (fixed in this branch)

### 1. 🔴 Agent edits landed directly in the selected checkout — the claimed isolated worktree was never created

`AgentWorkspaceManager.runTask` set `workspace.path = <selected repo root>` unconditionally, and the
`readOnlySnapshot` / isolated-worktree code paths elsewhere in the file were dead code. Despite the
UI and README promising *"Agent changes stay in a separate Git worktree until you review them"*:

- a prompt-injected model could `write_file` / `delete_file` **any non-sensitive file in the real
  checkout immediately**, overwriting uncommitted work, with no review step before the write;
- `refreshReview` ran `git add -N -- .` **in the user's checkout**, mutating their index;
- the "Apply changes locally" button was a no-op that just flipped a flag;
- "Discard workspace" could not undo anything, because there was no worktree to discard.

**Fix (`electron/agent.ts`):** workspace creation now checks `git status`:

- **clean checkout** → creates a real `git worktree` on a fresh `agila/agent-<uuid>` branch under
  `userData/agent-workspaces/`; all tool edits happen there;
- **dirty checkout** → `readOnlySnapshot`: only `list_files`/`read_file` are offered, and the
  tool executor independently rejects writes/deletes/scripts. The user commits or stashes and
  starts a fresh workspace to regain editing, matching the README.

Tests that codified the direct-edit behaviour were rewritten to assert isolation (checkout
untouched until apply, dirty checkout read-only) — `tests/agent.test.ts`.

### 2. 🔴 "Create PR" pushed the user's current branch and swept up their uncommitted files

In direct-edit mode `workspace.branch` was the user's current branch, so
`createPullRequest` ran `git add -A` (committing **the user's own pre-existing uncommitted and
untracked files**, subject only to the small sensitive-path blocklist) and
`git push --set-upstream origin <current branch>` — publishing to the remote *before* `gh pr create`
even ran. On `main`, that is a direct push to `main` under a UI label that says a separate branch/PR.

**Fix:** publishing is now refused unless the workspace is an isolated worktree on an
`agila/agent-…` branch (defense in depth in `agent.ts`), and the confirmation dialog lists the
files that will be committed (see also #3). `applyChangesLocally` likewise no longer treats a
non-isolated workspace as "already applied", and `createPullRequest`/`applyChangesLocally` re-check
sensitive paths against the final staged set.

### 3. 🟠 Permission dialogs hid material facts the user was approving

- **npm checks:** the approval dialog said only *"run `npm run test`"* — not what the script
  **does**. A hostile `package.json` (`"test": "curl … | sh"`, credential harvesting, reading
  `~/.ssh`, …) looks identical to a real test. The user click was the only control.
  **Fix:** the dialog now prints the exact script body (first 500 chars) and tells the user to
  approve only that exact command.
- **Apply / Create PR:** dialogs showed a file *count* (or, for PRs, just the branch name).
  **Fix:** both now list the changed files (up to 25, with a "+N more" tail), and warn when the
  diff exceeds the in-app preview (see residual risk R2).

### 4. 🟠 Sensitive-file blocklist had exploitable gaps

`sensitivePath()` (used to bound Agent reads/writes *and* to gate apply/publish) missed common
credential stores. A model (or injected content) could read — and then send to the configured
provider — or publish in a PR: `.git-credentials`, `id_ecdsa`, `id_dsa`, `.envrc` (often holds
exported secrets), `.pypirc`, `.curlrc`, anything under `.kube/`, `.docker/config.json`, and
`*.ppk` / `*.kdbx` key databases. **Fix:** all added to the blocklist in `electron/agent.ts`.

### 5. 🟡 IPC trust check verified the frame identity but not its origin

`trusted()` in `electron/main.ts` (and the equivalent in `capture.ts`) checked that IPC came from
the main frame of the app window, but not *which page* that frame was showing. Anything that ever
landed in the main frame — a stray navigation, a future embedding bug, a dev-server substitute —
would inherit the full preload bridge (settings save, Agent tasks, clipboard, updater install…).
The microphone permission handler already pinned the URL; IPC now does too:

- `trustedAppUrl()` — packaged: `file:` only; dev: exactly `http://127.0.0.1:5173`.
- Main window also gained a `will-redirect` deny (capture already had one).
- Packaged builds now refuse DevTools (`devtools-opened` closes it; `F12` / `Ctrl+Shift+I/J/C`
  swallowed in `before-input-event` in main and capture windows). Without a menu the shortcuts
  still worked, and a debugger inherits the bridge.

### 6. 🟡 Git child processes inherited `GIT_*` redirection variables and repo-controlled fsmonitor

`AgentWorkspaceManager.git`, `github.ts`, and the repository-resolution lookups passed the app's
full environment to `git`/`gh`. Launching Agila from a hook or script with `GIT_DIR`,
`GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_CONFIG_COUNT`, … set would silently redirect Agent Git
operations to a different repository/index/config. Separately, the read-only lookups
(`rev-parse`, `branch`, `remote get-url`) ran without disabling `core.fsmonitor`, which a
repository's local config can point at an arbitrary command.

**Fix:** `agentGitEnvironment()` strips all repo-redirecting `GIT_*` variables (and
`GIT_CONFIG_KEY_*/VALUE_*`) for Agent Git calls; `github.ts` does the same; all three lookup
sites pass `-c core.fsmonitor=false`. (Agent Git already disabled hooks via an empty
`core.hooksPath` and set `GIT_LFS_SKIP_SMUDGE=1`/no external diff/textconv.)

### 7. 🟡 Office parser memory bound trusted the ZIP header

`electron/office.ts` capped XML at 16 MB per part / 32 MB total based on each entry's *declared*
uncompressed size, then accumulated the inflated stream without counting actual bytes. A forged
header could expand far beyond the cap in the utility process's memory (a 20 MB upload is enough
for a serious decompression bomb) before the 60 s watchdog fired.
**Fix:** bytes are counted as they stream out of the inflater and the cap is enforced on actual
output. (PDF text extraction has the analogous residual inside pdf.js — see R5.)

### 8. 🟢 `delete_file` on a symlink deleted its target, not the link

`resolveExistingFile` returns the canonical (realpath) path, and `delete_file` unlinked that —
so asking to delete a repository symlink destroyed the file it pointed at (inside the repo) and
left the link dangling. **Fix:** deletion unlinks the repository-relative path itself.

### 9. 🟢 Vulnerable `semver` (ReDoS) in production dependencies

`electron-updater` bundled `semver@7.7.4`, in the range affected by GHSA-rfgr-cjwv-66j6 upstream
of the auto-updater's version parsing. **Fix:** targeted npm `overrides` pin
(`electron-updater → semver ^7.8.6`) in `package.json`/`package-lock.json`;
`npm audit --omit=dev` is now clean. (Dev-tree audit findings remain; CI gates production at
`--audit-level=high`.)

---

## Findings checked and found OK

- **Electron posture:** sandboxed renderer, `contextIsolation`, no `nodeIntegration`, navigation
  and window-open denied, external links restricted to `http/https/mailto` with credential-bearing
  URLs rejected (`isExternalUrl`), no `<webview>`, fuses disable `RunAsNode`/`NODE_OPTIONS`/
  inspector and force load-from-ASAR, single-instance lock.
- **CSP & rendering:** `script-src 'self'`, `object-src 'none'`; model output goes through
  `react-markdown` **without** `rehype-raw` (raw HTML renders as text), KaTeX with `trust: false`,
  remote images in replies render as links (no tracking/SSRF from the renderer), diagram JSON is
  a closed, validated format rendered as React SVG.
- **Provider fetches:** fixed HTTPS endpoints for hosted providers; `redirect: 'error'` on both
  provider and Tavily fetches (no credential-bearing header can be redirected elsewhere);
  API keys are never returned to the renderer (only `keySource`), are stored via `safeStorage`
  (refusing to save when the Linux keyring would fall back to plaintext), and are redacted from
  provider error text.
- **Command execution:** all subprocesses use `execFile` argument arrays (no shell), the npm
  tool only accepts `test|typecheck|lint|build`, refuses projects with a `.npmrc`, runs with a
  scrubbed environment (no API keys) and null user/global npm config, and Agent Git disables
  hooks and fsmonitor.
- **Agent tool confinement (other than the isolation bug):** repo-relative paths only, `..` /
  absolute / reserved-name / trailing-dot rejection, symlink escapes blocked by realpath checks,
  symlinked parents rejected for writes, size/count caps on every tool.
- **Data handling:** attachments capped (20 MB / 300 pages / char budgets), images re-encoded to
  ≤2048 px JPEG in the sandboxed renderer (EXIF stripped), main re-validates JPEG magic bytes,
  voice/audio payloads validated (size/base64/WebM signature, last turn only, never persisted),
  conversations/settings written atomically with `0600`, conversation IDs are filename-safe
  (`a-zA-Z0-9-`), image pixels are never written to disk.
- **Updater:** `autoDownload=false`, `allowDowngrade=false`, nothing installs without a click,
  dev builds never check.
- **Calculator:** closed parser, no `eval`/`Function` anywhere in the tree.
- No secrets in the repo (`.env` git-ignored, only `.env.example` tracked); CI runs with
  `contents: read` and no `pull_request_target`.

---

## Residual risks / recommended follow-ups (not fixed here)

- **R1 — Unsigned releases.** Windows/macOS builds are unsigned (documented in the README). The
  updater's integrity anchor is the SHA-512 in `latest.yml` fetched over HTTPS from GitHub, so a
  compromised GitHub release (or a look-alike download) has no OS-level signature check behind it.
  *Code-sign and notarize builds; pin GitHub Actions to commit SHAs instead of mutable tags.*
- **R2 — Diff review is truncated at 60,000 characters.** Apply/PR flows copy the *full* diff,
  so hunks past the preview cannot be reviewed in-app. The confirmation dialogs now warn about
  this, but consider refusing to apply/publish (or requiring a per-file diffstat review) when the
  diff is truncated. Relatedly, the Agent may write execution-adjacent files
  (`.github/workflows/*`, `package.json` scripts, `.vscode/tasks.json`, husky hooks) — the diff
  review is currently the only control; consider treating workflow files as sensitive-for-publish.
- **R3 — Plaintext `http://` provider endpoints.** Custom OpenAI-compatible and Ollama hosts
  accept `http://` for any host (needed for LAN servers). With a key configured, a non-loopback
  `http://` base URL sends the key and all chat/document/image content in cleartext to whatever
  server is configured, and settings can be changed by anything that compromises the renderer.
  *Warn (or require https) when a non-loopback host uses http and an API key is set.*
- **R4 — Chat contents at rest are plaintext.** Conversations (including pasted secrets and
  document excerpts in message text) live unencrypted under `userData/` with `0600` files; the
  `settings.json.corrupt-<ts>` recovery copies likewise retain encrypted key blobs indefinitely.
  *Consider encrypting conversation storage with `safeStorage` and pruning corrupt backups.*
- **R5 — Document parsers run in unsandboxed utility processes.** PDF (pdf.js) and Office
  (saxes/yauzl) parsing is isolated from the *main* process and time-boxed, but utility processes
  are full Node processes running as the user — a parser memory bug is still user-level code
  execution, and pdf.js has no total decompressed-size cap (the Office one is now fixed, finding
  #7). *Keep `pdfjs-dist`/`saxes`/`yauzl` current; consider an OS-level sandbox for the workers.*
- **R6 — Attachment symlink social engineering.** Dropping a `notes.txt` that is actually a
  symlink to e.g. `~/.aws/credentials` reads the target and sends it to the provider; a picker
  gesture is required, so this is low severity, but a realpath sensitive-name check (as Agent
  mode already does) would close it.
- **R7 — Clipboard/selection flows are convenience exfiltration paths by design.** The global
  shortcuts copy the X11 selection / clipboard (text or screenshot) into the next provider
  request. Anything the user happens to have selected — including a password — goes to the
  configured model when they send. Worth a one-line warning near the composer.
- **R8 — Subprocess lookup via `PATH`.** `git`/`gh`/`npm` are resolved through the app's `PATH`
  with the repository as `cwd`. On Windows, verify Node/libuv never resolves a binary from the
  working directory, and consider absolute paths to `git`/`gh`. (Unverified on Windows; POSIX
  does not search `cwd`.)
- **R9 — Prompt injection is mitigated, not solved.** System prompts tell the model to treat
  repo/web/attachment content as untrusted, and the hard controls above bound the blast radius,
  but a determined injection can still make the Agent *read* any non-sensitive repo file and send
  it to the provider, or make plausible-but-wrong edits. The worktree + review + explicit
  apply/publish/merge clicks are the control; keep it that way.

---

## Verification

```
npm run typecheck   # clean
npm run lint        # clean
npm test            # 817 tests passed (55 files)
npm run build       # clean
npm audit --omit=dev  # 0 vulnerabilities
```

Changed files: `electron/agent.ts`, `electron/capture.ts`, `electron/github.ts`,
`electron/main.ts`, `electron/office.ts`, `package.json`, `package-lock.json`,
`tests/agent.test.ts` (plus this report).
