# Making Agila lighter

Agila is an Electron app that bundles a Markdown/KaTeX renderer, a React UI, and a PDF text
extractor. This page records where the bytes and the idle memory actually go, what the project
already trims, and which further steps are worth taking (and what each one costs).

Everything below was measured from this repository with the commands at the end of the page.

## Where the weight is

| Part | Size | Notes |
|---|---|---|
| Electron framework | ~220 MB unpacked, ~90 MB installer | Chromium + Node + V8; the same for any Electron app |
| `pdfjs-dist` (production dependency) | 37.6 MB → **10.5 MB** | only the legacy build, cMaps, standard fonts, and wasm are used |
| Renderer bundle (`dist/`) | 2.1 MB → **1.1 MB** | app JS is 729 KB (225 KB gzip) of that |
| KaTeX font files | 1 138 KB / 59 files → **251 KB / 19 files** | woff2 only |
| `assets/themes/eagle.png` | 185 KB (384×384) → **55 KB** (192×192) | displayed at 51–78 px |

The framework is about 90% of the installed app, so the ceiling for "trim what we ship" work is
roughly 10%. Everything below the framework matters mostly for install time, disk, and how much
work the renderer does at startup.

## What this repository already does

- **KaTeX ships only `.woff2`.** `katex.min.css` lists `.woff2`, `.woff`, and `.ttf` for each of its
  20 faces; a small Vite plugin in `vite.config.ts` (`agila-katex-woff2`) drops the last two.
  Chromium is the only engine this app runs in, so nothing is lost.
- **Only part of `pdfjs-dist` is packaged.** `electron/pdf.ts` imports
  `pdfjs-dist/legacy/build/pdf.mjs`; the non-legacy build, the bundled viewers, TypeScript types, and
  all 20 MB of source maps are excluded in `package.json` → `build.files`. The extractor still sets
  `standardFontDataUrl`, `cMapUrl`, and `wasmUrl`, so those directories stay.
- **Installers are maximally compressed** (`build.compression: "maximum"`). This costs build time,
  not runtime.
- **The Cast/Media Router service is disabled** (`disable-features=MediaRouter` in `electron/main.ts`).
  It is enabled in every Electron app by default and is useless for a floating widget.
- **Development-only packages stay in `devDependencies`.** React, KaTeX, and the Markdown stack are
  bundled into `dist/` at build time, so `npm ci --omit=dev` would install only `pdfjs-dist`.

## Next step: defer what the welcome screen does not need

The renderer's single 729 KB chunk contains KaTeX (262 KB), React (222 KB), the
`react-markdown`/`remark`/`rehype` pipeline (172 KB), and the app (60 KB). A brand-new chat shows
none of it, and saved chats are rendered from `conversations/` on disk.

```tsx
// src/components/MessageList.tsx
const Markdown = lazy(() => import('../Markdown').then(module => ({ default: module.Markdown })));

// around the transcript (a plain-text fallback is enough for one frame):
<Suspense fallback={<div className="markdown plain">{answer}</div>}>
  …
</Suspense>
```

That removes roughly 470 KB from the first parse and makes the KaTeX/font work happen only when a
message actually needs it. Two caveats before doing it:

- `tests/markdown.test.tsx` and `tests/drawing.test.tsx` render `<Markdown>` with
  `renderToStaticMarkup`, which never runs effects. Math must keep working synchronously there, so
  either keep `Markdown` eager and lazy-load only the call site (as above), or rewrite those tests
  around `createRoot` + `await`.
- Anything loaded after first paint must still respect the CSP in `index.html`
  (`script-src 'self'`, `style-src 'self' 'unsafe-inline'`); dynamic imports from the bundle are fine.

Also worth trying: `speechSynthesis` is unused — if that ever changes, prefer Web Speech over another
dependency.

## Next step: idle memory

The app keeps one `BrowserWindow` alive for its whole life. Memory options, cheapest first:

| Change | Why | Trade-off |
|---|---|---|
| `webPreferences: { spellcheck: false }` | drops Chromium's spellchecker and its dictionary download | no squiggles in the composer |
| Destroy the window after N minutes in the tray, recreate on summon | an idle widget should not hold a renderer | loses the composer draft; chat reloads from disk |
| Drop `transparent: true` when the OS composites poorly (some X11/Wayland setups) | per-pixel alpha costs GPU memory and frame time | square widget corners |
| Ship only the themes you use | each theme adds assets and icon regeneration | fewer choices |

Nothing in the renderer polls. The only timers are a debounced conversation save (400 ms), the
streaming idle timeout, and 1.5 s "Copied" labels, so idle CPU is already near zero.

## Last resort: replace the shell

Electron is the only way to get a 220 MB framework here. If the target is "installs in seconds and
idles under 100 MB", the shell has to change:

- **Tauri 2** (Rust host + the OS WebView). Typically a 3–10 MB installer and roughly a third of the
  memory, because Chromium, Node, and V8 are no longer bundled. The cost is real: `electron/main.ts`
  (534 lines) plus `preload.ts` become Rust commands, and each privilege needs a plugin —
  `global-shortcut`, `clipboard-manager` (text and image), a screen-capture crate, `tray-icon`,
  `single-instance`, and a keyring-backed secret store instead of `safeStorage`. PDF extraction could
  move to a Rust crate, which removes `pdfjs-dist` entirely.
- **A thin native shell** (a `.NET`/Swift/GTK tray app hosting a WebView) is the same trade with less
  ecosystem support.

Both are rewrites of the privileged half of the app, so they are only worth it if the footprint is a
product requirement rather than a nice-to-have.

## Feature-level trims

Each feature has a fixed cost in bytes and in surface area:

| Removing | Saves |
|---|---|
| PDF attachments | 10.5 MB packaged, plus the `utilityProcess` and 60 s timeout |
| Math (KaTeX) | 251 KB of fonts, 262 KB of JS, 30 KB of CSS |
| Web search (Tavily) | no bytes, but one provider path and one key |
| `assets/themes/eagle.png` | 55 KB, plus the icon regeneration path |

## Measuring

```sh
npx vite build --configLoader runner   # then inspect dist/
du -sh dist dist/assets
find dist/assets -name '*.woff2' | wc -l

# what would ship from pdfjs-dist (same patterns as build.files)
npx electron-builder --dir             # writes an unpacked app to release/
```

`npm run dist` also verifies the packaging configuration. Before changing `build.files`, make sure
`npm run dist` still produces an app that can attach a PDF: the extractor needs
`legacy/build/pdf.mjs`, its worker, `standard_fonts/`, `cmaps/`, and `wasm/`.
