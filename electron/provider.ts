import { models, requiresApiKey, type AudioPayload, type ChatMessage, type Settings, type ToolCall, type Usage } from '../shared/protocol';
import { calculatorName, calculatorSchema, runCalculator, toolExpression } from './calculator';
import { createNdjsonParser, createSseParser } from './stream';
import { isRecord, limits } from './validation';

const endpoints = {
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
};
export const defaultOllamaUrl = 'http://127.0.0.1:11434';
/** How long to wait for the first byte, and between later chunks, before giving up. */
const defaultIdleTimeoutMs = 120_000;
const maxAudioOutputTokens = 512;
const maxErrorBytes = 64 * 1024;

/** Coerces an unknown value into a finite number, or undefined when it isn't one. */
const toCount = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

type Format = 'gemini' | 'openai' | 'ollama';
type ErrorBody = { code?: number | string; message?: string; status?: string } | string;
/** A tool call as a provider reports it, before the name and arguments are validated. */
type RawToolCall = { id?: unknown; index?: unknown; function?: { name?: unknown; arguments?: unknown } };
type Packet = {
  error?: ErrorBody;
  message?: { content?: string; tool_calls?: RawToolCall[] } | string;
  choices?: {
    delta?: { content?: string | null; tool_calls?: RawToolCall[] };
    message?: { content?: string | null; tool_calls?: RawToolCall[] };
    finish_reason?: string | null;
  }[];
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean; functionCall?: { name?: unknown; args?: unknown } }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  prompt_eval_count?: number;
  eval_count?: number;
  done?: boolean;
  done_reason?: string;
};

export type ProviderSettings = Pick<Settings, 'provider' | 'model' | 'systemPrompt'> & {
  ollamaHost?: string;
  customBaseUrl?: string;
};
/** An attached image as sent to a provider (base64 JPEG). */
export type ChatImage = { name: string; mime: string; data: string };
/** A chat message that may carry images (only the first user turn of a request does). */
export type RequestMessage = ChatMessage & {
  images?: ChatImage[];
  audio?: AudioPayload;
  /** Provider-owned Gemini model parts, retained only for the current tool round trip. */
  geminiParts?: Record<string, unknown>[];
};
export type ProviderRequest = { format: Format; url: string; headers: Record<string, string>; body: unknown };
export type FunctionDeclaration = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};
export type AgentToolExecutor = (name: string, argumentsValue: Record<string, unknown>, signal: AbortSignal) => Promise<string>;
export type StreamOptions = {
  signal: AbortSignal;
  onText: (text: string) => void;
  idleTimeoutMs?: number;
  maxOutputCharacters?: number;
};
export class ProviderTimeoutError extends Error {}

/** Resolves the Ollama base URL from an `OLLAMA_HOST`-style value, following Ollama's own defaults. */
export function ollamaBaseUrl(value?: string): string {
  const raw = value?.trim();
  if (!raw) return defaultOllamaUrl;
  const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(raw);
  try {
    const url = new URL(hasScheme ? raw : 'http://' + raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error();
    // A server bound to all interfaces is reachable on loopback.
    if (url.hostname === '0.0.0.0') url.hostname = '127.0.0.1';
    if (url.hostname === '[::]') url.hostname = '[::1]';
    // No scheme and no explicit port means the Ollama default. `url.port` is empty when the URL
    // omits it, so this covers IPv6 literals like `[::1]:9000` and bare hosts alike without the
    // regex gymnastics the old host:port check required.
    if (!hasScheme && !url.port) url.port = '11434';
    return url.origin + url.pathname.replace(/\/+$/, '');
  } catch {
    throw new Error('OLLAMA_HOST is not a valid address. Use a value like 127.0.0.1:11434.');
  }
}

const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);

/**
 * Resolves the chat-completions endpoint for an OpenAI-compatible server from a base URL such as
 * `https://api.openai.com/v1`, `http://127.0.0.1:1234/v1`, or a full `…/chat/completions` URL.
 * A missing scheme defaults to `http://` for loopback addresses and `https://` everywhere else.
 * Query strings (for example Azure's `api-version`) are kept; credentials in the URL are rejected.
 */
