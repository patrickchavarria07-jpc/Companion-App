import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildRequest, customEndpoint, ollamaBaseUrl, visionHint, ollamaContextSize, providerError, ProviderTimeoutError, streamReply, streamWithTools,
} from '../electron/provider';
import { models, type Message, type Provider } from '../shared/protocol';

const messages: Message[] = [{ role: 'user', content: 'Hello' }];
const settings = (provider: Provider, systemPrompt = 'Be helpful') => ({ provider, model: 'test-model', systemPrompt });
const key = 'secret-key-123456';

function streamOf(chunks: string[], contentType = 'text/event-stream', status = 200) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status, headers: { 'content-type': contentType } });
}

function mockFetch(response: Response | ((init: RequestInit) => Response)) {
  const fetch = vi.fn(async (_url: string, init: RequestInit) => typeof response === 'function' ? response(init) : response);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

async function run(
  provider: Provider,
  options: { signal?: AbortSignal; idleTimeoutMs?: number; maxOutputCharacters?: number } = {},
) {
  let text = '';
  try {
    await streamReply(settings(provider), key, messages, {
      signal: options.signal ?? new AbortController().signal,
      idleTimeoutMs: options.idleTimeoutMs,
      maxOutputCharacters: options.maxOutputCharacters,
      onText: chunk => { text += chunk; },
    });
    return { text };
  } catch (error) {
    return { text, error: error as Error };
  }
}

async function runUsage(
  provider: Provider,
  options: { signal?: AbortSignal; idleTimeoutMs?: number; maxOutputCharacters?: number } = {},
): Promise<{ text: string; usage?: import('../shared/protocol').Usage }> {
  let text = '';
  const usage = await streamReply(settings(provider), key, messages, {
    signal: options.signal ?? new AbortController().signal,
    idleTimeoutMs: options.idleTimeoutMs,
    maxOutputCharacters: options.maxOutputCharacters,
    onText: chunk => { text += chunk; },
  });
  return { text, usage };
}

const openAiChunk = (content: string, finish: string | null = null) =>
  'data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] }) + '\n\n';

afterEach(() => { vi.unstubAllGlobals(); });

describe('buildRequest', () => {
  it('builds OpenAI-compatible requests for Groq and OpenRouter', () => {
    const request = buildRequest(settings('groq'), key, messages);
    expect(request.url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(request.headers.Authorization).toBe('Bearer ' + key);
    expect(request.body).toEqual({
      model: 'test-model', stream: true,
      messages: [{ role: 'system', content: 'Be helpful' }, { role: 'user', content: 'Hello' }],
    });
    expect(buildRequest(settings('openrouter'), key, messages).url).toBe('https://openrouter.ai/api/v1/chat/completions');
  });

  it('builds Gemini requests with the key in a header, not the URL', () => {
    const request = buildRequest({ ...settings('gemini'), model: 'models/gemini-x' }, key, [
      { role: 'user', content: 'Q' }, { role: 'assistant', content: 'A' }, { role: 'user', content: 'Q2' },
    ]);
    expect(request.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-x:streamGenerateContent?alt=sse');
    expect(request.url).not.toContain(key);
    expect(request.headers['x-goog-api-key']).toBe(key);
    expect(request.body).not.toHaveProperty('generationConfig');
    expect(request.body).toMatchObject({
      systemInstruction: { parts: [{ text: 'Be helpful' }] },
      contents: [{ role: 'user' }, { role: 'model' }, { role: 'user' }],
    });
  });

  // Referenced from the default model so a version bump can't silently stop this being exercised.
  it.each([models.gemini, `models/${models.gemini}`])('requests low thinking for %s', model => {
    const request = buildRequest({ ...settings('gemini'), model }, key, messages);
    expect(request.body).toMatchObject({
      generationConfig: { thinkingConfig: { thinkingLevel: 'LOW' } },
    });
  });

  it('uses the native Ollama API, prefers saved ollamaHost, and sizes num_ctx by UTF-8 bytes', () => {
    const small = buildRequest(settings('ollama'), '', messages, {});
    expect(small.url).toBe('http://127.0.0.1:11434/api/chat');
    expect(small.body).not.toHaveProperty('options');

    const large = buildRequest(settings('ollama'), '', [{ role: 'user', content: 'x'.repeat(60_000) }], { OLLAMA_HOST: 'gpu-box:9000' });
    expect(large.url).toBe('http://gpu-box:9000/api/chat');
    expect(large.body).toMatchObject({ options: { num_ctx: 32_768 } });

    const withSavedHost = buildRequest({ ...settings('ollama'), ollamaHost: 'workstation:11435' }, '', [{ role: 'user', content: '漢'.repeat(25_000) }], { OLLAMA_HOST: 'gpu-box:9000' });
    expect(withSavedHost.url).toBe('http://workstation:11435/api/chat');
    expect(withSavedHost.body).toMatchObject({ options: { num_ctx: 32_768 } });
  });

  it('requires a key for hosted providers', () => {
    expect(() => buildRequest(settings('groq'), '', messages)).toThrow('Add an API key');
  });

  it('accepts custom function tools for every supported provider format', () => {
    const tool = {
      name: 'read_file', description: 'Read a repository file.',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    };
    expect(buildRequest(settings('gemini'), key, messages, process.env, [tool]).body)
      .toMatchObject({ tools: [{ functionDeclarations: [tool] }] });
    expect(buildRequest(settings('groq'), key, messages, process.env, [tool]).body)
      .toMatchObject({ tools: [{ type: 'function', function: tool }] });
    expect(buildRequest(settings('ollama'), '', messages, process.env, [tool]).body)
      .toMatchObject({ tools: [{ type: 'function', function: tool }] });
  });
});

describe('image attachments', () => {
  const image = { name: 'chart.png', mime: 'image/jpeg', data: 'QUJD' };
  const withImage = [{ role: 'user' as const, content: 'What does it show?', images: [image] }];

  it('sends labelled image parts in OpenAI format', () => {
    const request = buildRequest(settings('groq'), key, withImage);
    expect(request.body).toMatchObject({
      messages: [
        { role: 'system', content: 'Be helpful' },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Attached image: chart.png' },
            { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } },
            { type: 'text', text: 'What does it show?' },
          ],
        },
      ],
    });
  });

  it('sends inline data to Gemini', () => {
    const request = buildRequest(settings('gemini'), key, withImage);
    expect(request.body).toMatchObject({
      contents: [{
        role: 'user',
        parts: [
          { text: 'Attached image: chart.png' },
          { inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } },
          { text: 'What does it show?' },
        ],
      }],
    });
  });

  it('sends an images array to Ollama and budgets context for each image', () => {
    const request = buildRequest(settings('ollama'), '', withImage, {});
    expect(request.body).toMatchObject({
      messages: [
        { role: 'system' },
        { role: 'user', content: 'Attached image: chart.png\n\nWhat does it show?', images: ['QUJD'] },
      ],
    });
    const many = buildRequest(settings('ollama'), '', [{ ...withImage[0], images: [image, image] }], {});
    expect(many.body).toMatchObject({ options: { num_ctx: 8192 } });
  });

  it('suggests a vision model when a request with images is rejected', async () => {
    mockFetch(new Response(JSON.stringify({ error: { message: 'messages[1].content must be a string' } }), { status: 400 }));
    await expect(streamReply(settings('groq'), key, withImage, { signal: new AbortController().signal, onText: () => {} }))
      .rejects.toThrow(visionHint);
    mockFetch(new Response(JSON.stringify({ error: { message: 'messages[1].content must be a string' } }), { status: 400 }));
    await expect(streamReply(settings('groq'), key, messages, { signal: new AbortController().signal, onText: () => {} }))
      .rejects.not.toThrow(visionHint);
    mockFetch(new Response(JSON.stringify({ error: { message: 'Rate limited' } }), { status: 429 }));
    await expect(streamReply(settings('groq'), key, withImage, { signal: new AbortController().signal, onText: () => {} }))
      .rejects.not.toThrow(visionHint);
  });
});

