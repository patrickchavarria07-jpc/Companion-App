import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { devCsp } from './vite.csp';

// The renderer has no Node access, so the release version from package.json is compiled in.
const appVersion = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version;

export default defineConfig({
  base: './',
  build: { rollupOptions: { input: { app: 'index.html', capture: 'capture.html' } } },
  // plugin-react enables Fast Refresh: component edits update in place without losing chat state.
  plugins: [react(), devCsp()],
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  server: { watch: { ignored: ['**/release/**', '**/dist-electron/**'] } },
});