export function customEndpoint(value?: string): string {
  const raw = value?.trim();
  if (!raw) {
    throw new Error('Add the base URL of your OpenAI-compatible server in Settings, for example http://127.0.0.1:1234/v1.');
  }
  const invalid = () => new Error('The OpenAI-compatible base URL is not valid. Use a value like https://api.openai.com/v1.');
  let url: URL;
  try {
    if (/^[a-z][a-z\d+.-]*:\/\//i.test(raw)) url = new URL(raw);
    else {
      const host = raw.split(/[/?#]/, 1)[0].replace(/:\d+$/, '').toLowerCase();
      url = new URL((loopbackHosts.has(host) ? 'http://' : 'https://') + raw);
    }
  } catch {
    throw invalid();
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password || !url.hostname) throw invalid();
  url.hash = '';
  const path = url.pathname.replace(/\/+$/, '');
  url.pathname = /\/chat\/completions$/i.test(path) ? path : path + '/chat/completions';
  return url.toString();
}

/**
 * Ollama silently truncates prompts that exceed its context window, which would drop attached
 * documents. `utf8Bytes` estimates token load (~3 UTF-8 bytes/token across Latin and CJK scripts).
 */
export function ollamaContextSize(utf8Bytes: number): number | undefined {
  const needed = Math.ceil(utf8Bytes / 3) + 2048;
  if (needed <= 4096) return undefined;
  let size = 8192;
  while (size < needed && size < 65_536) size *= 2;
  return size;
}

/** Rough per-image token cost used to size Ollama's context window (vision encoders use ~0.5–2k tokens). */
const imageContextBytes = 1_600 * 3;

export const visionHint = 'This model may not accept images. Choose a vision-capable model in Settings '
  + '(for example a Gemini model, llama3.2-vision or gemma3 on Ollama, or gpt-4o-mini), or start a new chat without images.';

/** Labels images in order so the model can refer to them by name. */
const imageLabel = (image: ChatImage) => 'Attached image: ' + image.name;

/** Parses a tool-call argument string, or undefined when it is not a JSON object. */
function toolArguments(args: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(args);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Maps the chat to Gemini `contents`, including the function call/response turns. */
function geminiContents(messages: RequestMessage[]): unknown[] {
  const contents: { role: string; parts: unknown[] }[] = [];
  for (const message of messages) {
    if (message.role === 'tool') {
      const response = { functionResponse: { name: message.name ?? '', response: { content: message.content } } };
      // Parallel function calls are answered together in a single user turn.
      const previous = contents[contents.length - 1];
      if (previous?.role === 'user' && previous.parts.every(part => isRecord(part) && 'functionResponse' in part)) {
        previous.parts.push(response);
      } else {
        contents.push({ role: 'user', parts: [response] });
      }
      continue;
    }
    if (message.role === 'assistant' && message.geminiParts) {
      // Gemini thought signatures are opaque and belong to the exact model parts returned by the API.
      contents.push({ role: 'model', parts: message.geminiParts });
      continue;
    }
    contents.push({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [
        ...(message.images ?? []).flatMap(image => [
          { text: imageLabel(image) },
          { inlineData: { mimeType: image.mime, data: image.data } },
        ]),
        ...(message.audio ? [{ inlineData: { mimeType: message.audio.mime, data: message.audio.data } }] : []),
        { text: message.content },
        ...(message.toolCalls ?? []).map(call => ({
          functionCall: { name: call.name, args: toolArguments(call.arguments) ?? {} },
        })),
      ],
    });
  }
  return contents;
}

/** Maps the chat to OpenAI-style `messages`, including `tool_calls` and `tool` results. */
function openAiMessages(systemPrompt: string | undefined, messages: RequestMessage[]): unknown[] {
  const out: unknown[] = [];
  if (systemPrompt) out.push({ role: 'system', content: systemPrompt });
  for (const { role, content, images, toolCalls, toolCallId } of messages) {
    if (role === 'tool') {
      out.push({ role: 'tool', ...(toolCallId ? { tool_call_id: toolCallId } : {}), content });
      continue;
    }
    if (toolCalls?.length) {
      out.push({
        role: 'assistant',
        content,
        tool_calls: toolCalls.map(call => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments },
        })),
      });
      continue;
    }
    out.push(images?.length
      ? {
        role,
        content: [
          ...images.flatMap(image => [
            { type: 'text', text: imageLabel(image) },
            { type: 'image_url', image_url: { url: 'data:' + image.mime + ';base64,' + image.data } },
          ]),
          { type: 'text', text: content },
        ],
      }
      : { role, content });
  }
  return out;
}

/** Maps the chat to Ollama `messages`, including `tool_calls` and `tool` results. */
function ollamaMessages(systemPrompt: string | undefined, messages: RequestMessage[]): unknown[] {
  const out: unknown[] = [];
  if (systemPrompt) out.push({ role: 'system', content: systemPrompt });
  for (const message of messages) {
    if (message.role === 'tool') {
      out.push({ role: 'tool', content: message.content });
      continue;
    }
    const { role, content, images } = message;
    if (message.toolCalls?.length) {
      out.push({
        role: 'assistant',
        content,
        tool_calls: message.toolCalls.map(call => ({
          function: { name: call.name, arguments: toolArguments(call.arguments) ?? call.arguments },
        })),
      });
      continue;
    }
    out.push(images?.length
      ? { role, content: images.map(imageLabel).join('\n') + '\n\n' + content, images: images.map(image => image.data) }
      : { role, content });
  }
  return out;
}

export function buildRequest(
  settings: ProviderSettings, key: string, messages: RequestMessage[],
  env: Record<string, string | undefined> = process.env, tools: boolean | readonly FunctionDeclaration[] = false,
): ProviderRequest {
  const { provider, model, systemPrompt, ollamaHost, customBaseUrl } = settings;
  const declarations = tools === true ? [calculatorSchema] : tools === false ? [] : [...tools];
  const hasTools = declarations.length > 0;
  const hasAudio = messages.some(message => message.audio !== undefined);
  if (provider !== 'gemini' && hasAudio) {
    throw new Error('Voice input requires Gemini.');
  }
  if (requiresApiKey(provider) && !key) throw new Error('Add an API key in Settings before sending a message.');
  if (!model.trim()) throw new Error('Enter a model ID in Settings before sending a message.');
  if (provider === 'gemini') {
    const modelId = model.replace(/^models\//, '');
    const lowThinking = modelId === models.gemini || (hasAudio && /^gemini-(?:3\.|4-)/.test(modelId));
    return {
      format: 'gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(modelId) + ':streamGenerateContent?alt=sse',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', 'x-goog-api-key': key },
      body: {
        // Keep the default model's replies fast; audio turns benefit from low thinking and a bounded reply too.
        // Compared against `models.gemini` so the default stays in sync.
        ...((lowThinking || hasAudio) && {
          generationConfig: {
            ...(lowThinking && { thinkingConfig: { thinkingLevel: 'LOW' } }),
            ...(hasAudio && { maxOutputTokens: maxAudioOutputTokens }),
          },
        }),
        systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
        contents: geminiContents(messages),
        ...(hasTools ? { tools: [{ functionDeclarations: declarations }] } : {}),
      },
    };
  }
  if (provider === 'ollama') {
    const bytes = [systemPrompt, ...messages.map(message => message.content)]
      .reduce((total, text) => total + Buffer.byteLength(text, 'utf8'), 0)
      + messages.reduce((total, message) => total + (message.images?.length ?? 0) * imageContextBytes, 0);
    const numCtx = ollamaContextSize(bytes);
    return {
      format: 'ollama',
      url: ollamaBaseUrl(ollamaHost?.trim() || env.OLLAMA_HOST) + '/api/chat',
      headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
      body: {
        model,
        stream: true,
        messages: ollamaMessages(systemPrompt, messages),
        ...(numCtx ? { options: { num_ctx: numCtx } } : {}),
        ...(hasTools ? { tools: declarations.map(declaration => ({ type: 'function', function: declaration })) } : {}),
      },
    };
  }
  const url = provider === 'custom' ? customEndpoint(customBaseUrl?.trim() || env.CUSTOM_BASE_URL) : endpoints[provider];
  return {
    format: 'openai',
    url,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      // Local OpenAI-compatible servers usually run without authentication.
      ...(key ? { Authorization: 'Bearer ' + key } : {}),
    },
    body: {
      model,
      stream: true,
      messages: openAiMessages(systemPrompt, messages),
      ...(hasTools ? { tools: declarations.map(declaration => ({ type: 'function', function: declaration })) } : {}),
    },
  };
}