describe('Gemini audio input', () => {
  const audio = { mime: 'audio/webm' as const, data: Buffer.from([0x1a, 0x45, 0xdf, 0xa3]).toString('base64') };
  const spoken = [{ role: 'user' as const, content: 'Listen to the attached audio and respond.', audio }];

  it('sends audio/webm as native Gemini inlineData without an STT request', () => {
    const request = buildRequest(settings('gemini'), key, spoken);
    expect(request.body).toMatchObject({
      generationConfig: { maxOutputTokens: 512 },
      contents: [{
        role: 'user',
        parts: [
          { inlineData: { mimeType: 'audio/webm', data: audio.data } },
          { text: 'Listen to the attached audio and respond.' },
        ],
      }],
    });
  });

  it('keeps production audio replies concise and preserves the calculator tool', async () => {
    const fetch = mockFetch(streamOf(['data: ' + JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'I heard you.' }] }, finishReason: 'STOP' }],
    }) + '\n\n']));
    let text = '';
    await streamReply({ ...settings('gemini'), model: 'gemini-3.5-flash-lite' }, key, spoken, {
      signal: new AbortController().signal,
      onText: chunk => { text += chunk; },
    });

    const request = JSON.parse(fetch.mock.calls[0][1].body as string);
    expect(request.tools).toHaveLength(1);
    expect(request.generationConfig).toEqual({
      thinkingConfig: { thinkingLevel: 'LOW' },
      maxOutputTokens: 512,
    });
    expect(text).toBe('I heard you.');
  });

  it('uses an audio-specific idle timeout error', async () => {
    mockFetch(init => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        init.signal?.addEventListener('abort', () => controller.error(init.signal?.reason));
      },
    }), { headers: { 'content-type': 'text/event-stream' } }));

    await expect(streamReply({ ...settings('gemini'), model: 'gemini-3.5-flash-lite' }, key, spoken, {
      signal: new AbortController().signal,
      idleTimeoutMs: 20,
      onText: () => {},
    })).rejects.toThrow('Gemini stopped responding while processing this voice message.');
  });

  it('explains when a voice request returns no text', async () => {
    const packet = { candidates: [{ content: { parts: [] }, finishReason: 'STOP' }] };
    mockFetch(streamOf(['data: ' + JSON.stringify(packet) + '\n\n']));

    await expect(streamReply(settings('gemini'), key, spoken, {
      signal: new AbortController().signal,
      onText: () => {},
    })).rejects.toThrow('Gemini returned no text for this voice message.');
  });

  it('adds a voice-specific hint when Gemini rejects the audio format', async () => {
    mockFetch(streamOf([JSON.stringify({ error: { message: 'Unsupported MIME type audio/webm' } })], 'application/json', 400));

    await expect(streamReply(settings('gemini'), key, spoken, {
      signal: new AbortController().signal,
      onText: () => {},
    })).rejects.toThrow('Check that the selected model supports audio');
  });

  it('rejects voice payloads for providers without native audio support', () => {
    expect(() => buildRequest(settings('groq'), key, spoken)).toThrow('Voice input requires Gemini');
    expect(() => buildRequest(settings('ollama'), '', spoken)).toThrow('Voice input requires Gemini');
  });
});

