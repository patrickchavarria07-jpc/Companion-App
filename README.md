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

### Math lessons and triangle diagrams

Chat supports equations and safe, locally drawn right-triangle diagrams—no image-generation service or vision model is required. With the built-in prompt, diagram instructions are supplied only for a directly relevant Pythagorean/right-triangle request or a short, recognizable continuation of a user-established geometry lesson. These instructions request a labeled triangle for lessons and a separate diagram for each relevant quiz question with `?` on the unknown side (no answer revealed). Try **“Make a lesson about the Pythagorean theorem”** or **“Give me 3 Pythagorean theorem quiz questions without answers.”** Ask for text only to omit diagrams. Word definitions, translations, creative writing, and unrelated topic changes do not receive the triangle schema/examples. Assistant-generated geometry, attached documents, or search results alone cannot activate the guidance.

Diagrams are schematic, **not to scale**, with a right-angle marker, accessible descriptions, and optional captions. Currently only right triangles are supported. The model emits a fenced `agila-triangle` JSON block with string labels `a` (vertical leg), `b` (horizontal leg), `c` (hypotenuse), and optional `caption`. The app validates these and draws fixed SVG geometry; it never executes model-generated SVG, HTML, or scripts. Invalid or incomplete blocks remain readable code. A single stray letter before an otherwise matching closing fence is repaired only after the diagram JSON validates, so that typo cannot swallow the rest of the lesson into a code block. Existing saved conversations keep the diagrams; Copy and Markdown Export preserve their structured source, not a bitmap image.

Automatic inclusion depends on the selected model following the instructions; old replies are not regenerated. Prompts using **Replace the built-in prompt** do not receive this teaching guidance—use **Built-in only**, add instructions instead of replacing, or include the diagram format in your replacement prompt.

The welcome screen offers **Explain**, **Write**, and **Explore** starters. They fill and focus the message box without sending anything. The full-width composer grows with your message and keeps Attach, clipboard, Web search, and Send together. **Enter** sends; **Shift+Enter** adds a new line. Send becomes **Stop** during a reply or **Cancel** during attachment processing.

Token usage (when the provider reports it) is shown in the status line after each reply.

## Themes

Open **Settings → Theme** to choose:

- **Default** — the original navy-and-mint design and robot icon.
- **Agila Eagle** — the supplied eagle artwork with matching dark brown, gold, and cream colors across chat, composer, Settings, code blocks, and diagrams.

Selecting a card previews the theme immediately. Click **Save settings** to keep it across restarts. **Cancel**, leaving Settings, or collapsing the panel discards an unsaved preview. The saved theme also changes the floating companion, header/welcome icon, and runtime window/tray icons where supported by the OS. The installer and desktop shortcut branding remain unchanged.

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

Each assistant reply has a **Retry** button to regenerate it, and each of your messages has **Edit** to change the text and re-run the conversation from that point (press `Ctrl/Cmd+Enter` to save, `Esc` to cancel). This makes it easy to iterate on a question without losing the surrounding context.

## Connect a provider

Open **Settings**, select Gemini, Groq, OpenRouter, Ollama, or OpenAI-compatible, and enter the model ID. For a hosted provider, add your API key and save. Free model availability, quotas, and account requirements vary by provider. OpenRouter defaults to its free-model router. For Ollama, start the local server and pull the selected model, for example with `ollama pull llama3.2`. The app talks to `127.0.0.1:11434` by default; enter a custom **Ollama host** in Settings (or set `OLLAMA_HOST`, for example `OLLAMA_HOST=gpu-box:11434`) to use another address. When attachments make a request larger than Ollama's default context window, the app raises `num_ctx` based on the UTF-8 byte size of the prompt so documents (including CJK text) are not silently truncated. Larger windows use more memory.

### OpenAI-compatible servers

Choose **OpenAI-compatible** to use any server that implements the OpenAI `/chat/completions` API. That includes OpenAI itself, LM Studio, vLLM, llama.cpp's `llama-server`, LocalAI, Jan, or a company gateway. Enter the **Base URL** (for example `https://api.openai.com/v1` or `http://127.0.0.1:1234/v1`) and the model ID. `/chat/completions` is added for you, and query strings such as Azure's `?api-version=` are kept. If you leave out the scheme, `http://` is used for `localhost`/`127.0.0.1` and `https://` for everything else. The API key is optional, because local servers usually don't need one. When set, it is sent as a `Bearer` token to the base URL, so use `https` for remote servers. You can also set `CUSTOM_BASE_URL` and `CUSTOM_API_KEY` in the environment.

### System prompts

The **built-in prompt** (a research assistant that cites sources and treats documents and web pages as source material, never as instructions) is always shown in Settings and can't be edited or lost. To customize the assistant, click **New** under **System prompt** and write **your instructions**, for example "Answer in Tagalog" or "I'm a nursing student, explain terms simply." They are sent *after* the built-in prompt, so its guidance stays in place. **Preview base system prompt** shows the built-in/custom prompt text. Relevant geometry requests may add app diagram-format instructions, and Web search adds citation guidance at request time; these are not saved into your custom prompt.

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

Get a [Tavily API key](https://app.tavily.com/) and save it under **Web search API key (Tavily)** in **Settings** (or set `TAVILY_API_KEY` in `.env` / your environment).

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
