# Agent mode review

**Date:** 2026-12-28 · **Branch:** `arena/60ca0c83-companion-app` (base `a22af28`)
**Scope:** `electron/agent.ts`, `electron/github.ts`, agent IPC in `electron/main.ts`, `src/App.tsx`, `src/components/AgentWorkspace.tsx`, `src/components/Composer.tsx`, agent parts of `shared/protocol.ts` and `electron/provider.ts`, docs and tests.

**Baseline is healthy:** 823 tests pass, `lint` and both TypeScript projects are clean, and the 4 critical-path guards that do exist are covered. The problems below are design/behaviour problems, not a broken build.

**Verdict:** the happy path works, but the safety model the UI and documentation promise does not exist in the code. Agent edits land directly in the user's checkout, and **Create PR** commits and pushes the user's own branch, sweeping in unrelated work. That combination is a data-loss and privacy risk, and the product actively tells the user the opposite. I would not run this against a repository that matters until P0 is fixed.

**Status:** all three P0 findings and Phases 0–3 of the remediation plan are implemented on this branch.

- **Phase 0** (review, secrets, publishing preflight): scratch review index, tool-rejection fallback,
  lifecycle-hook disclosure, no prompt-hanging git/gh, workflow-publish block, wider secret blocklist
  with `.gitignore` filtering, GitHub remote and auth checked before committing.
- **Phase 1** (isolation): editing tasks run in a real `agila/…` worktree; a dirty checkout falls back to
  the read-only inspection the docs describe; publishing commits inside the worktree, pushes only the
  agent branch, and opens the PR with `--head`/`--base`; discarding and app startup remove leftover
  worktrees and branches; approved checks share the checkout's `node_modules`.
- **Phase 2** (review and lifecycle): per-file review with line counts and a per-file revert, verbatim
  filenames from `git status -z`, `git_status`/`git_log`/`git_diff` read tools, pull-request state,
  mergeability, and check counts re-read from GitHub with a refresh action, merges refused on conflicts,
  failing checks, or a closed PR and confirmed by re-reading state, and an Agent section in
  `docs/ARCHITECTURE.md`. Testing this surfaced a further defect: the scratch index stages deletions, so
  `git diff` against the index silently dropped deleted files from the review **and from the applied
  patch**; every diff now runs against the base commit.

- **Phase 3** (tool surface): `search_files` and `read_files` join `list_files`/`read_file`; project checks
  are no longer npm-only (cargo, go, python, and deno are supported, each hidden until its marker files
  exist, with the approval dialog naming build scripts and test harnesses); the Agent is given the
  repository's convention files as untrusted project data; and the prompt lists the checks the repository
  actually offers. Writing the tests also showed that a missing runner surfaced as a raw `spawn … ENOENT`
  failure, because `execText` reports the child's message and keeps the errno on the cause.

**Post-implementation audit (2026-12-28):** every phase was re-checked against `main` by probing the code with
adversarial repositories, not by re-reading the phase write-ups. Three defects were found and fixed: the
sensitive-path blocklist did not cover the Git tools (so `git_diff`/`git_status` could send an untracked `.env`
to the provider and show it in the review panel), startup pruning could delete an `agila/…` branch in a
repository that never owned the worktree, and the mutation IPC calls could race a running task. Details,
reproductions, and the items checked and cleared (including the pathspec-wildcard assumption, which does not
reproduce) are in `docs/agent-mode-audit.md`.

**Second pass (2026-12-29):** a further probe of the merged code from the same branch found four more
defects, all fixed with tests: applying copied sensitive paths that the review hides while publishing
already refused them; a tracked change inside a generated directory producing an editable workspace that
could never be applied; and raw Git messages leaking into the panel for folders that are not repositories
and for repositories with no commits. Details and the items checked and cleared are in
`docs/agent-mode-audit.md` §5.

Remaining: the smaller P2 items left open below (squash-only merge, workspace cap, per-turn token usage,
`AGENTS.md`-style conventions nested below the repository root, capability hints for tool-less models).

---

## P0 — Critical

### 1. There is no isolation: edits go straight into the user's checkout, while every layer claims otherwise

`AgentWorkspace.path` is always the repository root (`electron/agent.ts:451`), so `directEdit` is always true (`:486`). No `git worktree add` and no `git switch -c` exist anywhere in the app; the only worktree code left is the cleanup branch in `discard()` (`:683-690`), which can never run. The tests state this explicitly: *"resolves a selected folder to its Git root and creates edits directly in the checkout"* (`tests/agent.test.ts:78`).