describe('OpenAI-compatible (custom) provider', () => {
  it('builds requests against the configured base URL and sends a key only when one is set', () => {
    const custom = { ...settings('custom'), customBaseUrl: 'http://127.0.0.1:1234/v1/' };
    const local = buildRequest(custom, '', messages, {});
    expect(local.format).toBe('openai');
    expect(local.url).toBe('http://127.0.0.1:1234/v1/chat/completions');
    expect(local.headers).not.toHaveProperty('Authorization');
    expect(local.body).toMatchObject({ model: 'test-model', stream: true });

    const hosted = buildRequest({ ...custom, customBaseUrl: 'https://api.openai.com/v1' }, key, messages, {});
    expect(hosted.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(hosted.headers.Authorization).toBe('Bearer ' + key);
  });

  it('falls back to CUSTOM_BASE_URL and asks for a base URL and model when missing', () => {
    expect(buildRequest(settings('custom'), '', messages, { CUSTOM_BASE_URL: 'localhost:8080/v1' }).url)
      .toBe('http://localhost:8080/v1/chat/completions');
    expect(() => buildRequest(settings('custom'), '', messages, {})).toThrow('base URL');
    expect(() => buildRequest({ ...settings('custom'), model: ' ', customBaseUrl: 'localhost:1234' }, '', messages, {}))
      .toThrow('model ID');
  });

  it('normalizes base URLs', () => {
    expect(customEndpoint('api.example.com/v1')).toBe('https://api.example.com/v1/chat/completions');
    expect(customEndpoint('127.0.0.1:1234')).toBe('http://127.0.0.1:1234/chat/completions');
    expect(customEndpoint('https://host/v1/chat/completions/')).toBe('https://host/v1/chat/completions');
    expect(customEndpoint('https://x.openai.azure.com/openai/deployments/d?api-version=2024-10-21#frag'))
      .toBe('https://x.openai.azure.com/openai/deployments/d/chat/completions?api-version=2024-10-21');
  });

  it('rejects unusable base URLs', () => {
    expect(() => customEndpoint('ftp://host/v1')).toThrow('not valid');
    expect(() => customEndpoint('https://user:pass@host/v1')).toThrow('not valid');
    expect(() => customEndpoint('http://')).toThrow('not valid');
    expect(() => customEndpoint('')).toThrow('base URL');
  });

  it('names the server when it cannot connect', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    await expect(streamReply({ ...settings('custom'), customBaseUrl: 'http://127.0.0.1:1234/v1' }, '', messages, {
      signal: new AbortController().signal, onText: () => {},
    })).rejects.toThrow('Could not connect to http://127.0.0.1:1234');
  });
});

