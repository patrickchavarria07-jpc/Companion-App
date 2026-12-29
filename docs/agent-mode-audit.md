# Agent mode: post-implementation audit

**Date:** 2026-12-28 · **Scope:** Phases 0–3 of `docs/agent-mode-review.md`, as merged on `main` (`b20a639`)
**Method:** read the merged code end to end, re-ran the full suite, then attacked each guarantee with a probe
(a real Git repository driven through `AgentWorkspaceManager`, plus throwaway repositories for the Git
semantics that the code depends on). Nothing was taken on trust from the phase write-ups.

**Verdict:** the phases deliver what they claim — the isolation, review, and publishing contracts described in
`docs/agent-mode-review.md` hold up under probing, and the open P2 list is honest. The audit did find three
defects, one of them in the guarantee Phase 0 was written to provide: **the sensitive-path blocklist only
covered the file tools, so `git_diff`/`git_status` sent untracked secrets to the model provider and showed
them in the review panel.** All three are fixed in this change, each with a test that fails on the previous
code. One further item is hardening rather than a defect: Git pathspec wildcards do not misbehave the way the
review assumed, but the paths are now pinned anyway.

---

## 1. What holds up

Checked per phase, with the evidence that convinced me:

| Guarantee | Evidence |
| --- | --- |
| Agent edits never touch the user's checkout | `runTask` creates an `agila/…` worktree for every editing task; `applyChangesLocally` is the only writer to the checkout. Confirmed by the existing "never falls back to the checkout" and worktree-cleanliness tests, and by the new tests, which all pass with the user's checkout byte-identical afterwards. |
| A dirty checkout becomes a read-only inspection | `readOnlySnapshot` is genuinely reachable (the dead-code P1 finding is closed); the new leak test runs as a read-only inspection, so the state machine and the tool list are exercised on that path too. |
| The review matches the patch that gets applied | Both are produced by the same base-commit diff; the applied patch goes through `git apply --check` first and is scoped to `reviewPathspec`. |
| Publishing is scoped and preflight-checked | `createPullRequest` commits inside the worktree, pushes only `agila/…`, opens the PR with `--head`/`--base`, and refuses when the remote or auth is missing; merge re-reads state and refuses on conflict, closed, or failing checks. |
| Check execution is allowlisted | Ids are exact (`npm:test`, `cargo:clippy`, …), the command is spelled out in the approval dialog, `<pre|post><script>` hooks are disclosed, `.npmrc` blocks, hooks are disabled, and the environment is scrubbed. |
| Tool surface and prompt agree | The read-only tool list order asserted by the tests matches what `streamWithTools` receives; `git_diff`/`git_status` never appear in read-only mode. |
| Renderer cannot inject markup from agent or repo content | No `dangerouslySetInnerHTML` anywhere in `src/`; agent output is rendered as text. |
| IPC surface is complete and validated | 7 `buddy:agent*` handlers, 7 preload invokes, ids and paths validated in `main.ts` and re-validated in the manager. |

## 2. Findings

### F1 — Sensitive paths reach the model and the review panel through the Git tools (High, fixed)

Phase 0's promise is that `.env`, `credentials.json`, and keys are never sent to a provider. `read_file`,
`list_files`, `search_files`, `read_files`, and `write_file` all consult `sensitivePath()`. **The Git tools did
not.** `git_diff` runs against a scratch index seeded from the base commit with `git add -N -- .`, which stages
every untracked file for diffing, including a `.env` that is untracked simply because the repository's
`.gitignore` never mentioned it (or because the file predates the rule). The patch was passed through verbatim,
`refreshReview` stored that same patch as `workspace.diff` (which the UI renders and which the applied patch is
derived from), and `git_status` returned `git status --porcelain` output that names the files.

Reproduced against a scratch repository: with an untracked `.env`, `credentials.json`, and `.ssh/id_rsa` and one
ordinary edited file, `git diff HEAD -- .` prints all three secret files with their contents. In the app, the
model receives that text and the user's review panel shows it.

**Fix.** A `visiblePatch()` filter splits a patch into per-file chunks (header-aware, including C-quoted
filenames) and drops every chunk whose path `blockedPath()` or `sensitivePath()` rejects. It is applied at the
three places a patch crosses a boundary — the `git_diff` tool result, the stored review diff, and therefore the
applied patch and the published commit — and `git_status` is now parsed with `--porcelain -z` and re-rendered
from the surviving entries instead of being passed through. Tests: *"never sends an untracked secret to the
model through the git tools"* and *"keeps a sensitive path out of the review diff even if it appears in the
worktree"*; both fail on the previous code.