function cleanDetail(message: string, key: string): string {
  let text = message.replace(/\s+/g, ' ').trim();
  if (key.length >= 8) text = text.split(key).join('[redacted]');
  return text.length > 300 ? text.slice(0, 297) + '…' : text;
}

/** Maps a provider failure to a user-facing error, keeping the provider's own message as detail. */
export function providerError(code: number | string | undefined, message = '', key = ''): Error {
  const status = Number(code);
  const detail = cleanDetail(message, key);
  // Keep the HTTP status on the error so callers can tell transient overload (503) from real failures.
  const error = (text: string) => Object.assign(
    new Error(detail ? text + '\nProvider message: ' + detail : text),
    { status },
  );
  if (status === 429) return error('Rate limit reached. Wait a moment or choose another model in Settings.');
  if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid/i.test(message)) {
    return error('The provider rejected access. Check your API key and model permissions in Settings.');
  }
  if (status === 402) return error('This model requires credits. Choose a free model in Settings.');
  if (status === 404) return error('Model unavailable. Check the model name and, for Ollama, pull it first.');
  if (status === 400 || status === 413) {
    return error('The provider rejected the request. Check the model name or shorten the conversation or attachments.');
  }
  return error('The provider returned an error' + (Number.isFinite(status) && status > 0 ? ' (HTTP ' + status + ')' : '') + '. Try again in a moment.');
}

const errorMessage = (error: ErrorBody | undefined) => typeof error === 'string' ? error : error?.message;
const errorCode = (error: ErrorBody | undefined) => typeof error === 'object' ? error.code : undefined;

function stopProblem(reason: string | undefined): 'truncated' | 'blocked' | undefined {
  const value = reason?.toLowerCase();
  if (value === 'length' || value === 'max_tokens') return 'truncated';
  if (value && ['content_filter', 'safety', 'recitation', 'blocklist', 'prohibited_content', 'spii', 'image_safety'].includes(value)) {
    return 'blocked';
  }
  return undefined;
}

/** Interprets provider packets, forwards text, and decides whether the reply ended cleanly. */
class Reply {
  received = false;
  finished = false;
  terminal = false;
  stopReason: string | undefined;
  /** Token accounting collected from provider-specific usage fields, when the provider reports any. */
  usage: Usage = {};
  private characters = 0;
  /** Tool calls the model asked for, keyed so streamed argument fragments accumulate. */
  private slots = new Map<string, ToolCall>();
  private callOrder = 0;
  /** Preserve signed model parts, in stream order, for Gemini tool continuation. */
  readonly geminiParts: Record<string, unknown>[] = [];
  private geminiPartCharacters = 0;