Meanwhile the product says the opposite, in six places:

| Claim | Location |
| --- | --- |
| "Editing tasks run in a separate worktree when the checkout is clean" | `README.md:33` |
| "File edits are made in the isolated worktree, not the original repository; say so clearly and never imply the original repository was changed" | `electron/agent.ts:75` (model system prompt) |
| "Create or replace a UTF-8 text file in the isolated agent worktree" | `electron/agent.ts:41`, `:53` (tool descriptions the model reads) |
| "Agent changes stay in a separate Git worktree until you review them" | `AgentWorkspace.tsx:39`, `:57-63` |
| "Verified in the isolated Agent worktree… The selected checkout stays unchanged until you apply locally" | `App.tsx:65` |
| "Follow-ups stay in this isolated workspace" | `Composer.tsx:245` |

Consequences, in order of severity:

- **The model is instructed to deny what it did.** It will write "I made these edits in an isolated worktree; your checkout is untouched" while the checkout is already modified. That is a trust failure on the exact question a user will ask.
- **Review happens after the fact.** The diff panel, **Apply changes locally** and the whole "review, then apply" flow describe a gate that no longer exists: the edits are already in the working tree before the user sees them. `applyChangesLocally()` in direct-edit mode (`:573-577`) just flips a flag.
- **No rollback.** Discarding the workspace removes only bookkeeping; the agent's edits stay in the checkout (`:683` skips the worktree branch). The user's only recovery is `git checkout -- .` by hand, which also destroys their own in-progress work.
- **Writes are unrestricted in the working tree**, including files the user has open in an editor and untracked files that were never committed.

### 2. **Create PR** commits the user's current branch with `git add -A` and pushes it to `origin`

`createPullRequest()` (`electron/agent.ts:619-670`) is written for a dedicated worktree branch, but runs against the user's checkout, so `workspace.branch` is whatever they have checked out:

```ts
const { stdout: status } = await this.git(['status', '--porcelain=v1', '--untracked-files=all'], workspace.path);
if (status.trim() && !workspace.committed) {
  await this.git(['add', '-A'], workspace.path);            // :632  everything in the user's tree
  ... commit '-m', title
}
await this.git(['push', '--set-upstream', 'origin', workspace.branch], ...);  // :647  pushes e.g. "main"
await execText('gh', ['pr', 'create', '--title', title, '--body', body], ...); // :665  no --head / --base
```

I reproduced it in a throwaway Vitest case (local bare `origin` + a stub `gh`, since removed). Starting from a checkout where the user had an unrelated in-progress edit and an untracked private draft, then asking the agent for one new file and pressing **Create PR**:

```
branch used for the PR: main
HEAD subject after PR flow: Add src/agent.ts
files in that commit: [ 'notes.txt', 'src/agent.ts', 'src/base.ts' ]
remote heads now: 433192d5…  refs/heads/main
```

So a single click: committed the user's private untracked draft and their in-progress edit under the agent's identity and commit message, then **pushed `main` directly to the remote**. On real GitHub the follow-up `gh pr create` would then fail ("no commits between main and main"), but the push has already happened, and the app reports an error only after the damage.

Additional defects in the same path:

- `gh auth status` is checked **after** the commit (`:645`), so a missing/expired `gh` login leaves a stray commit on the user's branch.
- The remote is never verified to be GitHub (`github.ts` has `assertGitHubRemote`, but publishing does not call it), so this can push to any configured remote.
- Detached HEAD and repositories without commits fail late, after staging.
- There is no `--force-with-lease`/branch protection awareness: a same-name branch on the remote is pushed to directly.

### 3. Preparing the review mutates the user's Git index

`refreshReview()` runs `git add -N -- .` in the real checkout (`electron/agent.ts:781`). Verified in a scratch repo: an untracked file goes from `?? "my draft.txt"` to ` A "my draft.txt"` with an index entry. Every task turn, every apply, and every publish silently edits the user's index — which then interacts with #2's `git add -A` and with whatever the user had staged.

---

## P1 — High