This does not change the blocklist's scope: a secret that is gitignored *and* untracked was already invisible to
the file tools, and now cannot appear in the review either.

### F2 — Startup pruning could delete a branch in an unrelated repository (Medium, fixed)

`pruneStaleWorkspaces()` reads `agent-workspaces/*.json` from disk and runs `git worktree remove` and
`git branch -D agila/…` in the repository **named by that record**, without checking that the repository knows
the worktree. A corrupted or hand-edited record pointing at another repository that happens to contain an
`agila/*` branch would delete it. The `agila/` prefix limits the blast radius, but "another repository on this
machine loses a branch because of a file in the app's data directory" is not a state to leave reachable.

**Fix.** Before touching the repository, pruning checks `git worktree list --porcelain` for the recorded path.
The directory inside the app's own workspace folder is still removed either way; the branch is only deleted when
the repository confirms it owns the worktree. The in-memory callers (`discard`, the `runTask` failure path) keep
deleting unconditionally, because they created that branch themselves — otherwise a failed `worktree add` would
leave its branch behind (an existing test asserts it does not). Test: *"refuses to delete a branch in a
repository that does not own the recorded worktree"*.

### F3 — Mutation IPC calls could race a running task (Low, fixed)

`buddy:agentApplyLocally`, `agentRevertFile`, `agentCreatePullRequest`, `agentMergePullRequest`, and
`agentDiscard` had no serialisation guard, unlike the chat and screenshot handlers, so a click during a running
task could discard or apply a worktree that the stream still held. **Fix:** the same
`if (stream || extraction) throw` guard the other handlers use, with a message that says to wait.

### F4 — Pathspec wildcards (Info, hardened, not a defect)

The review flagged that model-supplied paths are used as Git pathspecs, so a file literally named `[ab].ts`
could glob to `a.ts`. Probing shows Git compares the literal path before applying wildcard rules, so a
*single-path* operation on a path that exists always hits that path (`git diff -- 'src/[ab].ts'`,
`git checkout <base> -- 'src/[ab].ts'`), and a bracketed path that does not exist matches nothing. The only
place the expansion is visible is enumeration (`git ls-files '[ab].ts'` lists `a.ts` and `b.ts`), which the app
never does with model input. So: no exploitable behaviour, corrected in this document rather than in the code's
claims.

Hardened anyway, because the cost is one helper: `literalPathspec()` (`:(literal)…`) now pins the path for
`git_diff`, `revertFile`, and the `ls-files` half of `ignoredPath`. `git check-ignore` deliberately keeps the
raw path — it takes pathnames, not pathspecs, so `:(literal)` there would silently stop matching (this was
caught by the existing *"keeps ignored files and untracked secrets out of the workspace"* test, which failed
until the argument was reverted). The new *"reverts exactly one path when a filename contains pathspec
characters"* test pins the invariant; it passes before and after, so it documents the behaviour rather than
proving the fix.

### Checked and cleared

- **`git status` in `applyChangesLocally` omits the review pathspec.** Not a defect: `git status` does not list
  ignored files, so a generated `dist/`/`node_modules/` never blocks apply. Only non-ignored changes do, which
  is the intended meaning of "your checkout has uncommitted changes".
- **Read-only tool ordering, capability hints, and `blocked` check results** match the documentation and the UI
  (the panel renders `blocked` as "Not run" and lists which checks apply).
- **No dead IPC surface**, no channel exposed without a handler, and the renderer never calls the manager
  directly.

## 3. Still open

Unchanged from `docs/agent-mode-review.md` and still accurate after the audit: squash-only merge with no
remote-branch cleanup or post-merge checkout update; no undo for applied edits and no hunk-level review; the
4-workspace cap; no per-turn token usage; a reopened transcript starts with an empty model context; conventions
are read from the repository root only; fixed depth/call/read caps; no capability hints for tool-less models;
two moderate advisories through `electron-updater` → `semver` with CI gating at `high`.

**Not addressed here on purpose:** applying edits locally still has no undo. F1 removes the leak; it does not
make an applied edit reversible.

## 4. Recommendation

Phases 0–3 are sound and the remaining items are the ones already listed. F1 is the one to fix before the next
feature phase, because it defeated a guarantee the product states in the review panel — it is fixed in this
change together with F2 and F3, and the suite is green (856 tests, `lint`, both TypeScript projects, and
`build`).

---

## 5. Second pass (2026-12-29)