describe('ollama helpers', () => {
  it.each([
    [undefined, 'http://127.0.0.1:11434'],
    ['', 'http://127.0.0.1:11434'],
    ['0.0.0.0', 'http://127.0.0.1:11434'],
    ['localhost:8080', 'http://localhost:8080'],
    ['http://example.com', 'http://example.com'],
    ['https://example.com/ollama/', 'http://example.com'.replace('http://', 'https://') + '/ollama'],
    ['[::1]:9000', 'http://[::1]:9000'],
    // No explicit port falls back to Ollama's default, including IPv6 literals and bare hosts.
    ['localhost', 'http://localhost:11434'],
    ['[::1]', 'http://[::1]:11434'],
    ['127.0.0.1', 'http://127.0.0.1:11434'],
    ['http://localhost', 'http://localhost'],
  ])('resolves OLLAMA_HOST=%s', (value, expected) => {
    expect(ollamaBaseUrl(value)).toBe(expected);
  });

  it('rejects unusable OLLAMA_HOST values', () => {
    expect(() => ollamaBaseUrl('ftp://example.com')).toThrow('OLLAMA_HOST');
  });

  it('sizes the context window', () => {
    expect(ollamaContextSize(1_000)).toBeUndefined();
    expect(ollamaContextSize(10_000)).toBe(8_192);
    expect(ollamaContextSize(160_000)).toBe(65_536);
    expect(ollamaContextSize(1_000_000)).toBe(65_536);
  });
});

describe('providerError', () => {
  it('keeps the provider message as detail and redacts the key', () => {
    const error = providerError(400, 'Invalid model ' + key + '\n  given', key);
    expect(error.message).toBe('The provider rejected the request. Check the model name or shorten the conversation or attachments.\nProvider message: Invalid model [redacted] given');
  });

  it('maps common statuses', () => {
    expect(providerError(429).message).toMatch(/^Rate limit/);
    expect(providerError(401).message).toMatch(/rejected access/);
    expect(providerError(undefined, 'API key not valid').message).toMatch(/rejected access/);
    expect(providerError(402).message).toMatch(/credits/);
    expect(providerError(404).message).toMatch(/Model unavailable/);
    expect(providerError(503).message).toBe('The provider returned an error (HTTP 503). Try again in a moment.');
  });
});