  /** The tool calls from this turn, in the order they arrived. */
  get toolCalls(): ToolCall[] {
    return [...this.slots.values()];
  }

  constructor(
    private readonly format: Format,
    private readonly onText: (text: string) => void,
    private readonly key: string,
    private readonly maxCharacters: number,
    private readonly hasAudio = false,
  ) {}

  consume(payload: string) {
    if (this.terminal) return;
    if (payload.trim() === '[DONE]') {
      this.finished = true;
      this.terminal = true;
      return;
    }
    const parsed: unknown = JSON.parse(payload);
    const packets = Array.isArray(parsed) ? parsed : [parsed];
    for (const entry of packets) {
      if (!isRecord(entry)) continue;
      this.consumePacket(entry as Packet);
    }
    this.summarizeUsage();
  }

  private consumePacket(packet: Packet) {
    if (packet.error) throw providerError(errorCode(packet.error), errorMessage(packet.error), this.key);
    let text: string | null | undefined;
    let reason: string | null | undefined;
    if (this.format === 'gemini') {
      const blocked = packet.promptFeedback?.blockReason;
      if (blocked) throw new Error('The provider blocked this request (' + blocked + '). Try rephrasing it.');
      const candidate = packet.candidates?.[0];
      for (const part of candidate?.content?.parts ?? []) {
        if (!isRecord(part)) continue;
        this.geminiPartCharacters += JSON.stringify(part).length;
        if (this.geminiPartCharacters > this.maxCharacters * 2) throw new Error('The response exceeded the maximum size limit.');
        this.geminiParts.push(part);
      }
      text = candidate?.content?.parts?.filter(part => !part.thought).map(part => part.text ?? '').join('');
      reason = candidate?.finishReason;
      const meta = isRecord(packet.usageMetadata) ? packet.usageMetadata : undefined;
      if (meta) {
        const prompt = toCount(meta.promptTokenCount);
        const completion = toCount(meta.candidatesTokenCount);
        const total = toCount(meta.totalTokenCount);
        if (prompt !== undefined) this.usage.promptTokens = prompt;
        if (completion !== undefined) this.usage.completionTokens = completion;
        if (total !== undefined) this.usage.totalTokens = total;
      }
    } else if (this.format === 'ollama') {
      text = typeof packet.message === 'object' ? packet.message.content : undefined;
      if (packet.done) {
        reason = packet.done_reason || 'stop';
        this.terminal = true;
      }
      const prompt = toCount(packet.prompt_eval_count);
      const completion = toCount(packet.eval_count);
      if (prompt !== undefined) this.usage.promptTokens = prompt;
      if (completion !== undefined) this.usage.completionTokens = completion;
    } else {
      const choice = packet.choices?.[0];
      if (choice?.finish_reason === 'error') throw providerError(undefined, '', this.key);
      text = choice?.delta?.content ?? choice?.message?.content;
      reason = choice?.finish_reason;
      const usage = isRecord(packet.usage) ? packet.usage : undefined;
      if (usage) {
        const prompt = toCount(usage.prompt_tokens);
        const completion = toCount(usage.completion_tokens);
        const total = toCount(usage.total_tokens);
        if (prompt !== undefined) this.usage.promptTokens = prompt;
        if (completion !== undefined) this.usage.completionTokens = completion;
        if (total !== undefined) this.usage.totalTokens = total;
      }
    }
    this.consumeTools(packet);
    if (reason) {
      this.finished = true;
      this.stopReason = reason;
    }
    if (text) {
      if (this.characters + text.length > this.maxCharacters) {
        const remaining = Math.max(0, this.maxCharacters - this.characters);
        if (remaining > 0) {
          this.received = true;
          this.characters += remaining;
          this.onText(text.slice(0, remaining));
        }
        throw new Error('The reply exceeded the maximum length limit. The partial response is shown above.');
      }
      this.received = true;
      this.characters += text.length;
      this.onText(text);
    }
  }

  /** Collects tool calls from a packet. Arguments arrive whole or in fragments, depending on the provider. */
  private consumeTools(packet: Packet) {
    if (this.format === 'gemini') {
      for (const part of packet.candidates?.[0]?.content?.parts ?? []) {
        if (!isRecord(part)) continue;
        const call = part.functionCall;
        if (!isRecord(call)) continue;
        const args = call.args;
        this.mergeSlot('gemini-' + this.callOrder++, '', typeof call.name === 'string' ? call.name : '',
          typeof args === 'string' ? args : JSON.stringify(args ?? {}), true);
      }
      return;
    }
    if (this.format === 'ollama') {
      const message = packet.message;
      for (const call of (isRecord(message) ? message.tool_calls : undefined) ?? []) {
        if (!isRecord(call)) continue;
        const fn = isRecord(call.function) ? call.function : undefined;
        const name = typeof fn?.name === 'string' ? fn.name : '';
        const args = fn?.arguments;
        // Whole calls with the same function name may have different arguments.
        const id = typeof call.id === 'string' ? call.id : '';
        this.mergeSlot(id ? 'ollama-id-' + id : 'ollama-' + this.callOrder++, id, name,
          args === undefined ? '' : typeof args === 'string' ? args : JSON.stringify(args), true);
      }
      return;
    }
    const choice = packet.choices?.[0];
    for (const call of choice?.delta?.tool_calls ?? choice?.message?.tool_calls ?? []) {
      if (!isRecord(call)) continue;
      const fn = isRecord(call.function) ? call.function : undefined;
      this.mergeSlot(String(typeof call.index === 'number' ? call.index : 0),
        typeof call.id === 'string' ? call.id : '', typeof fn?.name === 'string' ? fn.name : '',
        typeof fn?.arguments === 'string' ? fn.arguments : '');
    }
  }

