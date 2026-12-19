import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const exec = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ execFile: exec }));
import { assertGitHubRemote, cloneGitHubRepository, githubRemoteMatches, listGitHubRepositories, validRepositoryName } from '../electron/github';

let dir = '';
afterEach(async () => { vi.resetAllMocks(); if (dir) await rm(dir, { force: true, recursive: true }); dir = ''; });

describe('GitHub integration', () => {
  it('accepts only GitHub remotes matching the selected repository', () => {
    for (const remote of ['https://github.com/Owner/Repo.git', 'git@github.com:owner/repo.git', 'ssh://git@github.com/owner/repo']) {
      expect(githubRemoteMatches(remote, 'owner/repo')).toBe(true);
    }
    for (const remote of ['https://github.com.evil.test/owner/repo', 'https://user:secret@github.com/owner/repo', 'git@other.test:owner/repo', 'https://github.com/owner/other']) {
      expect(githubRemoteMatches(remote, 'owner/repo')).toBe(false);
    }
    expect(validRepositoryName('../repo')).toBe(false);
    expect(validRepositoryName('owner/..')).toBe(false);
    expect(validRepositoryName('owner/repo;echo')).toBe(false);
  });

  it('lists accessible repositories using the GitHub CLI without exposing credentials', async () => {
    exec.mockImplementation((_command, args, _options, cb) => cb(null, args.includes('user') ? 'octocat\n' : 'octocat/app\tprivate\norg/repo\tpublic\ninvalid\tpublic\n'));
    expect(await listGitHubRepositories()).toEqual({ login: 'octocat', repositories: [
      { name: 'octocat/app', private: true }, { name: 'org/repo', private: false },
    ] });
    expect(exec.mock.calls[1][1]).toContain('--paginate');
    expect(exec.mock.calls[0][2].env.GH_PROMPT_DISABLED).toBe('1');
  });

  it('rejects mismatched local checkouts', async () => {
    exec.mockImplementation((_command, _args, _options, cb) => cb(null, 'https://github.com/other/repo.git\n'));
    await expect(assertGitHubRemote('/local/repo', 'owner/repo')).rejects.toThrow('origin is not GitHub repository');
  });

  it('never clones into an existing folder', async () => {
    dir = await mkdtemp(join(tmpdir(), 'agila-github-'));
    await mkdir(join(dir, 'repo'));
    await expect(cloneGitHubRepository('owner/repo', dir)).rejects.toThrow('already exists');
    expect(exec).not.toHaveBeenCalled();
  });

  it('clones into a newly reserved folder with argument arrays', async () => {
    dir = await mkdtemp(join(tmpdir(), 'agila-github-'));
    exec.mockImplementation((_command, _args, _options, cb) => cb(null, ''));
    expect(await cloneGitHubRepository('owner/repo', dir)).toBe(join(dir, 'repo'));
    expect(exec).toHaveBeenCalledWith('gh', ['repo', 'clone', 'owner/repo', join(dir, 'repo')], expect.any(Object), expect.any(Function));
  });
});
