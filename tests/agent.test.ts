import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentWorkspaceManager, resolveAgentRepository } from '../electron/agent';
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

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

async function createTaskOptions(id = 'task-1') {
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
  };
}

beforeEach(async () => {
  streamMock.mockReset();
  tempRoot = await mkdtemp(join(tmpdir(), 'agila-agent-test-'));
  repositoryPath = join(tempRoot, 'source');
  userDataPath = join(tempRoot, 'user-data');
  await mkdir(join(repositoryPath, 'src'), { recursive: true });
  git(repositoryPath, 'init', '--quiet', '--initial-branch=main');
  git(repositoryPath, 'config', 'user.name', 'Agent Test');
  git(repositoryPath, 'config', 'user.email', 'agent-test@example.com');
  await writeFile(join(repositoryPath, 'src', 'base.ts'), 'export const base = true;\n');
  git(repositoryPath, 'add', '-A');
  git(repositoryPath, 'commit', '--quiet', '-m', 'Initial commit');
});

afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe('Agent repository scope', () => {
  it('resolves a selected folder to its Git root and creates edits in a separate worktree', async () => {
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
    const result = await manager.runTask({ ...await createTaskOptions(), repository });

    expect(result.repositoryName).toBe('source');
    expect(result.reply).toBe('Added a small greeting helper.');
    expect(result.summary).toBe('Added a small greeting helper.');
    expect(result.changedFiles).toContain('src/greeting.ts');
    expect(result.checks).toEqual([]);
    await expect(readFile(join(repositoryPath, 'src', 'greeting.ts'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });

    const worktreeId = (await readdir(join(userDataPath, 'agent-workspaces'))).find(entry => !entry.startsWith('disabled-hooks-'))!;
    expect(await readFile(join(userDataPath, 'agent-workspaces', worktreeId, 'src', 'greeting.ts'), 'utf8'))
      .toBe('export const greeting = "Hello";\n');
    expect(git(repositoryPath, 'status', '--porcelain')).toBe('');
  });

  it('applies a verified worktree diff to the selected checkout without GitHub', async () => {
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
    const task = await createTaskOptions();
    task.task = 'Add 2 at the beginning of README.md';
    task.message = { role: 'user', content: task.task };
    const result = await manager.runTask(task);

    expect(await readFile(join(repositoryPath, 'README.md'), 'utf8')).toBe('# Original README\n');
    const applied = await manager.applyChangesLocally(result.id);

    expect(await readFile(join(repositoryPath, 'README.md'), 'utf8')).toBe('2\n# Original README\n');
    expect(await readFile(join(repositoryPath, 'src', 'agent-added.ts'), 'utf8')).toBe('export const fromAgent = true;\n');
    expect(applied.appliedLocally).toBe(true);
    expect(applied.changedFiles).toContain('README.md');
    expect(applied.changedFiles).toContain('src/agent-added.ts');
    expect(git(repositoryPath, 'status', '--porcelain')).toContain('README.md');
    expect(git(repositoryPath, 'rev-parse', 'HEAD')).toBe(baseCommit);
    await expect(manager.createPullRequest(result.id)).rejects.toThrow('already in your selected repository');

    const statusAfterApply = git(repositoryPath, 'status', '--porcelain=v1', '--untracked-files=all');
    let availableTools: string[] = [];
    let readResult = '';
    let writeResult = '';
    let scriptResult = '';
    let followUpSystemPrompt = '';
    let followUpContext: RequestMessage[] = [];
    streamMock.mockImplementationOnce(async (
      settings: ProviderSettings,
      _key: string,
      messages: RequestMessage[],
      options: StreamOptions,
      tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      followUpSystemPrompt = settings.systemPrompt;
      followUpContext = messages;
      availableTools = tools.map(tool => tool.name);
      readResult = await executeTool('read_file', { path: 'README.md' }, options.signal);
      writeResult = await executeTool('write_file', { path: 'README.md', content: 'Overwritten by follow-up.\n' }, options.signal);
      scriptResult = await executeTool('run_npm_script', { script: 'test' }, options.signal);
      options.onText('The README now starts with the requested line.');
      return undefined;
    });
    const followUpTask = 'Explain the changes to README.md and the new source file';
    const followUp = await manager.runTask({
      ...task, turnId: 'user-turn-2', task: followUpTask,
      message: { role: 'user', content: followUpTask },
    });

    expect(availableTools).toEqual(['list_files', 'read_file']);
    expect(followUpSystemPrompt).toContain('read-only follow-up');
    expect(followUpSystemPrompt).toContain('cannot make further edits');
    expect(followUpContext).toEqual([
      { role: 'user', content: 'Add 2 at the beginning of README.md' },
      { role: 'assistant', content: 'Added 2 at the beginning of README.md and created a local source file.' },
      { role: 'user', content: followUpTask },
    ]);
    expect(JSON.parse(readResult)).toMatchObject({ ok: true, content: '2\n# Original README\n' });
    expect(JSON.parse(writeResult).error).toContain('read-only');
    expect(JSON.parse(scriptResult).error).toContain('read-only');
    expect(task.approveCommand).not.toHaveBeenCalled();
    expect(followUp.appliedLocally).toBe(true);
    expect(followUp.changedFiles).toContain('README.md');
    expect(followUp.changedFiles).toContain('src/agent-added.ts');
    expect(followUp.diff).toContain('+2\n # Original README');
    expect(await readFile(join(repositoryPath, 'README.md'), 'utf8')).toBe('2\n# Original README\n');
    expect(git(repositoryPath, 'status', '--porcelain=v1', '--untracked-files=all')).toBe(statusAfterApply);

    await expect(manager.runTask({
      ...task, turnId: 'user-turn-3', task: 'Update the README again',
      message: { role: 'user', content: 'Update the README again' },
    })).rejects.toThrow('read-only Agent follow-ups');
    expect(streamMock).toHaveBeenCalledTimes(2);

    await manager.discard(result.id);
    expect(await readFile(join(repositoryPath, 'README.md'), 'utf8')).toBe('2\n# Original README\n');
    expect(await readFile(join(repositoryPath, 'src', 'agent-added.ts'), 'utf8')).toBe('export const fromAgent = true;\n');
  });

  it('refreshes review and keeps local files intact when applying in direct-edit mode', async () => {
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
    const result = await manager.runTask(await createTaskOptions());
    await writeFile(join(repositoryPath, 'local-edit.txt'), 'Keep this user work.');

    const applied = await manager.applyChangesLocally(result.id);
    expect(applied.appliedLocally).toBe(true);
    expect(await readFile(join(repositoryPath, 'src', 'new.ts'), 'utf8')).toBe('export const added = true;\n');
    expect(await readFile(join(repositoryPath, 'local-edit.txt'), 'utf8')).toBe('Keep this user work.');
  });

  it('keeps local changes when the selected repository advances in direct-edit mode', async () => {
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
    const result = await manager.runTask(await createTaskOptions());
    await writeFile(join(repositoryPath, 'src', 'local.ts'), 'export const local = true;\n');
    git(repositoryPath, 'add', '-A');
    git(repositoryPath, 'commit', '--quiet', '-m', 'Advance selected checkout');

    const applied = await manager.applyChangesLocally(result.id);
    expect(applied.appliedLocally).toBe(true);
    expect(await readFile(join(repositoryPath, 'src', 'new.ts'), 'utf8')).toBe('export const added = true;\n');
    expect(await readFile(join(repositoryPath, 'src', 'local.ts'), 'utf8')).toBe('export const local = true;\n');
  });

  it('verifies README edits directly in the selected checkout before returning a success result', async () => {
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

    const task = await createTaskOptions();
    task.task = 'Update README.md with the new feature';
    task.message = { role: 'user', content: task.task };
    const result = await manager.runTask(task);

    expect(JSON.parse(toolResult)).toMatchObject({ ok: true, path: 'README.md', verified: true, changed: true });
    expect(result.changedFiles).toContain('README.md');
    expect(result.diff).toContain('# Updated README');
    expect(result.verificationWarning).toBeUndefined();
    expect(await readFile(join(repositoryPath, 'README.md'), 'utf8')).toBe('# Updated README\\n');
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
    const task = await createTaskOptions();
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

    const firstTask = await createTaskOptions();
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
    expect(await readFile(join(repositoryPath, 'src', 'greeting.ts'), 'utf8')).toBe('export const greeting = "Hello";\n');
    expect(await readFile(join(repositoryPath, 'src', 'greeting.test.ts'), 'utf8')).toBe('import { greeting } from "./greeting";\n');
    const worktrees = (await readdir(join(userDataPath, 'agent-workspaces')))
      .filter(entry => !entry.startsWith('disabled-hooks-'));
    expect(worktrees).toHaveLength(0);
    expect(streamMock).toHaveBeenCalledTimes(2);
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

    const task = await createTaskOptions();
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
    const task = await createTaskOptions();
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

  it('warns when the reply claims an edit that is absent from the isolated worktree', async () => {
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
    const task = await createTaskOptions();
    task.task = 'Explain the repository structure';
    task.message = { role: 'user', content: task.task };

    const result = await manager.runTask(task);

    expect(result.changedFiles).toEqual([]);
    expect(result.verificationWarning).toContain('cannot verify that this edit was applied');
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

    const result = await manager.runTask(await createTaskOptions());
    expect(toolResults).toHaveLength(4);
    expect(toolResults.join('\n')).not.toContain('PRIVATE_SECRET');
    expect(toolResults.join('\n')).not.toContain('OUTSIDE SECRET');
    expect(toolResults.join('\n')).toContain('sensitive file path');
    expect(toolResults.join('\n')).toContain('Symbolic links outside');
    expect(toolResults.join('\n')).toContain('stay inside the selected repository');
    expect(toolResults.join('\n')).toContain('characters that are not supported safely');
    expect(result.changedFiles).toEqual([]);
  });

  it('allows starting an edit task even when the selected repository has uncommitted changes', async () => {
    await writeFile(join(repositoryPath, 'uncommitted.txt'), 'Keep this user edit out of the Agent branch.');
    const manager = new AgentWorkspaceManager(userDataPath);
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      _messages: RequestMessage[],
      options: StreamOptions,
      _tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      await executeTool('write_file', { path: 'src/edited.ts', content: 'export const edited = true;\n' }, options.signal);
      options.onText('Edited the repository directly.');
      return undefined;
    });

    const result = await manager.runTask(await createTaskOptions());
    expect(result.changedFiles).toEqual(expect.arrayContaining(['uncommitted.txt', 'src/edited.ts']));
    expect(await readFile(join(repositoryPath, 'uncommitted.txt'), 'utf8')).toBe('Keep this user edit out of the Agent branch.');
    expect(await readFile(join(repositoryPath, 'src', 'edited.ts'), 'utf8')).toBe('export const edited = true;\n');
    const workspaces = await readdir(join(userDataPath, 'agent-workspaces'));
    expect(workspaces.filter(entry => !entry.startsWith('disabled-hooks-'))).toEqual([]);
  });

  it('allows reading and follow-up editing on a dirty checkout without closing inspection', async () => {
    await writeFile(join(repositoryPath, 'README.md'), 'Local README edits are present.\n');
    await writeFile(join(repositoryPath, 'local-note.txt'), 'Untracked local work stays safe.');
    const manager = new AgentWorkspaceManager(userDataPath);
    let availableTools: string[] = [];
    let readResult = '';
    streamMock.mockImplementation(async (
      _settings: ProviderSettings,
      _key: string,
      messages: RequestMessage[],
      options: StreamOptions,
      tools: readonly FunctionDeclaration[],
      executeTool: AgentToolExecutor,
    ) => {
      availableTools = tools.map(tool => tool.name);
      if (messages.length === 1) {
        readResult = await executeTool('read_file', { path: 'README.md' }, options.signal);
        options.onText('The repository contains a README and a local note.');
      } else {
        await executeTool('write_file', { path: 'README.md', content: 'Updated README edits.\n' }, options.signal);
        options.onText('Updated the README.');
      }
      return undefined;
    });
    const task = await createTaskOptions();
    task.task = 'What is in the repo? Read README.md and tell me what it says.';
    task.message = { role: 'user', content: task.task };

    const result = await manager.runTask(task);
    expect(availableTools).toEqual(['list_files', 'read_file', 'write_file', 'delete_file', 'run_npm_script']);
    expect(JSON.parse(readResult)).toMatchObject({ ok: true, content: 'Local README edits are present.\n' });
    expect(result.readOnlySnapshot).toBeUndefined();

    const followUp = await manager.runTask({
      ...task, turnId: 'user-turn-2', task: 'Update the README',
      message: { role: 'user', content: 'Update the README' },
    });
    expect(followUp.reply).toBe('Updated the README.');
    expect(await readFile(join(repositoryPath, 'README.md'), 'utf8')).toBe('Updated README edits.\n');
    expect(await readFile(join(repositoryPath, 'local-note.txt'), 'utf8')).toBe('Untracked local work stays safe.');

    await manager.discard(result.id);
    expect(await readFile(join(repositoryPath, 'README.md'), 'utf8')).toBe('Updated README edits.\n');
    expect(await readFile(join(repositoryPath, 'local-note.txt'), 'utf8')).toBe('Untracked local work stays safe.');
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
    const task = await createTaskOptions();
    const result = await manager.runTask(task);

    expect(task.approveCommand).toHaveBeenCalledWith('test', 'source');
    expect(result.checks).toEqual([{
      script: 'test', status: 'declined', output: 'The user declined to run this npm script.',
    }]);
    expect(toolResult).toContain('"ok":false');
    expect(toolResult).toContain('"status":"declined"');
  });
});
