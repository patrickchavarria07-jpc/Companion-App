# Agila

**Always-on Guide, Insight & Logical Assistant.** *Agila* is Filipino for "eagle".

Agila is a floating Electron desktop companion for asking questions, searching the web, and analyzing images, PDFs, and plain-text research files. The repository is named Companion-App; the app was previously called Research Buddy (see [Renamed from Research Buddy](#renamed-from-research-buddy)).

## Quick start

Use Node.js 22.13 or later and npm:

```sh
npm install
npm run dev
```

On Windows PowerShell, use `npm.cmd` if script execution is disabled.

| Command | What it does |
| --- | --- |
| `npm run dev` | Hot reload: UI edits update in place, main-process edits restart the app |
| `npm test` | Unit and component tests (Vitest) |
| `npm run lint` | ESLint |
| `npm run typecheck` | Renderer and Electron TypeScript projects |
| `npm run build` | Clean, type-check, and build the app |
| `npm start` | Build, then run the app |
| `npm run dist` | Package into `release/` (NSIS on Windows, DMG on macOS, AppImage on Linux) |

## Using Agila

- **The widget** — drag the bot to move it. Click it, or press `Ctrl+Shift+Space` / `Cmd+Shift+Space`, to open or toggle chat; drag the panel by its header. `Escape` closes Settings or collapses the panel. Hide it to the system tray to keep your session alive.
- **Chats** — every conversation is saved automatically and the open one returns on relaunch. **Chats** (`☰`) lists them newest first; search, rename, or delete. **New chat** keeps the previous one.
- **Composer** — `Enter` sends, `Shift+Enter` adds a line. Send becomes **Stop** during a reply or **Cancel** during extraction. The welcome screen offers **Explain**, **Write**, and **Explore** starters that fill the box without sending. **Export** saves the conversation as Markdown.
- **Agent mode** — choose a local Git repository. Editing tasks run in a separate worktree when the checkout is clean; if it has uncommitted changes, read-only questions can inspect your current files without modifying them, while edits require you to commit or stash first. Agent transcripts are saved separately from Chat history; reopening a transcript does not restore its workspace or task context. Agent work happens on an `agila/…` branch in a temporary worktree under the app's data folder, so your checkout and your current branch stay untouched until you decide. Review the change file by file, each with its own diff and a **Revert this file** action, then choose **Apply changes locally** to copy verified edits into your checkout as unstaged changes (no GitHub, commit, or push required). **Create PR** is a separate, optional GitHub publishing workflow: it commits to the agent branch, pushes only that branch, and opens the pull request against the branch you started from, so your own branch is never pushed and the checkout is not updated. It is refused when the change touches `.github/workflows`, and it checks your GitHub CLI login and remote before committing. After publishing, **Refresh status** re-reads the pull request from GitHub (state, mergeability, and status checks); merging is refused while GitHub reports conflicts, failing checks, or a closed pull request. Discarding, or quitting and relaunching, removes the worktree and its branch; leftover worktrees from an earlier run are cleaned up at startup. The Agent reads and writes only files Git tracks or does not ignore, so `.gitignore`-excluded output and untracked secrets stay out of the model, and known secret filenames are always blocked. Project checks cover npm, Cargo, Go, Python (pytest), and Deno projects — Agila lists the checks this repository supports and names anything else a check will run (npm lifecycle hooks, `build.rs`, `conftest.py`) in the approval dialog. npm checks reuse the `node_modules` already installed in your checkout, linked into the worktree without being copied or committed. The Agent can search the repository (`search_files`), read several files at once (`read_files`), read history and diffs (`git_status`, `git_log`, `git_diff` including untracked files), and it is given your `AGENTS.md`, `CLAUDE.md`, `.cursorrules`, or Copilot instructions as untrusted project conventions.
- **GitHub repositories** — in Agent mode, choose **GitHub** to connect using GitHub CLI. Install `gh` and run `gh auth login --hostname github.com` in a terminal first. Refresh the repository dropdown, then either link an existing local checkout (its `origin` must match) or clone a new copy into a folder you choose. Agila does not save your GitHub token; cloning private repositories also requires working Git credentials. Changes are never published until you explicitly create a PR.
- **Push-to-talk** — with Gemini selected, hold the microphone button and release to send; `Ctrl/Cmd+Shift+V` toggles recording from anywhere, and `Escape` cancels. Gemini receives the WebM audio directly, with concise replies requested by default; recordings are capped at two minutes/15 MiB and aren't saved to conversation history. Other providers show why voice input is unavailable. If Gemini times out, try a shorter recording or retry.
- **Ask about what you're reading** — `Ctrl/Cmd+Shift+C`, the tray's **Ask about clipboard**, or the composer's **⧉** button drops selected or copied text (or a clipboard image) into your next message. Paste screenshots with `Ctrl/Cmd+V`.
- **Eagle Eye** — `Ctrl/Cmd+Shift+E`, the tray's **Eagle Eye (Capture region)**, or the composer's capture button dims the screen. Drag a region to add it as an image to your next message. `Esc` or right-click cancels. Next to the capture, choose **Explain**, **Copy text**, or **Translate** (into English). These actions use your selected vision model. **Copy text** puts the transcription on your clipboard and keeps the image in the composer.
- **Attachments** — drop a PDF, Office file, image, or text file onto the bot or panel, or use **＋**. Agila reads Word document text (`.docx`), Excel cell data and saved formula results by worksheet (`.xlsx`), and PowerPoint slide text in presentation order (`.pptx`). Text formats: `.txt`, `.md`, `.markdown`, `.csv`, `.tsv`, `.json`, `.bib`, `.tex`, `.yaml`, `.yml`, `.log`. Images: `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp`. Files with the same name are numbered (`notes (2).txt`). Limits: 10 attachments, 20 MB per file, 300 PDF pages, 300,000 characters per document and 600,000 across all. Up to 60,000 characters are sent inline with each request. Larger attachments contribute the most relevant pages or sections. PDFs need a text layer (run OCR on scans first).
- **Refine replies** — replies render as Markdown with **Copy**, **Retry**, and per-message delete; your own messages can be **Edit**ed and re-run from that point (`Ctrl/Cmd+Enter` saves). Each code block copies on its own, preserving whitespace. Links and `[1]` citations open in your browser. Token usage appears after a reply when the provider reports it, and **↓ Latest** jumps back down while a reply streams.
- **Themes** — **Settings → Appearance** switches between **Default** (navy-and-mint) and **Agila Eagle** (dark brown, gold, cream). Preview is instant; **Save settings** keeps it. Themes are bundled and work offline.
- **Settings** — five pages share one draft: **Chat** (provider, model, keys, host, base URL), **Replies** (text speed with a live sample, and reply animation that can follow the OS reduce-motion setting), **Diagrams** (when figures are drawn), **Appearance** (theme cards), and **System prompt**. The footer shows **Unsaved changes**; **Save settings** and **Cancel** stay pinned. Leaving Settings discards the draft, including theme and text-speed previews.

## Math and diagrams

Arithmetic is computed, not guessed: the model calls a `calculate` tool that Agila evaluates locally with a closed parser (no `eval`), and the exact result is written back into the answer.

Chat also draws **triangles, circles, rectangles, sampled plots, and simple flowcharts** locally from fenced `agila-diagram` JSON — no image service or vision model. Only the compact format relevant to a request is sent at request time, and the permanent prompt holds no drawing schemas. **Settings → Diagrams** chooses when figures are drawn: **On request** (the default — only when you ask to draw, show, plot, sketch, graph, or diagram something), **Automatic** (also on general math and geometry lessons), or **Off** (no drawing guidance, and diagram blocks render as code). In every mode, asking for "text only" or "no diagrams" opts out. When a figure disagrees with numbers in your question — a point drawn away from its stated coordinates, a triangle that is not right although you asked for one — Agila shows a visible warning instead of a confidently wrong picture. Output is validated, rendered as app-owned SVG, and copied or exported as source. See [docs/diagrams.md](docs/diagrams.md) for formats and limits.

## Images and vision

Images are sent to the model as pictures, so pick a vision-capable model: Gemini (the default reads images), an Ollama vision model such as `llama3.2-vision` or `gemma3`, or an image-capable model on Groq, OpenRouter, or an OpenAI-compatible server. Each image is decoded in the sandboxed renderer and re-encoded as a JPEG of at most 2048 px and 3 MB, which strips EXIF metadata. Up to 10 images or 12 MB travel per request; older ones are dropped and the model is told. A dropped or pasted image belongs to the next message and appears in the chat once sent. Pictures are never written to disk, so saved chats show a "Not kept after restart" placeholder.

## Providers

Open **Settings → Chat** and choose:

- **Gemini** — default model `gemini-3.8-flash`, with one-click model options in Settings.
- **Groq** — default `openai/gpt-oss-20b` (text only).
- **OpenRouter** — default `openrouter/free`.
- **Ollama** — default `llama3.2`, served from `127.0.0.1:11434`. Set a custom **Ollama host** or `OLLAMA_HOST` for another machine. `num_ctx` is raised automatically for large attachments.
- **OpenAI-compatible** — any `/chat/completions` server (OpenAI, LM Studio, vLLM, llama.cpp, LocalAI, Jan, a gateway). Enter the base URL (for example `https://api.openai.com/v1`); `/chat/completions` is appended and query strings are kept. The API key is optional because local servers rarely need one.

Hosted providers need an API key. Keys are stored encrypted with Electron `safeStorage` in `settings.json` in the OS userData folder (`%APPDATA%\Agila`, `~/Library/Application Support/Agila`, `~/.config/Agila`); on Linux this needs an unlocked keyring. `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `CUSTOM_API_KEY`, `CUSTOM_BASE_URL`, `TAVILY_API_KEY`, and `OLLAMA_HOST` act as fallbacks, and in development a `.env` file is read too. A readable `settings.json.corrupt-<timestamp>` copy is kept if the file is ever damaged.

The **built-in system prompt** is always available and cannot be edited or lost. Under **System prompt** you can save up to 20 custom prompts (sent after the built-in one), duplicate or delete them, or tick **Replace the built-in prompt** for a completely different assistant. Prompts apply to every provider.

## Search the web

Save a [Tavily](https://app.tavily.com/) key under **Web search API key (Tavily)**, turn on **Web search** in the composer, and send. Long passages are condensed into a 400-character query while your full message still reaches the model; replies cite up to five results as `[1]` and list **Web sources** below the answer. Each search uses one Tavily credit.

## Develop

The code is split into `electron/` (main process: window, tray, IPC, providers, settings, documents, capture, updates), `electron/preload.ts` (the `window.buddy` bridge), `src/` (React UI), and `shared/` (types, prompts, themes, and diagram/arithmetic parsers shared across the IPC boundary). Tests live in `tests/`.

CI (`.github/workflows/ci.yml`) runs lint, tests, the build, and a production dependency audit, then packages and verifies an unpacked app on Linux and Windows. See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for processes, IPC channels, and the security model.

## Build and release

`npm run build` cleans old output, type-checks, and compiles both the Electron and React code; `npm run dist` packages it into `release/`. Build on the target OS for release packaging. Packaged builds unpack `pdfjs-dist` for the isolated PDF process, disable Electron's `RunAsNode`, `NODE_OPTIONS`, and inspector fuses, and load the app only from its asar archive. Code signing and notarization are not configured; the Windows installer is unsigned, so SmartScreen warns on first run. On Linux the widget uses X11 (or XWayland), and always-on-top depends on the window manager.

Pushing a tag that matches `version` in `package.json` makes [`.github/workflows/release.yml`](.github/workflows/release.yml) publish a GitHub release with the NSIS installer attached:

```sh
npm version 1.0.1
git push origin main --follow-tags
```

Installed copies update themselves through `electron-updater`, which reads this repository's releases. About ten seconds after launch Agila checks for a newer version; a banner offers **Download**, then **Restart to install**, and the tray has **Check for updates**. Nothing installs without a click. Development builds never check, and the portable exe must be replaced by hand. Keep the `publish` block in `package.json` and `electron/updater.ts` pointed at the same owner and repo.

### Renamed from Research Buddy

On first launch Agila moves the old `Research Buddy` data folder to `Agila`, carrying over settings, saved prompts, chats, and window position without overwriting existing data. The installer keeps the same app ID, so installing Agila upgrades Research Buddy. On macOS and Linux the keyring entry is named after the app, so you may need to re-enter saved API keys once.

## Troubleshooting

- **"Unlock or configure your system keyring" / "Could not unlock your saved API key" (Linux).** Install and unlock a Secret Service keyring such as GNOME Keyring or KWallet, or use an environment key instead.
- **The widget is missing or misplaced on Linux.** Agila needs X11 or XWayland; always-on-top depends on the window manager. After unplugging a monitor, the widget moves to the nearest display; delete `window-state.json` in the settings folder to reset the saved position.
- **"Could not connect to Ollama".** Start Ollama, check the host in Settings, and pull the chosen model.
- **"No readable text found".** The PDF is probably scanned; run OCR first.
- **Rate limit or credit errors.** Free tiers have quotas — wait, switch models, or remove unused attachments.
- **Very slow or cut-off replies.** If a model sends nothing for two minutes the request stops and keeps any partial reply; the PDF reader is likewise stopped after 60 seconds.

## License

[MIT](LICENSE)