**Method:** the same discipline as §1 — build throwaway repositories, drive them through
`AgentWorkspaceManager` with a stubbed provider, and look for behaviour that contradicts what the review
panel, the prompts, and this document promise. Baseline before the pass: **856 tests, `lint`, both
TypeScript projects, and `build` all green**, so everything below is a behaviour defect, not a broken build.
Four defects were reproduced and fixed; the first four tests added here fail on the previous code.

### F5 — Applying copied paths the review refuses to show (Medium, fixed)

`applyChangesLocally` filtered `workspace.changedFiles` for sensitive paths, then wrote **the raw worktree
patch** to the checkout. Any sensitive path that reached the worktree by a route the file tools do not
control — most realistically a tracked `.env` rewritten by an approved project check — stayed out of
`changedFiles` and out of the panel, and was copied into the user's checkout verbatim. Reproduced with a
tracked `.env` holding `TOKEN=original`, one ordinary agent edit, and a check-like rewrite of `.env` in the
worktree: **Apply changes locally** left `TOKEN=from-the-check` in the checkout while the panel still showed
a single changed file. Publishing already failed closed here (it re-checks the staged names), so apply was
the only writer that could carry a blocked path across the boundary — the same guarantee F1 was written to
protect, failing at the other end of the flow.

**Fix.** The applied patch goes through the same `splitPatch`/`visiblePatch` filter as the review, and
`patchCreatesSymlink` inspects the patch that is actually applied. When chunks were dropped, the result
carries a `verificationWarning` naming how many, so a partial apply is never silent. Test: *"never copies a
sensitive path from the worktree into the selected checkout"*.

### F6 — A dirty generated directory produced a workspace that could never be applied (Medium, fixed)

Deciding whether a workspace may edit uses `reviewPathspec`, which excludes `dist`, `build`, `out`,
`target`, `coverage`, `node_modules`, … `applyChangesLocally` then ran `git status` over the whole checkout,
so *any* tracked modification — including one inside an excluded directory — refused the apply with "the
selected repository has uncommitted changes". Reproduced: a tracked `dist/bundle.js` edited locally, the
workspace created as an editing workspace (deliberately *not* read-only, per the comment in `runTask`), the
agent's edit reviewed normally, and **Apply changes locally** refusing forever. The only ways out were
committing or stashing work in a directory Agent mode claims not to look at.

**Fix.** The apply precondition uses the same pathspec, so "clean enough to edit" and "clean enough to
apply" agree. An untracked file the user creates at the repository root still blocks applying (the existing
test for that passes unchanged, and a new test pins it). Test: *"applies when the only other local change is
inside a generated directory"*.

### F7 — Raw Git errors for folders that are not repositories, and for repositories with no commits (Low, fixed)

Picking a plain folder surfaced `fatal: not a git repository (or any of the parent directories): .git`;
picking a freshly `git init`-ed project surfaced the three-line `fatal: ambiguous argument 'HEAD'…` plus a
trailing `HEAD`. Both are the first thing a new user can hit, and neither names the actual problem.

**Fix.** `resolveAgentRepository` reports "That folder is not inside a Git repository…" and distinguishes a
missing Git binary; `runTask` verifies `HEAD` exists before creating anything and reports "This repository
has no commits yet. Make an initial commit, then start Agent mode again." The check runs before the
workspace and worktree exist, so nothing is left behind. Tests: *"explains that a chosen folder is not a Git
repository"*, *"explains that a repository without commits cannot be used yet"*.

### F8 — Checked and cleared (no change)

- **A file name containing `"` cannot be edited.** `safeRelativePath` rejects it on every platform; legal on
  POSIX, illegal on Windows. The shared guard is the conservative choice, so this stays.
- **`revertFile` on a symbolic link** removes the link, not its target (probed in a worktree).
- **A new file whose name `.gitignore` excludes** cannot be applied over the user's local copy: the
  intent-to-add entry is refused, so the path never reaches the patch and the checkout file is untouched.
- **Publishing with a sensitive path in the worktree fails closed** rather than dropping that path. Left
  deliberately: remote publication should refuse rather than publish a partial change, while local apply
  (F5) now drops and reports, because the user can inspect the checkout it lands in.
- **`visiblePatch`'s chunk splitting** remains a heuristic for binary hunks whose payload happens to contain
  a line starting with `diff --git `; such a fragment keeps its place (a chunk without a readable path is
  kept), so the failure mode is "filtered less", never "patch corrupted".

Suite after the fixes: **861 tests, `lint`, both TypeScript projects, and `build`**.