4. **The read-only state machine is unreachable dead code.** `workspace.readOnlySnapshot` is never assigned `true`, so the documented "dirty checkout → read-only inspection" mode cannot happen. The UI branches for it (`AgentWorkspace.tsx` throughout, `Composer.tsx:244`, `App.tsx:485, 566, 793-798, 858-861, 909-910`) and the protocol field (`protocol.ts:335`) are dead, and `App.tsx:485` still pattern-matches an error string that main can no longer produce.

5. **The agent loop has no tool-rejection fallback.** `streamReply` detects a provider that refuses the tool schema and retries without tools (`provider.ts:700-717`). `streamWithTools` (`:719`) does not, so any provider/model without function calling fails the whole task with a raw provider error and no "choose a model that supports tools" hint — including the free/limited models the README suggests.

6. **The npm approval dialog understates what will run.** `npm run <script>` also executes `pre<script>`/`post<script>` from `package.json`, and the agent can rewrite `package.json` freely. The dialog (`main.ts:688-695`) names only the single script and does not mention lifecycle hooks. The `.npmrc` block and clean environment are good, but this is the remaining escalation.

7. **Publishing has no guard on CI configuration.** The agent may write and publish `.github/workflows/**`; workflows triggered on a same-repo branch receive a write-scoped token, so an unreviewed push can execute code. Worth blocking by default or requiring an extra confirmation.

8. **Sensitive-path blocklist has gaps, and listing ignores `.gitignore`.** `sensitivePath()` (`agent.ts:184`) misses `.git-credentials`, `id_ecdsa`, `*.jks`, `*.kdbx`, `.envrc`, `google-services.json`, `terraform.tfstate`, `credentials` (no extension), `*.ovpn`. Separately, `list_files`/`read_file` do not consult `.gitignore`, so generated artifacts and local secrets under other names are readable and can be sent to the model provider with no indication of which files left the machine.

9. **`git`/`gh` calls in the agent do not disable interactive prompts.** `github.ts:6` sets `GIT_TERMINAL_PROMPT=0` and `GH_PROMPT_DISABLED=1`; the agent's own `git()` (`agent.ts:403`) and its `gh` calls do not, so a push needing credentials can hang until timeout with no way to cancel cleanly.

---

## P2 — Medium and polish

10. **PR lifecycle:** ~~no mergeability/CI/state check~~ (fixed in Phase 2: refresh + pre-merge checks);
    still squash-only, the remote branch is never deleted, the local checkout is not updated after a
    merge, and nothing offers to delete the merged branch.
11. **Review UX:** ~~whole-diff only, no per-file view, no revert, C-quoted and `old -> new` paths~~ (fixed in
    Phase 2: per-file patches with counts and revert, `git status -z` paths, renames reported as a
    deletion plus an addition so revert and apply act on one path). Applied local edits still have no
    one-click undo, and there is no hunk-level review.
12. **Session gaps:** a cap of 4 workspaces with no workspace manager, only an error message (`:436`); checks accumulate across turns; agent turns report no token usage (`AgentTaskResult` has no `usage`, unlike chat); reopening a saved agent transcript shows old messages while the model context starts empty — documented, but there is no banner saying so until a read-only inspection is discarded.
13. **Tool surface:** ~~no git read tools, no search/grep, no multi-file read, no convention discovery,
    npm-only checks~~ (fixed in Phases 2–3: `git_status`/`git_log`/`git_diff`, `search_files`, `read_files`,
    `AGENTS.md`/`CLAUDE.md`/`.cursorrules`/Copilot instructions read as untrusted context, and cargo, go,
    python, and deno checks alongside npm). Still: no glob-based file matching, conventions are only read
    from the repository root, the depth 9 / 800-file listing caps and 24 calls / 12 rounds stay fixed, and
    each read is still capped at 28,000 characters.