  private mergeSlot(key: string, id: string, name: string, fragment: string, replace = false) {
    let slot = this.slots.get(key);
    if (!slot || replace) {
      slot = { id, name, arguments: '' };
      this.slots.set(key, slot);
    }
    if (id) slot.id = id;
    if (name) slot.name = name;
    slot.arguments += fragment;
  }

  end(streaming: boolean) {
    const problem = stopProblem(this.stopReason);
    // A turn that only requests a tool is complete: its result arrives in the next request.
    if (!this.received && !this.toolCalls.length) {
      if (problem === 'blocked') throw new Error('The provider blocked this reply (' + this.stopReason + '). Try rephrasing your request.');
      if (problem === 'truncated') throw new Error('The reply reached the model\'s output limit before finishing its response. Try a shorter question or another model.');
      if (this.hasAudio) throw new Error('Gemini returned no text for this voice message. Try a shorter or clearer recording, or repeat the request as text.');
      throw new Error('The model returned no text. Try rephrasing your request or choosing another model.');
    }
    if (problem === 'truncated') throw new Error('The reply reached the model\'s output limit and may be incomplete.');
    if (problem === 'blocked') throw new Error('The provider stopped this reply early (' + this.stopReason + '). The partial response is shown above.');
    if (streaming && !this.finished) throw new Error('The stream ended early. The partial response is shown above.');
  }

  /** Fills in a total when a provider reports prompt/completion counts but not a total. */
  private summarizeUsage() {
    if (this.usage.totalTokens === undefined &&
        this.usage.promptTokens !== undefined && this.usage.completionTokens !== undefined) {
      this.usage.totalTokens = this.usage.promptTokens + this.usage.completionTokens;
    }
  }
}

async function readBoundedText(response: Response, limit: number, onChunk: () => void): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let out = '';
  let bytes = 0;
  try {
    while (bytes < limit) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      onChunk();
      const slice = value.byteLength > limit - bytes ? value.subarray(0, limit - bytes) : value;
      out += decoder.decode(slice, { stream: true });
      bytes += slice.byteLength;
    }
    out += decoder.decode();
  } catch {
    return out;
  } finally {
    await reader.cancel().catch(() => {});
  }
  return out;
}

async function readErrorBody(response: Response, key: string, onChunk: () => void): Promise<Error> {
  const text = await readBoundedText(response, maxErrorBytes, onChunk);
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { parsed = undefined; }
  const root = Array.isArray(parsed) ? parsed[0] : parsed;
  const packet = isRecord(root) ? root as Packet : undefined;
  const message = errorMessage(packet?.error)
    || (typeof packet?.message === 'string' ? packet.message : '')
    || (parsed === undefined && !text.trimStart().startsWith('<') ? text : '');
  return providerError(response.status, message, key);
}

/** Adds a "choose a vision model" hint when a request with images is rejected in a way that suggests no image support. */
function withVisionHint(error: Error, status: number): Error {
  const looksVisual = /image|vision|multimodal|modalit|image_url|inline_?data/i.test(error.message);
  if (!looksVisual && ![400, 404, 415, 422].includes(status)) return error;
  return new Error(visionHint + '\n' + error.message, { cause: error });
}

/** Adds an audio-specific next step when Gemini rejects an inline recording. */
function withAudioHint(error: Error, status: number): Error {
  const looksAudio = /audio|mime.?type|modality|inline_?data/i.test(error.message);
  if (!looksAudio && ![413, 415].includes(status)) return error;
  return new Error(
    'Gemini could not process this voice message. Check that the selected model supports audio, or try a shorter recording.\n' + error.message,
    { cause: error },
  );
}

/** True when a provider refused the request over the tool definition, so a plain retry is worth trying. */
function isToolRejection(error: unknown): boolean {
  return error instanceof Error && /\btools?\b|\bfunctions?\b|functionDeclarations/i.test(error.message);
}

/** Appends the assistant tool-call turn and one result message per call. */
function toolTurn(
  calls: ToolCall[], geminiParts?: Record<string, unknown>[], responses?: readonly string[],
): RequestMessage[] {
  return [
    { role: 'assistant', content: '', toolCalls: calls, ...(geminiParts?.length ? { geminiParts } : {}) },
    ...calls.map((call, index) => ({
      role: 'tool' as const,
      name: call.name,
      toolCallId: call.id,
      content: responses?.[index] ?? (call.name === calculatorName
        ? runCalculator(toolExpression(call.arguments))
        : JSON.stringify({ ok: false, error: 'Unknown tool.' })),
    })),
  ];
}

