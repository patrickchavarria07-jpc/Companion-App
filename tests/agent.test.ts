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
    repository: await resolveAgentRepository(repositoryPath),
    task: 'Add a small greeting helper',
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
    const followUp = await manager.runTask({ ...firstTask, task: 'Add a test for the greeting helper' });

    expect(followUp.id).toBe(firstResult.id);
    expect(followUp.branch).toBe(firstResult.branch);
    expect(followUp.task).toBe('Add a test for the greeting helper');
    expect(followUp.reply).toBe('Added a follow-up test.');
    expect(followUp.summary).toContain('Added the greeting helper.');
    expect(followUp.summary).toContain('Added a follow-up test.');
    expect(streamMock.mock.calls[1][2]).toEqual([
      { role: 'user', content: 'Add a small greeting helper' },
      { role: 'assistant', content: 'Added the greeting helper.' },
      { role: 'user', content: 'Add a test for the greeting helper' },
    ]);
    expect(followUp.changedFiles).toEqual(expect.arrayContaining(['src/greeting.ts', 'src/greeting.test.ts']));
    expect(followUp.diff).toContain('src/greeting.ts');
    expect(followUp.diff).toContain('src/greeting.test.ts');
    expect(git(repositoryPath, 'status', '--porcelain')).toBe('');
    const worktrees = (await readdir(join(userDataPath, 'agent-workspaces')))
      .filter(entry => !entry.startsWith('disabled-hooks-'));
    expect(worktrees).toHaveLength(1);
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

  it('refuses to start when the selected repository has uncommitted changes', async () => {
    await writeFile(join(repositoryPath, 'uncommitted.txt'), 'Keep this user edit out of the Agent branch.');
    const manager = new AgentWorkspaceManager(userDataPath);
    await expect(manager.runTask(await createTaskOptions())).rejects.toThrow('uncommitted changes');
    expect(streamMock).not.toHaveBeenCalled();
    const workspaces = await readdir(join(userDataPath, 'agent-workspaces'));
    expect(workspaces.filter(entry => !entry.startsWith('disabled-hooks-'))).toEqual([]);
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
