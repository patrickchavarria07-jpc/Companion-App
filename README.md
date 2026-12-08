# Agila

**Always-on Guide, Insight & Logical Assistant.** *Agila* is Filipino for "eagle".

Agila is a floating Electron desktop companion for asking questions, searching the web, and analyzing images (`.png`, `.jpg`, `.webp`, `.gif`, `.bmp`, screenshots), PDF, or plain-text research files (`.pdf`, `.txt`, `.md`, `.csv`, `.tsv`, `.json`, `.bib`, `.tex`, `.yaml`, `.log`). (The repository is named Companion-App. The app was previously called Research Buddy; see [Renamed from Research Buddy](#renamed-from-research-buddy).)

## Run locally

Use Node.js 22.13 or later and npm. From the project folder, run:

```sh
npm install
npm run dev
```

On Windows PowerShell, use `npm.cmd` if script execution is disabled.

Drag the bot to move it. Click it (or press `Ctrl+Shift+Space` / `Cmd+Shift+Space`) to open or toggle chat, and drag the panel by its header. Press `Escape` to close Settings or collapse the panel. Use the system tray icon (or the **Hide to tray** option when closing) to hide the floating widget temporarily without losing your active session.

Drop a PDF, image, or text file onto the bot or panel, or use the `＋` attachment button; click **Cancel** if you need to stop a slow extraction. Files with the same name from different folders are numbered, for example `notes (2).txt`. Once extraction finishes, ask a question or use **Summarize attachments**.

Replies are rendered as Markdown with one-click **Copy**, per-message delete (`×`), and **Export** (`.md`) for the whole conversation. Each fenced or indented code/prompt block also has its own **Copy** button: it copies only that snippet, preserving whitespace without its Markdown fences or surrounding prose. The button stays visible when long lines scroll sideways, shows **Copied** on success, and reports clipboard errors locally; the reply-level Copy still copies the whole message. Web links and inline `[1]` citations open in your default browser, and images appear as links rather than loading remote content. If you scroll up while a reply is streaming, the view stays where you are; use **↓ Latest** to jump back down.

### Math and diagrams

Chat supports equations and safe, locally drawn **triangles (right or general), circles, rectangles, sampled coordinate plots, and simple flowcharts**. No image-generation service or vision model is needed. Arithmetic is exact too: the app offers the model a `calculate` tool and evaluates it locally, so a percentage or a multi-step sum is computed by Agila rather than trusted to the model. Try:

- “Teach me the Pythagorean theorem” or “Give me 3 Pythagorean quiz questions without answers.”
- “Draw a circle with radius 5 cm.”
- “Show a rectangle with width 8 cm and unknown height.”
- “Graph y = x² from -3 to 3.”
- “Make a flowchart for checking an experiment's results.”

**The permanent system prompt contains no drawing schemas or triangle examples.** When using the built-in prompt, the app selects a compact format for the relevant user request or a recognizable short continuation, and sends only that format at request time—not the whole drawing catalog. Ordinary chat, definitions, translations, and unrelated topic changes receive no drawing guidance. Assistant output, attachments, and search results alone cannot activate it. Ask for **text only** or **no diagrams** to opt out. Selection is conservative and primarily English; explicit requests like the examples above work best. A request involving several diagram families currently gets one format, so request other types in separate turns.

The model describes a drawing using a fenced `agila-diagram` JSON block; app code validates the data and draws its own SVG. It never executes generated SVG, HTML, scripts, or image URLs, and plot expressions are evaluated by a small built-in arithmetic parser rather than `eval`. Invalid or partially streamed blocks stay readable, copyable code. Geometry figures are drawn to scale from the measurements the model gives; with no usable numbers they become labelled schematics. Plots evaluate the model's expressions exactly, or connect 2–80 supplied samples. Flowcharts support up to 10 nodes and 16 directed links, laid out vertically or left to right; complex networks can overlap. See [the drawing format](docs/diagrams.md) for supported fields and limits.

**Arithmetic is computed locally.** For any calculation, the model can call a `calculate` tool; Agila evaluates the expression with the same closed parser the plotter uses (no `eval`) and feeds the exact result back, so the number in the answer is the computed one. This needs a model that supports tool calling — most Gemini, OpenAI-compatible, and Ollama models do; if a provider rejects the tool, Agila quietly drops it and replies normally.

Old `agila-triangle` blocks still render unchanged. Existing conversations are not regenerated. Copy and Markdown Export preserve structured source, not bitmap images. A single stray letter before a closing fence is repaired only for complete, validated diagram data. Automatic drawing depends on the selected model following the format; **Replace the built-in prompt** disables automatic format guidance but does not disable rendering.

The welcome screen offers **Explain**, **Write**, and **Explore** starters. They fill and focus the message box without sending anything. The full-width composer grows with your message and keeps Attach, clipboard, Web search, and Send together. **Enter** sends; **Shift+Enter** adds a new line. Send becomes **Stop** during a reply or **Cancel** during attachment processing.

Token usage (when the provider reports it) is shown in the status line after each reply.

## Settings

Settings is split into four pages — **Chat**, **Replies**, **Appearance**, and **System prompt** — so the connection fields, the reveal controls, the theme picker, and the prompt editor each get room to breathe.

- **Chat** — provider, model, API key, OpenAI-compatible base URL or Ollama host, and the optional Web search key.
- **Replies** — text reveal speed, with a sample that plays at the chosen pace, and reply animation.
- **Appearance** — the theme cards.
- **System prompt** — the built-in prompt and your saved prompts.

Every page shares one draft. The footer shows **Unsaved changes** once anything differs from what is saved, and **Save settings** / **Cancel** stay pinned at the bottom of the window whichever page you are on. Cancel, leaving Settings, or collapsing the panel discards the draft, including a theme preview.

## Themes

Open **Settings → Appearance** to choose:

- **Default** — the original navy-and-mint design and robot icon.
- **Agila Eagle** — the supplied eagle artwork with matching dark brown, gold, and cream colors across chat, composer, Settings, code blocks, and diagrams.

Selecting a card on the **Appearance** page previews the theme immediately. Click **Save settings** to keep it across restarts. **Cancel**, leaving Settings, or collapsing the panel discards an unsaved preview. The saved theme also changes the floating companion, header/welcome icon, and runtime window/tray icons where supported by the OS. The installer and desktop shortcut branding remain unchanged.

Theme choice is global and independent of provider or custom system prompt. Existing installations start with Default; no API key, model change, or image-generation service is needed. The eagle asset is bundled locally, so themes also work offline.

## Multiple chats

Every conversation is **saved automatically** (debounced, to `conversations/` in the OS userData directory) and the one you had open comes back when you relaunch. **New chat** starts a fresh conversation and keeps the previous one. Open **Chats** (`☰` in the header) to see all saved conversations, newest first. From there you can search them by title, switch between them, rename one, or delete it (you're asked to confirm). New chats are titled from your first question.

Documents stay in memory only and remain attached when you switch chats. After a restart, or when you open a chat that used documents you no longer have attached, a banner lists the files to re-attach. If you're upgrading from a version that kept a single `history.json`, that conversation moves into Chats automatically.

## Ask about what you're reading

Select any text anywhere on your desktop and press `Ctrl+Shift+C` (or `Cmd+Shift+C`), or pick **Ask about clipboard** from the tray menu, or click the **⧉** button in the composer. The selected or copied text is dropped into the composer so you can ask Agila about it without leaving your current window. The floating widget is built for exactly this: ask about whatever you just highlighted.

If the clipboard holds an **image** instead of text (for example after `Win+Shift+S`, `Cmd+Ctrl+Shift+4`, or **Copy image** in a browser), the same shortcut, tray item, or **⧉** button adds it to your next message as a picture. You can also paste a screenshot straight into the message box with `Ctrl/Cmd+V`.

## Images, charts, and screenshots

Drop or attach images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp`), or paste them, and ask about them: describe a figure, read a chart's values, transcribe a table or handwritten note, explain a diagram, or compare two screenshots. Images are sent to the model **as pictures** (not OCR text), so this needs a **vision-capable model**:

- **Gemini**: the default `gemini-3.5-flash` reads images.
- **Ollama**: a vision model such as `llama3.2-vision`, `gemma3`, `qwen2.5vl`, or `llava`. The default `llama3.2` is text-only.
- **Groq / OpenRouter / OpenAI-compatible**: pick a model whose provider page lists image input (for example `gpt-4o-mini` on OpenAI, or a vision model loaded in LM Studio). Groq's default `openai/gpt-oss-20b` is text-only.

Images belong to the **message you send them with**. A dropped, picked, or pasted image appears as a thumbnail above the message box. Remove it with `×`, or press **Send**, with or without a question. Once sent, it moves into your message bubble in the chat, where you can click it to enlarge it, and the message box is clear again. With no question typed, the model is asked to describe the image.

Follow-up questions can still refer to earlier pictures. Each request re-sends the most recent images on the turns they came from, up to 10 images or 12 MB in total. Older ones are left out, and the model is told which. If the model rejects images, the error tells you to switch to a vision model.

Each image is decoded in the sandboxed renderer and re-encoded as a JPEG, downscaled to at most 2048 px on the longest side and 3 MB. Re-encoding also strips EXIF metadata such as GPS location. The first frame of an animated GIF is used. Pictures stay in memory only. Saved chats keep just the image name and size, so after a restart a chat shows a "Not kept after restart" placeholder. Attach the image again to ask about it.

## Refine replies

Each reply and each of your own messages carries icon tools: **Copy** copies the text as it appears on screen — math included — rather than the raw Markdown source, so no stray `$` delimiters or `**` markers; **Retry** on a reply regenerates it; **Edit** on your own message changes the text and re-runs the conversation from that point (press `Ctrl/Cmd+Enter` to save, `Esc` to cancel). Hover any tool for its name. This makes it easy to iterate on a question without losing the surrounding context.

## Connect a provider

Open **Settings → Chat**, select Gemini, Groq, OpenRouter, Ollama, or OpenAI-compatible, and enter the model ID. For a hosted provider, add your API key and save. Free model availability, quotas, and account requirements vary by provider. OpenRouter defaults to its free-model router. For Ollama, start the local server and pull the selected model, for example with `ollama pull llama3.2`. The app talks to `127.0.0.1:11434` by default; enter a custom **Ollama host** in Settings (or set `OLLAMA_HOST`, for example `OLLAMA_HOST=gpu-box:11434`) to use another address. When attachments make a request larger than Ollama's default context window, the app raises `num_ctx` based on the UTF-8 byte size of the prompt so documents (including CJK text) are not silently truncated. Larger windows use more memory.

### OpenAI-compatible servers

Choose **OpenAI-compatible** to use any server that implements the OpenAI `/chat/completions` API. That includes OpenAI itself, LM Studio, vLLM, llama.cpp's `llama-server`, LocalAI, Jan, or a company gateway. Enter the **Base URL** (for example `https://api.openai.com/v1` or `http://127.0.0.1:1234/v1`) and the model ID. `/chat/completions` is added for you, and query strings such as Azure's `?api-version=` are kept. If you leave out the scheme, `http://` is used for `localhost`/`127.0.0.1` and `https://` for everything else. The API key is optional, because local servers usually don't need one. When set, it is sent as a `Bearer` token to the base URL, so use `https` for remote servers. You can also set `CUSTOM_BASE_URL` and `CUSTOM_API_KEY` in the environment.

### System prompts

The **built-in prompt** (a warm, curious assistant who answers the actual question first, then teaches or tells a story like a smart friend, and reaches for the calculator for any arithmetic) is always shown on the **System prompt** page of Settings and can't be edited or lost. To customize the assistant, click **New** under **System prompt** and write **your instructions**, for example "Answer in Tagalog" or "I'm a nursing student, explain terms simply." They are sent *after* the built-in prompt, so its guidance stays in place. **Preview base system prompt** shows the built-in/custom prompt text. Relevant drawing requests or geometry turns may add one compact app diagram format, and Web search adds citation guidance at request time; these are not saved into your custom prompt.

You can save up to 20 prompts and pick one from the list, or choose **Built-in only**. Use **Duplicate** to make a variant and **Delete** to remove one. Saved prompts apply to every provider. Check **Replace the built-in prompt** only when you want a completely different assistant, because the built-in rules are then not sent. Changes apply when you click **Save settings**.

Custom prompts from earlier versions, which replaced the built-in prompt for one provider, are kept as saved prompts named "My prompt" with **Replace** checked. The one you were using stays selected, so the app behaves as before.

[Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing) · [Groq models](https://console.groq.com/docs/models) · [OpenRouter free router](https://openrouter.ai/openrouter/free) · [Ollama API](https://github.com/ollama/ollama/blob/main/docs/api.md)

The app stores provider and Tavily keys encrypted with Electron `safeStorage` in `settings.json` in the OS userData directory (`%APPDATA%\Agila` on Windows, `~/Library/Application Support/Agila` on macOS, `~/.config/Agila` on Linux). On Linux, persistent key storage requires an available system keyring. If the settings file becomes unreadable, the app moves it aside as `settings.json.corrupt-<timestamp>`, starts with defaults, and shows an alert prompting you to re-enter saved keys.

### Renamed from Research Buddy

On first launch, Agila moves the old `Research Buddy` data folder to the `Agila` folder, so your settings, saved prompts, chats, and widget position carry over. If the old version is still running and its files are locked, it copies them instead and leaves the old folder in place. It never overwrites data that already exists in the `Agila` folder. The installer keeps the same app ID, so on Windows installing Agila upgrades Research Buddy instead of installing alongside it.

On Windows, saved API keys keep working after the move. On macOS and Linux, the system keychain stores the unlock key under the app's name, so you may see "Could not unlock your saved API key". If so, enter your keys again in Settings once.

The app also reads `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `CUSTOM_API_KEY`, and `TAVILY_API_KEY` from the environment, in both development and packaged builds. Settings shows when an environment key is in use, and a key saved in Settings takes precedence. In development (`npm run dev`), the app also loads these from a `.env` file; copy `.env.example` to get started.

Chats are saved automatically and the open one is restored the next time you open the app. Attached documents live in memory until you quit or reload the window, and stay available when you start or switch chats. Attachments totaling up to 60,000 characters are placed at the start of the conversation so follow-up questions can reuse provider/Ollama KV caches; larger documents (up to 300,000 characters per document and 600,000 characters across up to 10 attachments) automatically select up to 60,000 characters of the most relevant pages or sections per question.

PDFs need a readable text layer. Run OCR separately for scanned PDFs, then attach the resulting file. The app accepts up to 10 attachments, files up to 20 MB, and PDFs up to 300 pages. Up to 100 recent messages / 100,000 conversation characters are sent per turn, automatically omitting older turns when a long conversation grows past the limit. PDFs are parsed in an isolated utility process that can be cancelled at any time and is stopped after 60 seconds. If a model sends nothing for 2 minutes, the request stops and keeps any partial reply.

## Search the web

Get a [Tavily API key](https://app.tavily.com/) and save it under **Web search API key (Tavily)** on the **Chat** page of Settings (or set `TAVILY_API_KEY` in `.env` / your environment).

Turn on **Web search** in the composer toolbar, then type a question and click **Send** or press **Enter**. The mint highlight and dot indicate that search is on; clicking the toggle does not send a message. Short follow-up questions automatically include topic context from your previous turn, and questions longer than 400 characters are condensed into a 400-character search query while sending your full prompt to the chat model. The selected chat model receives 1-indexed excerpts from up to five results alongside your chat context. Inline citations like `[1]` and the **Web sources** list below the reply open directly in your browser. The toggle stays on for subsequent messages and chat switches while the panel remains open. Switch it off for regular chat; collapsing and reopening the panel resets it to off. With it off, **Send** and Enter use regular chat. A Tavily key is required to enable the toggle; hover it for details. Each search uses one basic Tavily search credit.

## Develop

```sh
npm run dev       # hot reload: UI edits update in place, main-process edits restart the app
npm test          # unit and component tests (Vitest)
npm run lint      # ESLint
npm run typecheck # renderer and Electron TypeScript projects
```

The code is split into `electron/` (main process: window, tray, IPC handlers, chat preparation, providers, settings, document extraction), `electron/preload.ts` (the `window.buddy` bridge), `src/` (React UI), and `shared/protocol.ts` (types and helpers shared across the IPC boundary). Tests live in `tests/`. CI (`.github/workflows/ci.yml`) runs lint, tests, the build, and a production dependency audit, then packages and verifies an unpacked app on Windows, macOS, and Linux.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the development workflow and pull request checklist, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for processes, IPC channels, and the security model.

## Build

```sh
npm run build
npm start
npm run dist
```

`build` cleans old output, type-checks, and compiles the Electron and React code. `start` builds and then runs the app. `dist` packages the app into `release/` with an NSIS installer on Windows, a DMG on macOS, or an AppImage on Linux. Build on the target OS for release packaging. Packaged builds unpack `pdfjs-dist` for the isolated utility process, disable Electron's `RunAsNode`, `NODE_OPTIONS`, and inspector fuses, and only load the app from its asar archive. Code signing and notarization are not configured yet. On Linux the widget uses X11, or XWayland on Wayland desktops, for programmatic window positioning. Always-on-top behavior can depend on the window manager.

## Releasing

The Windows installer is built by [`.github/workflows/release.yml`](.github/workflows/release.yml). Push a tag whose name matches the `version` in `package.json` and the release is published with the installer attached:

```sh
npm version 1.0.1        # bumps package.json + package-lock.json and creates tag v1.0.1
git push origin main --follow-tags
```

Then download **`Agila Setup 1.0.1.exe`** from the release's **Assets** section. To build without tagging, run it by hand: **Actions → Release → Run workflow**, and take the installer from that run's artifacts.

Building on your own Windows machine produces the same file:

```sh
npm ci
npm run dist             # -> release/Agila Setup 1.0.1.exe
```

The installer is **not code-signed**, so Windows shows an "unknown publisher" / SmartScreen warning the first time it runs. Signing needs a code-signing certificate: set `WIN_CSC_LINK` to a PFX and `WIN_CSC_KEY_PASSWORD` to its password (repository secrets for CI). The `mac` and `linux` targets are configured in `package.json` but are not part of the release workflow yet.

### Updating an installed copy

The installed app updates itself. `electron/updater.ts` points `electron-updater` at this repository's GitHub releases with `autoUpdater.setFeedURL({ provider: "github", owner: "patrickchavarria07-jpc", repo: "Companion-App" })`, which serves the same `latest.yml` the release workflow uploads. Keep that `owner`/`repo` in step with the `publish` block in `package.json`.

About ten seconds after launch the app checks the GitHub releases; if a newer one exists a banner appears with **Download**, and once it has downloaded, **Restart to install**. The tray menu also has **Check for updates**.

Nothing is downloaded or installed without a click, and a check failure shows a dismissible notice rather than a silent failure. Development builds never check — there is no packaged feed next to `npm run dev`. The **portable** exe has no updater — it must be replaced by hand.

To release an update, bump the version and push a matching tag: `npm version 1.0.1 && git push origin main --follow-tags`. Everyone running 1.0.0 sees the banner within seconds of their next launch.

## Troubleshooting

- **"Unlock or configure your system keyring" on Linux.** Saving a key needs a Secret Service keyring, such as GNOME Keyring or KWallet. Install one and unlock it, or set the provider's `*_API_KEY` environment variable instead.
- **"Could not unlock your saved API key".** The keyring that encrypted the key is unavailable or has changed. Unlock it, or enter the key again in Settings.
- **Settings were reset.** The settings file was unreadable. An in-app warning alerts you when this happens, and the old copy is saved next to the new one as `settings.json.corrupt-<timestamp>` (see the folders above).
- **The widget doesn't appear or can't be positioned on Linux.** The app runs through X11. On Wayland, make sure XWayland is available. Always-on-top behavior depends on the window manager.
- **The widget is off-screen after unplugging a monitor.** Agila listens for display changes and pulls the widget onto the nearest active display automatically. To reset the saved position manually, delete `window-state.json` from the settings folder.
- **"Could not connect to Ollama".** Start Ollama (`ollama serve`), check **Ollama host** in Settings (or `OLLAMA_HOST`), and pull the model you selected.
- **"No readable text found".** The PDF is probably scanned. Run OCR on it first.
- **Rate limit or credits errors.** Free tiers have quotas. Wait, pick another model, or remove unused attachments.

## License

[MIT](LICENSE)