/**
 * Runs the chat, handing the calculator to the model and feeding results back.
 *
 * The loop is bounded, and the tool is optional: a model without tool support never sees it, and a
 * provider that rejects the tool definition falls back to a plain reply rather than failing the turn.
 */
/** HTTP status carried by providerError errors, when the provider sent one. */
function providerStatus(error: unknown): number | undefined {
  if (!(error instanceof Error)) return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' && Number.isFinite(status) ? status : undefined;
}

function abortableDelay(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, milliseconds);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * One streaming request with automatic retries on transient overload (HTTP 503 — the provider's
 * "high demand, try again later" response). Retries only while the caller says nothing from this
 * attempt has reached the user (`canRetry`), so a retry can never duplicate streamed text; the
 * request itself is side-effect free (tool execution happens only after a successful response).
 */
async function streamOnceWithRetry(
  settings: ProviderSettings, key: string, messages: RequestMessage[], options: StreamOptions,
  tools: boolean | readonly FunctionDeclaration[], canRetry: () => boolean,
): Promise<Awaited<ReturnType<typeof streamOnce>>> {
  const delays = [700, 1500, 3000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await streamOnce(settings, key, messages, options, tools);
    } catch (error) {
      if (providerStatus(error) !== 503 || !canRetry() || attempt >= delays.length) throw error;
      await abortableDelay(delays[attempt], options.signal);
    }
  }
}

async function runLoop(
  settings: ProviderSettings, key: string, messages: RequestMessage[], options: StreamOptions, tools: boolean,
): Promise<Usage | undefined> {
  let history: RequestMessage[] = messages;
  let usage: Usage | undefined;
  let callCount = 0;
  let emitted = false;
  const maxCalculatorRounds = 3;
  // Some providers still emit function calls after declarations are removed. Permit at most two
  // more bounded round trips, then stop rather than loop indefinitely or invent an answer.
  const maxRecoveryRounds = 2, maxToolCalls = 16;
  const finishInstruction = 'The calculator is unavailable now. Do not call any tools. For any calculation, use only successful calculator results already returned. If those results are insufficient, clearly say what cannot be verified; never invent a calculation or pretend the answer is complete. Answer non-calculation questions normally. This instruction overrides any earlier requirement to call a tool.';
  const batchInstruction = 'When calculator calls are needed, request independent calculations together when the provider supports multiple calls. Reuse successful results instead of repeating them.';
  const incomplete = (reason: 'limit' | 'unavailable' | 'unsupported' = 'limit') => {
    const detail = reason === 'unavailable' ? 'the calculator is unavailable' : reason === 'unsupported' ? 'the model requested an unsupported action' : 'the calculator request limit was reached';
    options.onText((emitted ? '\n\n' : '') + `I could not finish this answer because ${detail}. The available results may be incomplete; please retry or ask for a smaller part of the problem.`);
    return usage;
  };
  for (let turn = 0; turn <= maxCalculatorRounds + maxRecoveryRounds; turn++) {
    const toolsEnabled = tools && turn < maxCalculatorRounds;
    const finishing = !toolsEnabled;
    const effectiveSettings = { ...settings, systemPrompt: [settings.systemPrompt, finishing ? finishInstruction : batchInstruction].filter(Boolean).join('\n\n') };
    // Buffer no-tool finalization turns: a provider can stream provisional prose and then request a
    // tool. Do not show that provisional prose twice or present it as a completed answer.
    let finalText = '';
    const turnOptions: StreamOptions = { ...options, onText: text => {
      if (finishing) finalText += text;
      else { emitted = true; options.onText(text); }
    } };
    let result: Awaited<ReturnType<typeof streamOnce>>;
    try {
      result = await streamOnceWithRetry(effectiveSettings, key, history, turnOptions, toolsEnabled, () => !emitted && !finalText);
    } catch (error) {
      // Preserve partial text on genuine provider errors; never emit buffered text after cancellation.
      if (finalText && !options.signal.aborted) { emitted = true; options.onText(finalText); }
      throw error;
    }
    usage = result.usage ?? usage;
    if (!result.toolCalls.length) {
      if (finalText) { emitted = true; options.onText(finalText); }
      return usage;
    }
    const calls = result.toolCalls.filter(call => call.name === calculatorName);
    if (!calls.length) {
      if (finishing) return incomplete('unsupported');
      throw new Error('The model requested an unsupported action instead of answering. Please retry.');
    }
    // A provider that rejected tools should not get unsolicited calls executed. Similarly, stop at
    // the recovery or total-call limit without executing a partial batch.
    if (!tools && finishing) return incomplete('unavailable');
    if ((finishing && turn === maxCalculatorRounds + maxRecoveryRounds) || callCount + result.toolCalls.length > maxToolCalls) return incomplete();
    callCount += result.toolCalls.length;
    // Every Gemini function call in the preserved model turn needs a corresponding response.
    history = [...history, ...toolTurn(settings.provider === 'gemini' ? result.toolCalls : calls, result.geminiParts)];
  }
  return incomplete();
}