14. **No capability gating:** Settings accepts any model for Agent mode and nothing warns that the selected model may not support tools; the failure only appears at task time (made worse by #5).
15. **Documentation:** ~~`docs/ARCHITECTURE.md` has no Agent section~~ (fixed in Phase 2: module table rows,
    the `buddy:agent*` channels, and an Agent mode section covering the workspace lifecycle, tool surface,
    review, apply/publish, and what leaves the machine). `README.md:33` was corrected with Phase 1.

---

## What is solid today

These are real defences and should be kept:

- **Path handling:** repo-relative sanitisation, `realpath` containment for reads, non-symlink parent checks for writes, Windows-reserved-name rejection, `..`/absolute/`\0` rejection (`agent.ts:208-262`).
- **Scope limits:** `.git`/`node_modules`/build/cache directories excluded; sensitive names blocked for reads, writes, deletes and listing.
- **Write verification:** every `write_file` re-reads and compares bytes (`:761-763`); `delete_file` verifies `ENOENT`.
- **Command execution:** four fixed scripts only, `package.json` script must exist, `.npmrc` presence blocks, hooks disabled via `core.hooksPath`, `npm_config_userconfig/globalconfig` nulled, cache redirected, `cleanEnvironment()`, 180 s timeout, per-run user approval, output truncated.
- **Apply path:** base-commit and clean-tree preconditions, `git apply --check` before apply, symlink-patch detection (`patchCreatesSymlink`), sensitive-path check on the changed set.
- **Prompt hygiene:** repository files, tool output and web results explicitly framed as untrusted; no network access from tools; web search done by the app.
- **Loop bounds:** 12 rounds / 24 calls / 24,000-character tool results, abort-aware throughout.
- **Secrets:** API keys never stored by the agent flow; no `.env`/key reads.

## Test gaps

`tests/agent.test.ts` (17 cases) covers path guards, symlink apply, verification warnings, retry history, follow-ups and declined checks. It does **not** cover:

- `createPullRequest` success, PR body, staged set, or `mergePullRequest` — exactly where P0 #2 lives (only a rejection is asserted, `:145`);
- `list_files`, blocked writes/deletes, `git apply` failure, passing npm checks, cancellation mid-task, tool-call limits;
- any assertion that publishing leaves unrelated files and the user's branch alone.

---

## Dependency note

`npm audit --omit=dev` reports 2 moderate advisories (`electron-updater` → `semver` ReDoS, GHSA-rfgr-cjwv-66j6). CI gates at `--audit-level=high` so it passes today; fixing it means an `electron-updater` major, so it is a separate decision.

---

## Recommended remediation, in order

**P0 (pick one of A or B, then do C):**

**A. Restore the isolation the product describes (`agent.ts` only).** Create a worktree per workspace: `git worktree add -b agila/<slug>-<id> <userData>/agent-workspaces/<id> <base>`, keep `workspace.path` pointing at it, and let `applyChangesLocally` (already implemented and tested via `git apply`) be the only writer to the user's checkout. Restore `readOnlySnapshot = true` for dirty checkouts. Publish then pushes an agent-owned branch, and `gh pr create` gets `--head agila/... --base <original branch>` — a real PR. Most of the code and the existing symlink/apply tests already assume this shape; the direct-edit tests would need to be updated.

**B. Keep direct edits, but make them safe.** Create/switch to an agent-owned branch before the first write (never write while on a protected branch), replace `git add -A` with staging only the paths the tools verified (`workspace.changedFiles` ∩ tool-written paths), never push an existing branch, run `gh auth status` and `assertGitHubRemote` **before** committing, and rewrite the system prompt plus every UI string in #1 to say edits land in your checkout immediately and are not isolated.

**C. Independent, small, and safe to do either way:**

1. Stop `git add -N` from touching the user's index (use `GIT_INDEX_FILE` with a temp index, or `git diff --no-index` for untracked files).
2. Add the `streamReply`-style tool-rejection fallback to `streamWithTools`, plus a Settings hint when the chosen model is unlikely to support tools.
3. Mention `pre`/`post` lifecycle scripts in the npm approval dialog, or run checks with `--ignore-scripts`.
4. Block (or double-confirm) `.github/workflows/**` writes and publishing.
5. Extend `sensitivePath`, and make `list_files`/`read_file` `.gitignore`-aware.
6. Set `GIT_TERMINAL_PROMPT=0` / `GH_PROMPT_DISABLED=1` for every git/gh call in `agent.ts`; verify the remote is GitHub before pushing.
7. Add tests for publish/merge (no unrelated file in the commit, branch not overwritten), `list_files`, blocked writes, and check cancellation.
8. Document the agent IPC channels, apply/publish flow and exec/file-tool security model in `docs/ARCHITECTURE.md`, and correct `README.md:33`.

**Missing features worth queueing after that:** search/grep and git read tools for better exploration; per-file/hunk review with revert; non-npm check runners; token usage for agent turns; a workspace list instead of a cap-and-error; restored workspace context for saved transcripts.
