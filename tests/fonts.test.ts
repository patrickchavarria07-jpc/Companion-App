import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../', import.meta.url);
const styles = readFileSync(new URL('src/styles.css', root), 'utf8');

/** Every `url('./fonts/...')` referenced by an @font-face rule. */
const fontUrls = [...styles.matchAll(/@font-face\s*\{[^}]*url\('(\.[^']+)'\)/g)].map(([, url]) => url);

describe('bundled fonts', () => {
  it('loads fonts from committed files, not a package import', () => {
    // A CSS @import of a package (or a bare specifier url) can fail to resolve depending on how
    // the project is installed or where it lives on disk, which breaks the whole stylesheet.
    expect(styles).not.toMatch(/@import\s+(?:url\()?['"]?@fontsource/);
    expect(styles).not.toMatch(/url\(\s*['"]?@fontsource/);
  });

  it('references font files that exist in the repository', () => {
    expect(fontUrls.length).toBeGreaterThanOrEqual(3);
    for (const url of fontUrls) {
      expect(existsSync(new URL('src/' + url.replace(/^\.\//, ''), root)), url).toBe(true);
    }
  });

  it('ships the OFL license for each bundled family', () => {
    for (const family of ['instrument-sans', 'newsreader', 'jetbrains-mono']) {
      expect(existsSync(new URL(`src/fonts/licenses/${family}-OFL.txt`, root)), family).toBe(true);
    }
  });

  it('declares the Claude-style role split', () => {
    expect(styles).toMatch(/--font-ui:\s*'Anthropic Sans',\s*'Instrument Sans Variable'/);
    expect(styles).toMatch(/--font-reply:\s*'Anthropic Serif',\s*'Newsreader Variable'/);
    expect(styles).toMatch(/--font-mono:\s*'Anthropic Mono',\s*'JetBrains Mono Variable'/);
    // Replies use the serif; interface copy keeps the sans.
    expect(styles).toMatch(/\.message\.assistant \.markdown\s*\{[^}]*font-family:\s*var\(--font-reply\)/);
  });
});
