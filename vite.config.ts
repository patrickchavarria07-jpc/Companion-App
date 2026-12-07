import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { devCsp } from './vite.csp';

/**
 * KaTeX ships every face three times: `.woff2`, `.woff`, and `.ttf`. This app only ever runs in
 * Electron's Chromium, which reads `.woff2`, so the other copies are dead weight in `dist/`
 * (60 font files become 20, about 0.9 MB less to ship and unpack).
 */
const katexWoff2Only = (): Plugin => ({
  name: 'agila-katex-woff2',
  enforce: 'pre',
  transform(code, id) {
    const [file] = id.split('?');
    if (!file.endsWith('.css') || !file.replace(/\\/g, '/').includes('/katex/')) return;
    return code.replace(
      /src:url\(([^)]+\.woff2)\) format\("woff2"\),url\([^)]+\.woff\) format\("woff"\),url\([^)]+\.ttf\) format\("truetype"\)/g,
      'src:url($1) format("woff2")',
    );
  },
});

export default defineConfig({
  base: './',
  build: { rollupOptions: { input: { app: 'index.html', capture: 'capture.html' } } },
  // plugin-react enables Fast Refresh: component edits update in place without losing chat state.
  plugins: [react(), katexWoff2Only(), devCsp()],
  server: { watch: { ignored: ['**/release/**', '**/dist-electron/**'] } },
});
