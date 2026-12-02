import { cpSync, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What the app keeps in its user data folder. "Local State" holds the key that unlocks saved
 * API keys on Windows, so it has to move together with settings.json.
 */
const appFiles = ['settings.json', 'window-state.json', 'history.json', 'conversations', 'Local State'];

export type MigrationResult = 'none' | 'moved' | 'copied';

/**
 * Moves the user data folder of the app's previous name (`<appData>/<from>`) to its new name
 * (`<appData>/<to>`) so settings, saved keys, and chats survive a rename. Runs before the app is
 * ready. It never overwrites data that already exists under the new name, and never throws.
 */
export function migrateUserData(appData: string, from: string, to: string): MigrationResult {
  const oldDir = join(appData, from);
  const newDir = join(appData, to);
  try {
    if (!existsSync(oldDir)) return 'none';
    if (!existsSync(newDir)) {
      try {
        renameSync(oldDir, newDir);
        return 'moved';
      } catch {
        // For example, files are locked because the old version is still running; copy instead.
      }
    }
    if (existsSync(join(newDir, 'settings.json')) || existsSync(join(newDir, 'conversations'))) return 'none';
    let copied = false;
    for (const name of appFiles) {
      const source = join(oldDir, name);
      if (!existsSync(source)) continue;
      cpSync(source, join(newDir, name), { recursive: true, force: false });
      copied = true;
    }
    return copied ? 'copied' : 'none';
  } catch (error) {
    console.warn(`Agila: could not move your data from "${oldDir}" to "${newDir}":`, error);
    return 'none';
  }
}
