import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateUserData } from '../electron/rename';

let appData: string;
const oldDir = () => join(appData, 'Research Buddy');
const newDir = () => join(appData, 'Agila');

async function seedOldData() {
  await mkdir(join(oldDir(), 'conversations'), { recursive: true });
  await writeFile(join(oldDir(), 'settings.json'), '{"provider":"groq"}');
  await writeFile(join(oldDir(), 'Local State'), '{"os_crypt":{}}');
  await writeFile(join(oldDir(), 'conversations', 'c-1.json'), '{}');
  await writeFile(join(oldDir(), 'Cookies'), 'browser cache');
}

beforeEach(async () => { appData = await mkdtemp(join(tmpdir(), 'agila-rename-')); });
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(appData, { recursive: true, force: true });
});

describe('migrateUserData', () => {
  it('does nothing on a fresh install', () => {
    expect(migrateUserData(appData, 'Research Buddy', 'Agila')).toBe('none');
    expect(existsSync(newDir())).toBe(false);
  });

  it('moves the whole old folder when the new one does not exist yet', async () => {
    await seedOldData();
    expect(migrateUserData(appData, 'Research Buddy', 'Agila')).toBe('moved');
    expect(existsSync(oldDir())).toBe(false);
    expect(await readFile(join(newDir(), 'settings.json'), 'utf8')).toBe('{"provider":"groq"}');
    expect(await readdir(join(newDir(), 'conversations'))).toEqual(['c-1.json']);
    // Running again later is a no-op.
    expect(migrateUserData(appData, 'Research Buddy', 'Agila')).toBe('none');
  });

  it('copies the app files into a new folder that has no data of its own', async () => {
    await seedOldData();
    await mkdir(newDir());
    await writeFile(join(newDir(), 'Local State'), '{"new":true}');
    expect(migrateUserData(appData, 'Research Buddy', 'Agila')).toBe('copied');
    expect(existsSync(join(newDir(), 'settings.json'))).toBe(true);
    expect(existsSync(join(newDir(), 'conversations', 'c-1.json'))).toBe(true);
    // Only the app's own files are copied, and nothing already there is overwritten.
    expect(existsSync(join(newDir(), 'Cookies'))).toBe(false);
    expect(await readFile(join(newDir(), 'Local State'), 'utf8')).toBe('{"new":true}');
    expect(existsSync(join(oldDir(), 'settings.json'))).toBe(true);
  });

  it('never touches data that already exists under the new name', async () => {
    await seedOldData();
    await mkdir(newDir());
    await writeFile(join(newDir(), 'settings.json'), '{"provider":"gemini"}');
    expect(migrateUserData(appData, 'Research Buddy', 'Agila')).toBe('none');
    expect(await readFile(join(newDir(), 'settings.json'), 'utf8')).toBe('{"provider":"gemini"}');
    expect(existsSync(join(newDir(), 'conversations'))).toBe(false);
  });

  it('logs instead of crashing when the data cannot be copied', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await seedOldData();
    await writeFile(newDir(), 'a file where the folder should be');
    expect(migrateUserData(appData, 'Research Buddy', 'Agila')).toBe('none');
    expect(warn).toHaveBeenCalledOnce();
    expect(existsSync(join(oldDir(), 'settings.json'))).toBe(true);
  });
});