describe('streamReply', () => {
  it('streams OpenAI-style SSE across arbitrary chunk boundaries', async () => {
    const payload = ': OPENROUTER PROCESSING\n\n' + openAiChunk('Hel') + openAiChunk('lo', 'stop') + 'data: [DONE]\n\n';
    const fetch = mockFetch(streamOf([payload.slice(0, 17), payload.slice(17, 60), payload.slice(60)]));
    expect(await run('openrouter')).toEqual({ text: 'Hello' });
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'POST', redirect: 'error' });
  });

  it('filters Gemini thought parts', async () => {
    const packet = { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: 'Answer' }] }, finishReason: 'STOP' }] };
    mockFetch(streamOf(['data: ' + JSON.stringify(packet) + '\r\n\r\n']));
    expect(await run('gemini')).toEqual({ text: 'Answer' });
  });

  it('unwraps Gemini array-formatted HTTP error bodies and detects invalid API keys', async () => {
    mockFetch(streamOf([JSON.stringify([{
      error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' },
    }])], 'application/json', 400));
    const { error } = await run('gemini');
    expect(error?.message).toBe(
      'The provider rejected access. Check your API key and model permissions in Settings.\nProvider message: API key not valid. Please pass a valid API key.',
    );
  });

  it('accepts array-wrapped non-streaming JSON replies from Gemini', async () => {
    mockFetch(streamOf([JSON.stringify([
      { candidates: [{ content: { parts: [{ text: 'First ' }] } }] },
      { candidates: [{ content: { parts: [{ text: 'second' }] }, finishReason: 'STOP' }] },
    ])], 'application/json'));
    expect(await run('gemini')).toEqual({ text: 'First second' });
  });

  it('streams Ollama NDJSON', async () => {
    mockFetch(streamOf([
      '{"message":{"content":"Hi "}, "done": false}\n{"message":{"con',
      'tent":"there"},"done":false}\n{"message":{"content":""},"done":true,"done_reason":"stop"}\n',
    ], 'application/x-ndjson'));
    expect(await run('ollama')).toEqual({ text: 'Hi there' });
  });

  it('accepts a non-streaming JSON reply', async () => {
    mockFetch(streamOf([JSON.stringify({ choices: [{ message: { content: 'Whole reply' }, finish_reason: 'stop' }] })], 'application/json'));
    expect(await run('groq')).toEqual({ text: 'Whole reply' });
  });

  it('reports HTTP errors with provider details', async () => {
    mockFetch(streamOf([JSON.stringify({ error: { message: 'model `nope` does not exist' } })], 'application/json', 404));
    const { error } = await run('groq');
    expect(error?.message).toBe('Model unavailable. Check the model name and, for Ollama, pull it first.\nProvider message: model `nope` does not exist');
  });

  it('reads Ollama string errors', async () => {
    mockFetch(streamOf([JSON.stringify({ error: "model 'llama9' not found" })], 'application/json', 404));
    expect((await run('ollama')).error?.message).toContain("Provider message: model 'llama9' not found");
  });

  it('reports errors sent mid-stream and keeps partial text', async () => {
    mockFetch(streamOf([openAiChunk('Part'), 'data: ' + JSON.stringify({ error: { code: 429, message: 'slow down' } }) + '\n\n']));
    const result = await run('openrouter');
    expect(result.text).toBe('Part');
    expect(result.error?.message).toMatch(/^Rate limit reached/);
  });

  it('flags replies cut off by the output limit, including during reasoning before visible text', async () => {
    mockFetch(streamOf([openAiChunk('Partial', 'length'), 'data: [DONE]\n\n']));
    expect((await run('groq')).error?.message).toMatch(/output limit/);

    mockFetch(streamOf([openAiChunk('', 'length'), 'data: [DONE]\n\n']));
    expect((await run('groq')).error?.message).toMatch(/output limit/);
  });

  it('caps runaway replies at maxOutputCharacters while keeping partial text', async () => {
    mockFetch(streamOf([openAiChunk('abcdefghij'), openAiChunk('klmnop', 'stop'), 'data: [DONE]\n\n']));
    const result = await run('groq', { maxOutputCharacters: 12 });
    expect(result.text).toBe('abcdefghijkl');
    expect(result.error?.message).toMatch(/maximum length limit/);
  });

  it('flags Gemini safety blocks', async () => {
    mockFetch(streamOf(['data: ' + JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }) + '\n\n']));
    expect((await run('gemini')).error?.message).toBe('The provider blocked this request (SAFETY). Try rephrasing it.');
    mockFetch(streamOf(['data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Some' }] }, finishReason: 'SAFETY' }] }) + '\n\n']));
    expect(await run('gemini')).toMatchObject({ text: 'Some', error: { message: expect.stringMatching(/stopped this reply early \(SAFETY\)/) } });
  });

  it('detects streams that end early or contain no text', async () => {
    mockFetch(streamOf([openAiChunk('Half')]));
    expect((await run('groq')).error?.message).toMatch(/ended early/);
    mockFetch(streamOf(['data: [DONE]\n\n']));
    expect((await run('groq')).error?.message).toMatch(/returned no text/);
    mockFetch(streamOf(['data: {broken\n\n']));
    expect((await run('groq')).error?.message).toMatch(/interrupted or unreadable/);
  });

  it('reports connection failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    expect((await run('ollama')).error?.message).toBe('Could not connect to Ollama at http://127.0.0.1:11434. Start Ollama and try again.');
    expect((await run('groq')).error?.message).toMatch(/Could not connect to the provider/);
  });

  it('times out when the stream goes idle, keeping partial text', async () => {
    mockFetch(init => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(openAiChunk('Started')));
        init.signal?.addEventListener('abort', () => controller.error(init.signal?.reason));
      },
    }), { headers: { 'content-type': 'text/event-stream' } }));
    const result = await run('groq', { idleTimeoutMs: 50 });
    expect(result.text).toBe('Started');
    expect(result.error).toBeInstanceOf(ProviderTimeoutError);
    expect(result.error?.message).toBe('The model stopped responding. Try again.');
  });

  it('keeps streaming past the idle timeout while chunks keep arriving', async () => {
    mockFetch(() => {
      let count = 0;
      return new Response(new ReadableStream<Uint8Array>({
        async pull(controller) {
          await new Promise(resolve => setTimeout(resolve, 20));
          controller.enqueue(new TextEncoder().encode(openAiChunk(String(count), count === 4 ? 'stop' : null)));
          if (++count === 5) controller.close();
        },
      }), { headers: { 'content-type': 'text/event-stream' } });
    });
    expect(await run('groq', { idleTimeoutMs: 60 })).toEqual({ text: '01234' });
  });

  it('rethrows the caller abort reason', async () => {
    const controller = new AbortController();
    mockFetch(init => new Response(new ReadableStream<Uint8Array>({
      start(stream) {
        stream.enqueue(new TextEncoder().encode(openAiChunk('A')));
        init.signal?.addEventListener('abort', () => stream.error(init.signal?.reason));
        setTimeout(() => controller.abort(new Error('stopped by user')), 10);
      },
    }), { headers: { 'content-type': 'text/event-stream' } }));
    const result = await run('groq', { signal: controller.signal });
    expect(result).toMatchObject({ text: 'A', error: { message: 'stopped by user' } });
  });
});