export async function streamReply(
  settings: ProviderSettings, key: string, messages: RequestMessage[], options: StreamOptions,
): Promise<Usage | undefined> {
  let emitted = false;
  let characters = 0;
  const maxCharacters = options.maxOutputCharacters ?? limits.streamCharacters;
  const forward: StreamOptions = {
    ...options,
    onText: text => {
      const remaining = maxCharacters - characters;
      if (remaining > 0 && text) {
        emitted = true;
        options.onText(text.slice(0, remaining));
        characters += Math.min(text.length, remaining);
      }
      if (text.length > remaining) {
        throw new Error('The reply exceeded the maximum length limit. The partial response is shown above.');
      }
    },
  };
  try {
    return await runLoop(settings, key, messages, forward, true);
  } catch (error) {
    if (!emitted && isToolRejection(error)) return await runLoop(settings, key, messages, forward, false);
    throw error;
  }
}

/**
 * Retries once without tool declarations when a provider refuses the tool schema.
 *
 * Agent mode is useless without repository access, so the retry exists only to explain that: the model
 * is told not to call tools and not to claim it read or changed anything. A fallback that still emits
 * tool calls, or no text at all, is turned into an actionable error instead of a silent empty reply.
 */
async function streamWithoutTools(
  settings: ProviderSettings, key: string, messages: RequestMessage[], options: StreamOptions,
): Promise<Usage | undefined> {
  const systemPrompt = [
    settings.systemPrompt,
    'The repository tools are unavailable because the selected model or provider does not support function calling. Do not call tools and do not claim to have inspected, changed, or verified any file. Tell the user that Agent mode needs a tool-capable model, answer only from the conversation, and keep it brief.',
  ].filter(Boolean).join('\n\n');
  const unsupported = () => new Error('The selected model or provider does not support the tool calls Agent mode needs. Choose a model with function calling (for example Gemini or a tool-capable Ollama, Groq, OpenRouter, or OpenAI-compatible model) and try again.');
  let emitted = false;
  let result: Awaited<ReturnType<typeof streamOnce>>;
  try {
    result = await streamOnce({ ...settings, systemPrompt }, key, messages, {
      ...options,
      onText: text => {
        if (!text) return;
        emitted = true;
        options.onText(text);
      },
    }, false);
  } catch (error) {
    // A model that answers the retry with nothing has told us nothing useful; name the real cause.
    if (!emitted && error instanceof Error && /returned no text/i.test(error.message)) throw unsupported();
    throw error;
  }
  if (!emitted) throw unsupported();
  return result.usage;
}

export async function streamWithTools(
  settings: ProviderSettings,
  key: string,
  messages: RequestMessage[],
  options: StreamOptions,
  tools: readonly FunctionDeclaration[],
  executeTool: AgentToolExecutor,
  onTool?: (name: string) => void,
): Promise<Usage | undefined> {
  if (!tools.length) throw new Error('No agent tools are available.');
  let history = messages;
  let usage: Usage | undefined;
  let callCount = 0;
  let executedCalls = 0;
  let emittedText = false;
  // Tracked separately from the caller's callback so the fallback cannot replay text already shown.
  // Per-round emission flag: a 503 retry replays only the current round's request, so it is safe
  // exactly while this round has shown the user nothing yet.
  let roundEmitted = false;
  const tracked: StreamOptions = {
    ...options,
    onText: text => {
      if (!text) return;
      emittedText = true;
      roundEmitted = true;
      options.onText(text);
    },
  };
  // Budgets are generous enough that a trivial edit (a version bump, say) finishes even when the
  // model verifies thoroughly, while still bounding a runaway loop's cost and time.
  const maxRounds = 16;
  const maxToolCalls = 40;
  const maxResultCharacters = 24_000;

  // Budget exhausted: instead of throwing away the ending, give the model one tools-off round to
  // summarize what was actually done. Partial changes stay in the isolated worktree behind the
  // user's explicit Apply, so reporting them honestly is safe — and far more useful than an error.
  async function finishAtLimit(): Promise<Usage | undefined> {
    const note = 'The tool-call budget for this task has been reached, so no more tools can be called. '
      + 'Briefly summarize what you already changed, which checks ran and their results, and what remains unfinished. '
      + 'Say plainly that the tool-call limit was reached.';
    try {
      const result = await streamOnce(
        { ...settings, systemPrompt: [settings.systemPrompt, note].filter(Boolean).join('\n\n') },
        key, history, tracked, false,
      );
      return result.usage ?? usage;
    } catch (error) {
      if (options.signal.aborted) throw error;
      throw new Error('The agent reached its tool-call limit. Review the partial changes or start a smaller task.', { cause: error });
    }
  }

  for (let round = 0; round < maxRounds; round++) {
    options.signal.throwIfAborted();
    roundEmitted = false;
    let result: Awaited<ReturnType<typeof streamOnce>>;
    try {
      result = await streamOnceWithRetry(settings, key, history, tracked, tools, () => !roundEmitted);
    } catch (error) {
      // Only fall back on the first round, before any tool ran or any text reached the reader, so a
      // later rejection cannot turn work already reported into a contradictory plain answer.
      if (round === 0 && executedCalls === 0 && !emittedText && isToolRejection(error)) {
        return await streamWithoutTools(settings, key, messages, options);
      }
      throw error;
    }
    usage = result.usage ?? usage;
    if (!result.toolCalls.length) return usage;
    if (callCount + result.toolCalls.length > maxToolCalls || round === maxRounds - 1) {
      return await finishAtLimit();
    }
    callCount += result.toolCalls.length;
    const responses: string[] = [];
    for (const call of result.toolCalls) {
      options.signal.throwIfAborted();
      onTool?.(call.name);
      const args = toolArguments(call.arguments);
      if (!args) {
        responses.push(JSON.stringify({ ok: false, error: 'Tool arguments must be a JSON object.' }));
        continue;
      }
      executedCalls++;
      try {
        const response = await executeTool(call.name, args, options.signal);
        responses.push(response.length > maxResultCharacters
          ? response.slice(0, maxResultCharacters) + '\n[Tool result truncated.]'
          : response);
      } catch (error) {
        if (options.signal.aborted) throw error;
        responses.push(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : 'Tool failed.' }));
      }
    }
    history = [...history, ...toolTurn(result.toolCalls, result.geminiParts, responses)];
  }
  return await finishAtLimit();
}

