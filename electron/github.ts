import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { GitHubRepository } from '../shared/protocol';

const env = (() => {
  const result: NodeJS.ProcessEnv = { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0', GH_HOST: 'github.com' };
  // A launching terminal inside a hook or script must not redirect Git to another repository.
  for (const key of Object.keys(result)) {
    if (['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR', 'GIT_NAMESPACE',
      'GIT_CONFIG', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GIT_EXTERNAL_DIFF', 'GIT_PAGER'].includes(key)
      || key.startsWith('GIT_CONFIG_KEY_') || key.startsWith('GIT_CONFIG_VALUE_')) delete result[key];
  }
  return result;
})();

function run(command: string, args: string[], cwd?: string, timeout = 30_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { cwd, env, timeout, maxBuffer: 8_000_000, windowsHide: true, encoding: 'utf8' }, (error, stdout) => {
      if (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return reject(new Error('GitHub CLI or Git is not installed or is not on PATH.'));
        return reject(new Error(`${command === 'gh' ? 'GitHub CLI' : 'Git'} failed. Check your GitHub login, repository access and network connection.`));
      }
      resolve(stdout);
    });
  });
}

export function validRepositoryName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_.-]+$/.test(value)
    && !value.split('/').some(part => part === '.' || part === '..' || part.endsWith('.'));
}

/** Only accept GitHub HTTPS or SSH remote URLs, never an arbitrary host or credential-bearing URL. */
export function githubRemoteMatches(remote: string, name: string): boolean {
  const match = /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([^\s?#]+?)(?:\.git)?\/?$/i.exec(remote.trim());
  return Boolean(match && match[1].toLowerCase() === name.toLowerCase());
}

export async function listGitHubRepositories(): Promise<{ login: string; repositories: GitHubRepository[] }> {
  let login: string;
  try {
    login = (await run('gh', ['api', '--hostname', 'github.com', 'user', '--jq', '.login'])).trim();
  } catch (error) {
    if (error instanceof Error && error.message.includes('not installed')) throw error;
    throw new Error('Connect GitHub first: install GitHub CLI and run gh auth login --hostname github.com in a terminal, then try again.', { cause: error });
  }
  if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) throw new Error('Could not determine the GitHub account.');
  const output = await run('gh', ['api', '--hostname', 'github.com', '--paginate', 'user/repos?per_page=100&affiliation=owner,collaborator,organization_member', '--jq', '.[] | [.full_name, (if .private then "private" else "public" end)] | @tsv'], undefined, 120_000);
  const repositories = output.split(/\r?\n/).flatMap(line => {
    const [name, visibility] = line.split('\t');
    return validRepositoryName(name) && (visibility === 'private' || visibility === 'public') ? [{ name, private: visibility === 'private' }] : [];
  });
  return { login, repositories };
}

export async function assertGitHubRemote(path: string, name: string): Promise<void> {
  const remote = await run('git', ['-c', 'core.fsmonitor=false', 'remote', 'get-url', 'origin'], path);
  if (!githubRemoteMatches(remote, name)) throw new Error(`This folder's origin is not GitHub repository ${name}. Choose the matching checkout or clone a new copy.`);
}

export async function cloneGitHubRepository(name: string, parent: string): Promise<string> {
  if (!validRepositoryName(name)) throw new Error('Invalid GitHub repository.');
  const destination = join(parent, name.split('/')[1]);
  // Reserve a new destination; never clone into or alter an existing folder.
  try { await mkdir(destination); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error('A folder with this repository name already exists there. Choose another parent folder or link the existing checkout.', { cause: error });
    throw error;
  }
  try {
    await run('gh', ['repo', 'clone', name, destination], parent, 300_000);
  } catch (error) {
    throw new Error(`Clone failed. The new folder at ${destination} may contain partial files; inspect or remove it before retrying. Check GitHub access and Git authentication.`, { cause: error });
  }
  return destination;
}