describe('streamWithTools', () => {
  it('executes a validated model tool call and feeds its result into the next round', async () => {
    const tool = {
      name: 'read_file', description: 'Read a repository file.',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    };
    let calls = 0;
    const fetchMock = mockFetch(() => {
      calls++;
      if (calls === 1) {
        const requestTool = {
          choices: [{ delta: { tool_calls: [{
            index: 0, id: 'call-1', type: 'function',
            function: { name: 'read_file', arguments: '{"path":"src/example.ts"}' },
          }] }, finish_reason: 'tool_calls' }],
        };
        return streamOf(['data: ' + JSON.stringify(requestTool) + '\n\n', 'data: [DONE]\n\n']);
      }
      return streamOf([openAiChunk('Finished', 'stop'), 'data: [DONE]\n\n']);
    });
    const execute = vi.fn(async (name: string, args: Record<string, unknown>) => JSON.stringify({
      ok: name === 'read_file', path: args.path, content: 'export const answer = 42;',
    }));
    let text = '';
    await streamWithTools(settings('groq'), key, messages, {
      signal: new AbortController().signal,
      onText: chunk => { text += chunk; },
    }, [tool], execute);

    expect(text).toBe('Finished');
    expect(execute).toHaveBeenCalledWith('read_file', { path: 'src/example.ts' }, expect.any(AbortSignal));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1][1].body)) as { messages: { role: string; content: string }[] };
    expect(secondBody.messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'tool', tool_call_id: 'call-1', content: expect.stringContaining('export const answer') }),
    ]));
  });

  it('preserves Gemini function-call parts and returns the tool result in a follow-up request', async () => {
    const tool = {
      name: 'read_file', description: 'Read a repository file.',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    };
    const functionPart = {
      functionCall: { name: 'read_file', args: { path: 'src/example.ts' } },
      thoughtSignature: 'provider-owned-signature',
    };
    let calls = 0;
    const fetchMock = mockFetch(() => {
      calls++;
      const packet = calls === 1
        ? { candidates: [{ content: { role: 'model', parts: [functionPart] }, finishReason: 'STOP' }] }
        : { candidates: [{ content: { role: 'model', parts: [{ text: 'Finished' }] }, finishReason: 'STOP' }] };
      return streamOf(['data: ' + JSON.stringify(packet) + '\n\n']);
    });
    const execute = vi.fn(async () => JSON.stringify({ ok: true, content: 'export const answer = 42;' }));
    let text = '';
    await streamWithTools(settings('gemini'), key, messages, {
      signal: new AbortController().signal,
      onText: chunk => { text += chunk; },
    }, [tool], execute);

    expect(text).toBe('Finished');
    expect(execute).toHaveBeenCalledWith('read_file', { path: 'src/example.ts' }, expect.any(AbortSignal));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1][1].body)) as { contents: { role: string; parts: unknown[] }[] };
    expect(secondBody.contents).toEqual([
      { role: 'user', parts: [{ text: 'Hello' }] },
      { role: 'model', parts: [functionPart] },
      { role: 'user', parts: [{ functionResponse: { name: 'read_file', response: { content: expect.stringContaining('export const answer') } } }] },
    ]);
  });

  it('summarizes partial work instead of throwing when the tool-call budget runs out', async () => {
    const tool = {
      name: 'read_file', description: 'Read a repository file.',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    };
    let calls = 0;
    const fetchMock = mockFetch(() => {
      calls++;
      if (calls <= 14) {
        const toolCalls = [0, 1, 2].map(index => ({
          index, id: `call-${calls}-${index}`, type: 'function',
          function: { name: 'read_file', arguments: '{"path":"src/example.ts"}' },
        }));
        return streamOf(['data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: toolCalls }, finish_reason: 'tool_calls' }] }) + '\n\n', 'data: [DONE]\n\n']);
      }
      return streamOf([openAiChunk('Partial summary: limit reached.', 'stop'), 'data: [DONE]\n\n']);
    });
    const execute = vi.fn(async () => JSON.stringify({ ok: true, content: 'export const answer = 42;' }));
    let text = '';
    await streamWithTools(settings('groq'), key, messages, {
      signal: new AbortController().signal,
      onText: chunk => { text += chunk; },
    }, [tool], execute);

    expect(text).toContain('Partial summary');
    // 13 rounds x 3 calls fit the 40-call budget; the 14th round's calls are not executed.
    expect(execute).toHaveBeenCalledTimes(39);
    expect(fetchMock).toHaveBeenCalledTimes(15);
  });

  it('retries a transient 503 in agent tool rounds before anything was emitted', async () => {
    const tool = {
      name: 'read_file', description: 'Read a repository file.',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    };
    let calls = 0;
    const fetchMock = mockFetch(() => {
      calls++;
      if (calls === 1) {
        return streamOf([JSON.stringify({ error: { message: 'This model is currently experiencing high demand.' } })], 'application/json', 503);
      }
      if (calls === 2) {
        const requestTool = {
          choices: [{ delta: { tool_calls: [{
            index: 0, id: 'call-1', type: 'function',
            function: { name: 'read_file', arguments: '{"path":"src/example.ts"}' },
          }] }, finish_reason: 'tool_calls' }],
        };
        return streamOf(['data: ' + JSON.stringify(requestTool) + '\n\n', 'data: [DONE]\n\n']);
      }
      return streamOf([openAiChunk('Finished', 'stop'), 'data: [DONE]\n\n']);
    });
    const execute = vi.fn(async () => JSON.stringify({ ok: true, content: 'export const answer = 42;' }));
    let text = '';
    await streamWithTools(settings('groq'), key, messages, {
      signal: new AbortController().signal,
      onText: chunk => { text += chunk; },
    }, [tool], execute);

    expect(text).toBe('Finished');
    expect(execute).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('streamReply transient overload retries', () => {
  it('retries a transient 503 in chat replies and then succeeds', async () => {
    let calls = 0;
    const fetchMock = mockFetch(() => {
      calls++;
      if (calls <= 2) {
        return streamOf([JSON.stringify({ error: { message: 'This model is currently experiencing high demand.' } })], 'application/json', 503);
      }
      return streamOf([openAiChunk('Recovered', 'stop'), 'data: [DONE]\n\n']);
    });
    const result = await run('groq');
    expect(result.error).toBeUndefined();
    expect(result.text).toBe('Recovered');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  }, 20_000);

  it('gives up with the 503 error after the bounded retries', async () => {
    const fetchMock = mockFetch(() => streamOf(
      [JSON.stringify({ error: { message: 'This model is currently experiencing high demand.' } })],
      'application/json', 503,
    ));
    const result = await run('groq');
    expect(result.error?.message).toContain('(HTTP 503)');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  }, 20_000);
});

describe('streamWithTools without provider tool support', () => {
  const tool = {
    name: 'read_file', description: 'Read a repository file.',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  };
  const toolRejection = () => new Response(
    JSON.stringify({ error: { message: 'tools are not supported for this model' } }),
    { status: 400, headers: { 'content-type': 'application/json' } },
  );

  it('retries once without tool declarations and explains that repository access is unavailable', async () => {
    let calls = 0;
    const fetchMock = mockFetch(() => {
      calls++;
      if (calls === 1) return toolRejection();
      return streamOf([
        openAiChunk('Repository tools are unavailable with this model, so I could not read any files.', 'stop'),
        'data: [DONE]\n\n',
      ]);
    });
    const execute = vi.fn(async () => JSON.stringify({ ok: true, content: 'unused' }));
    let text = '';
    await streamWithTools(settings('groq'), key, messages, {
      signal: new AbortController().signal,
      onText: chunk => { text += chunk; },
    }, [tool], execute);

    expect(text).toContain('Repository tools are unavailable');
    expect(execute).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = JSON.parse(String(fetchMock.mock.calls[0][1].body)) as { tools?: unknown };
    const second = JSON.parse(String(fetchMock.mock.calls[1][1].body)) as { tools?: unknown; messages: { role: string; content: string }[] };
    expect(first.tools).toBeDefined();
    expect(second.tools).toBeUndefined();
    expect(second.messages[0].content).toContain('tool-capable model');
  });

  it('reports an actionable error when the tool-free retry produces no text', async () => {
    let calls = 0;
    mockFetch(() => {
      calls++;
      if (calls === 1) return toolRejection();
      return streamOf([openAiChunk('', 'stop'), 'data: [DONE]\n\n']);
    });
    const execute = vi.fn(async () => JSON.stringify({ ok: true }));

    await expect(streamWithTools(settings('groq'), key, messages, {
      signal: new AbortController().signal,
      onText: () => {},
    }, [tool], execute)).rejects.toThrow('does not support the tool calls Agent mode needs');
    expect(execute).not.toHaveBeenCalled();
  });

  it('does not fall back after a tool already ran', async () => {
    let calls = 0;
    mockFetch(() => {
      calls++;
      if (calls === 1) {
        const requestTool = {
          choices: [{ delta: { tool_calls: [{
            index: 0, id: 'call-1', type: 'function',
            function: { name: 'read_file', arguments: '{"path":"src/example.ts"}' },
          }] }, finish_reason: 'tool_calls' }],
        };
        return streamOf(['data: ' + JSON.stringify(requestTool) + '\n\n', 'data: [DONE]\n\n']);
      }
      return toolRejection();
    });
    const execute = vi.fn(async () => JSON.stringify({ ok: true, content: 'export const answer = 42;' }));

    await expect(streamWithTools(settings('groq'), key, messages, {
      signal: new AbortController().signal,
      onText: () => {},
    }, [tool], execute)).rejects.toThrow('tools are not supported');
    expect(execute).toHaveBeenCalledTimes(1);
    expect(calls).toBe(2);
  });
});

describe('usage reporting', () => {
  it('reports OpenAI token usage from the final packet', async () => {
    const payload = openAiChunk('Hello', 'stop') +
      'data: ' + JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }) + '\n\n';
    mockFetch(streamOf([payload]));
    expect(await runUsage('openrouter')).toEqual({
      text: 'Hello',
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    });
  });

  it('reports Gemini token usage from usageMetadata', async () => {
    const packet = {
      candidates: [{ content: { parts: [{ text: 'Answer' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3, totalTokenCount: 10 },
    };
    mockFetch(streamOf(['data: ' + JSON.stringify(packet) + '\n\n']));
    expect(await runUsage('gemini')).toEqual({
      text: 'Answer',
      usage: { promptTokens: 7, completionTokens: 3, totalTokens: 10 },
    });
  });

  it('reports Ollama prompt/eval counts and sums a total', async () => {
    const line = (value: unknown) => JSON.stringify(value);
    const chunks = [
      line({ message: { content: 'Hi ' }, done: false }),
      line({ message: { content: 'there' }, done: false }),
      line({ message: { content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 12, eval_count: 4 }),
    ].join('\n');
    mockFetch(streamOf([chunks], 'application/x-ndjson'));
    expect(await runUsage('ollama')).toEqual({
      text: 'Hi there',
      usage: { promptTokens: 12, completionTokens: 4, totalTokens: 16 },
    });
  });

  it('returns undefined usage when the provider reports none', async () => {
    mockFetch(streamOf([openAiChunk('Hi', 'stop')]));
    const { usage } = await runUsage('groq');
    expect(usage).toBeUndefined();
  });
});