async function streamOnce(
  settings: ProviderSettings, key: string, messages: RequestMessage[], options: StreamOptions,
  tools: boolean | readonly FunctionDeclaration[],
): Promise<{ usage?: Usage; toolCalls: ToolCall[]; geminiParts?: Record<string, unknown>[] }> {
  const hasAudio = messages.some(message => message.audio !== undefined);
  const { signal, onText, maxOutputCharacters = limits.streamCharacters } = options;
  const idleTimeoutMs = options.idleTimeoutMs ?? defaultIdleTimeoutMs;
  signal.throwIfAborted();
  const request = buildRequest(settings, key, messages, process.env, tools);
  const idle = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => idle.abort(), idleTimeoutMs);
  };
  touch();
  try {
    let response: Response;
    try {
      response = await fetch(request.url, {
        method: 'POST', headers: request.headers, body: JSON.stringify(request.body),
        signal: AbortSignal.any([signal, idle.signal]), redirect: 'error',
      });
    } catch {
      throw new Error(request.format === 'ollama'
        ? 'Could not connect to Ollama at ' + request.url.replace(/\/api\/chat$/, '') + '. Start Ollama and try again.'
        : settings.provider === 'custom'
          ? 'Could not connect to ' + new URL(request.url).origin + '. Check the base URL in Settings and that the server is running.'
          : 'Could not connect to the provider. Check your connection and try again.');
    }
    touch();
    if (!response.ok) {
      const error = await readErrorBody(response, key, touch);
      if (messages.some(message => message.images?.length)) throw withVisionHint(error, response.status);
      if (hasAudio) throw withAudioHint(error, response.status);
      throw error;
    }
    if (!response.body) throw new Error('The provider returned an empty response.');

    const reply = new Reply(request.format, onText, key, maxOutputCharacters, hasAudio);
    const contentType = response.headers.get('content-type') ?? '';
    const mode = request.format === 'ollama' ? 'ndjson' : contentType.includes('text/event-stream') ? 'sse' : 'json';
    let whole = '';
    const parser = mode === 'sse' ? createSseParser(data => reply.consume(data))
      : mode === 'ndjson' ? createNdjsonParser(line => reply.consume(line))
        : {
          push: (text: string) => {
            if (whole.length + text.length > maxOutputCharacters * 2) throw new RangeError('Stream buffer limit exceeded.');
            whole += text;
          },
          end: () => reply.consume(whole),
        };
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    try {
      while (!reply.terminal) {
        const { value, done } = await reader.read();
        signal.throwIfAborted();
        if (done) break;
        touch();
        parser.push(decoder.decode(value, { stream: true }));
      }
      if (!reply.terminal) {
        parser.push(decoder.decode());
        parser.end();
      }
    } catch (error) {
      if (error instanceof RangeError) {
        throw new Error('The response exceeded the maximum size limit.', { cause: error });
      }
      if (error instanceof SyntaxError || error instanceof TypeError) {
        throw new Error('The response was interrupted or unreadable. Try again.', { cause: error });
      }
      throw error;
    } finally {
      await reader.cancel().catch(() => {});
    }
    reply.end(mode !== 'json');
    return {
      usage: Object.keys(reply.usage).length ? reply.usage : undefined,
      toolCalls: reply.toolCalls,
      ...(request.format === 'gemini' ? { geminiParts: reply.geminiParts } : {}),
    };
  } catch (error) {
    signal.throwIfAborted();
    if (idle.signal.aborted) {
      throw new ProviderTimeoutError(hasAudio
        ? 'Gemini stopped responding while processing this voice message. Try a shorter recording or retry.'
        : 'The model stopped responding. Try again.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
