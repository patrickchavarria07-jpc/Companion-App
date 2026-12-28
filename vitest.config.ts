import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const appVersion = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version;

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'node',
    // pdf.js parsing in tests/pdf.test.ts can take a few seconds on slow CI machines.
    testTimeout: 20_000,
  },
});
