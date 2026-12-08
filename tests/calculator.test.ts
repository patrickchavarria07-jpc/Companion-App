import { afterEach, describe, expect, it, vi } from 'vitest';
import { calculatorName, calculatorSchema, runCalculator, toolExpression } from '../electron/calculator';
import { buildRequest, streamReply } from '../electron/provider';
import { calculateExpression, formatNumber } from '../shared/expression';
import type { Message, Provider } from '../shared/protocol';

const messages: Message[] = [{ role: 'user', content: 'What is 15% of 340, plus 12.5% of 880?' }];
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

afterEach(() => { vi.unstubAllGlobals(); });

describe('calculateExpression', () => {
  it('evaluates the arithmetic a small model gets wrong', () => {
    expect(calculateExpression('0.15*340 + 0.125*880')).toEqual({ ok: true, value: 161, text: '161' });
    expect(calculateExpression('2 + 3 * 4')).toMatchObject({ ok: true, value: 14 });
    expect(calculateExpression('(2 + 3) * 4')).toMatchObject({ ok: true, value: 20 });
    expect(calculateExpression('2^3^2')).toMatchObject({ ok: true, value: 512 });
    expect(calculateExpression('2^0.5')).toMatchObject({ ok: true, value: Math.SQRT2 });
  });

  it('accepts constants, functions, and implicit multiplication', () => {
    expect(calculateExpression('pi')).toMatchObject({ ok: true, value: Math.PI });
    expect(calculateExpression('sqrt(2)')).toMatchObject({ ok: true, value: Math.SQRT2 });
    expect(calculateExpression('sin(pi/2)')).toMatchObject({ ok: true, value: 1 });
    expect(calculateExpression('2pi')).toMatchObject({ ok: true, value: 2 * Math.PI });
    expect(calculateExpression('1/3')).toEqual({ ok: true, value: 1 / 3, text: '0.333333333333' });
  });

  it('formats without floating-point noise', () => {
    expect(formatNumber(0.1 + 0.2)).toBe('0.3');
    expect(formatNumber(161)).toBe('161');
    expect(formatNumber(-0)).toBe('0');
    expect(calculateExpression('0.1 + 0.2')).toEqual({ ok: true, value: 0.1 + 0.2, text: '0.3' });
  });

  it('rejects anything that is not a constant arithmetic expression', () => {
    expect(calculateExpression('')).toEqual({ ok: false, error: expect.any(String) });
    expect(calculateExpression('x + 1').ok).toBe(false);
    expect(calculateExpression('y^2').ok).toBe(false);
    expect(calculateExpression('1e').ok).toBe(false);
    expect(calculateExpression('foo(2)').ok).toBe(false);
    expect(calculateExpression('2 +').ok).toBe(false);
    // The calculator answers a question; it does not draw a curve.
    expect(calculateExpression('x'.repeat(201)).ok).toBe(false);
  });

  it('rejects results that are not finite numbers', () => {
    expect(calculateExpression('1/0')).toEqual({ ok: false, error: expect.any(String) });
    expect(calculateExpression('0/0')).toEqual({ ok: false, error: expect.any(String) });
    expect(calculateExpression('sqrt(-1)')).toEqual({ ok: false, error: expect.any(String) });
    expect(calculateExpression('10^10^10')).toEqual({ ok: false, error: expect.any(String) });
  });
});

describe('calculator tool', () => {
  it('exposes one well-named function with an expression parameter', () => {
    expect(calculatorSchema.name).toBe('calculate');
    expect(calculatorSchema.parameters).toMatchObject({
      type: 'object',
      properties: { expression: { type: 'string' } },
      required: ['expression'],
    });
  });

  it('parses the argument string and reports malformed calls instead of throwing', () => {
    expect(toolExpression('{"expression":"1+1"}')).toBe('1+1');
    expect(toolExpression('not json')).toBeUndefined();
    expect(toolExpression('{"value":2}')).toBeUndefined();
    expect(toolExpression('[1,2]')).toBeUndefined();
  });

  it('returns a JSON result the model can read', () => {
    expect(JSON.parse(runCalculator('0.15*340 + 0.125*880'))).toEqual({ ok: true, value: 161, text: '161' });
    expect(JSON.parse(runCalculator('nope'))).toMatchObject({ ok: false });
    expect(JSON.parse(runCalculator(undefined))).toMatchObject({ ok: false });
  });
});

describe('provider calculator tool', () => {
  it('is omitted by default and added per provider format on request', () => {
    expect(buildRequest(settings('gemini'), key, messages).body).not.toHaveProperty('tools');
    expect(buildRequest(settings('gemini'), key, messages, process.env, true).body).toMatchObject({
      tools: [{ functionDeclarations: [{ name: calculatorName }] }],
    });
    expect(buildRequest(settings('groq'), key, messages, process.env, true).body).toMatchObject({
      tools: [{ type: 'function', function: { name: calculatorName } }],
    });
    expect(buildRequest(settings('ollama'), '', messages, {}, true).body).toMatchObject({
      tools: [{ type: 'function', function: { name: calculatorName } }],
    });
  });

  it('feeds a Gemini function call back and streams the computed answer', async () => {
    const call = { candidates: [{ content: { parts: [{ functionCall: { name: 'calculate', args: { expression: '0.15*340 + 0.125*880' } } }] }, finishReason: 'STOP' }] };
    const answer = { candidates: [{ content: { parts: [{ text: '161' }] }, finishReason: 'STOP' }] };
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { contents: { parts?: { functionResponse?: unknown }[] }[] };
      const replied = body.contents.some(content => content.parts?.some(part => part.functionResponse));
      return streamOf([`data: ${JSON.stringify(replied ? answer : call)}\n\n`]);
    });
    vi.stubGlobal('fetch', fetch);

    let text = '';
    await streamReply(settings('gemini'), key, messages, {
      signal: new AbortController().signal,
      onText: chunk => { text += chunk; },
    });

    expect(text).toBe('161');
    expect(fetch).toHaveBeenCalledTimes(2);
    const second = JSON.parse(String(fetch.mock.calls[1][1]!.body)) as { contents: { parts?: { functionResponse?: { name: string; response: { content: string } } }[] }[] };
    const response = second.contents.flatMap(content => content.parts ?? []).find(part => part.functionResponse)?.functionResponse;
    expect(response).toMatchObject({ name: 'calculate' });
    expect(JSON.parse(response!.response.content)).toEqual({ ok: true, value: 161, text: '161' });
  });

  it('preserves signed Gemini parts across streamed and parallel calculator calls', async () => {
    const thought = { text: 'private reasoning', thought: true, thoughtSignature: 'thought-signature' };
    const first = { functionCall: { name: 'calculate', args: { expression: '2+3' } }, thoughtSignature: 'opaque-signature-one' };
    const second = { functionCall: { name: 'calculate', args: { expression: '4*3' } }, thoughtSignature: 'opaque-signature-two' };
    const packet = (parts: unknown[], finishReason?: string) =>
      `data: ${JSON.stringify({ candidates: [{ content: { parts }, ...(finishReason ? { finishReason } : {}) }] })}\n\n`;
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toContain('generativelanguage.googleapis.com');
      expect(init.method).toBe('POST');
      return fetch.mock.calls.length === 1
        ? streamOf([packet([thought]), packet([first, second], 'STOP')])
        : streamOf([packet([{ text: 'The answers are 5 and 12.' }], 'STOP')]);
    });
    vi.stubGlobal('fetch', fetch);

    let text = '';
    await streamReply(settings('gemini'), key, messages, {
      signal: new AbortController().signal,
      onText: chunk => { text += chunk; },
    });

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(text).toBe('The answers are 5 and 12.');
    const request = JSON.parse(String(fetch.mock.calls[1][1]!.body)) as {
      contents: { role: string; parts: { functionResponse?: { response: { content: string } } }[] }[];
    };
    expect(request.contents[1]).toEqual({ role: 'model', parts: [thought, first, second] });
    expect(request.contents[2].role).toBe('user');
    expect(request.contents[2].parts).toHaveLength(2);
    expect(request.contents[2].parts.map(part => JSON.parse(part.functionResponse!.response.content).value)).toEqual([5, 12]);
  });

  it('keeps each Gemini signature when calculator calls span multiple rounds', async () => {
    const call = (expression: string, signature: string) => ({
      candidates: [{ content: { parts: [{ functionCall: { name: 'calculate', args: { expression } }, thoughtSignature: signature }] }, finishReason: 'STOP' }],
    });
    const answer = { candidates: [{ content: { parts: [{ text: 'Done' }] }, finishReason: 'STOP' }] };
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toContain('generativelanguage.googleapis.com');
      expect(init.method).toBe('POST');
      const packet = fetch.mock.calls.length === 1 ? call('1+1', 'first') : fetch.mock.calls.length === 2 ? call('2+2', 'second') : answer;
      return streamOf([`data: ${JSON.stringify(packet)}\n\n`]);
    });
    vi.stubGlobal('fetch', fetch);
    await streamReply(settings('gemini'), key, messages, { signal: new AbortController().signal, onText: () => {} });
    expect(fetch).toHaveBeenCalledTimes(3);
    const request = JSON.parse(String(fetch.mock.calls[2][1]!.body)) as { contents: { role: string; parts: { thoughtSignature?: string }[] }[] };
    expect(request.contents.filter(content => content.role === 'model').map(content => content.parts[0].thoughtSignature)).toEqual(['first', 'second']);
  });

  it('requests a final answer after three consecutive calculator rounds', async () => {
    const call = { candidates: [{ content: { parts: [{ functionCall: { name: 'calculate', args: { expression: '2+2' } }, thoughtSignature: 'signed' }] }, finishReason: 'STOP' }], usageMetadata: { totalTokenCount: 100 } };
    const answer = { candidates: [{ content: { parts: [{ text: 'The answer is 4.' }] }, finishReason: 'STOP' }], usageMetadata: { totalTokenCount: 120 } };
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.method).toBe('POST');
      return streamOf([`data: ${JSON.stringify(fetch.mock.calls.length <= 3 ? call : answer)}\n\n`]);
    });
    vi.stubGlobal('fetch', fetch);
    let text = '';
    const usage = await streamReply(settings('gemini'), key, messages, {
      signal: new AbortController().signal, onText: chunk => { text += chunk; },
    });
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(text).toBe('The answer is 4.');
    expect(usage?.totalTokens).toBe(120);
    const final = JSON.parse(String(fetch.mock.calls[3][1]!.body)) as { tools?: unknown; contents: { parts: { functionResponse?: unknown }[] }[] };
    expect(final.tools).toBeUndefined();
    expect(final.contents.flatMap(content => content.parts).filter(part => part.functionResponse)).toHaveLength(3);
  });

  it('reports an error instead of silently succeeding if the final request also calls a function', async () => {
    const call = { candidates: [{ content: { parts: [{ functionCall: { name: 'calculate', args: { expression: '2+2' } }, thoughtSignature: 'signed' }] }, finishReason: 'STOP' }] };
    const fetch = vi.fn(async () => streamOf([`data: ${JSON.stringify(call)}\n\n`]));
    vi.stubGlobal('fetch', fetch);
    await expect(streamReply(settings('gemini'), key, messages, {
      signal: new AbortController().signal, onText: () => {},
    })).rejects.toThrow('did not produce a final answer');
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('reports an unsupported call instead of returning an empty success', async () => {
    const call = { candidates: [{ content: { parts: [{ functionCall: { name: 'unknown', args: {} } }] }, finishReason: 'STOP' }] };
    vi.stubGlobal('fetch', vi.fn(async () => streamOf([`data: ${JSON.stringify(call)}\n\n`])));
    await expect(streamReply(settings('gemini'), key, messages, {
      signal: new AbortController().signal, onText: () => {},
    })).rejects.toThrow('unsupported action');
  });

  it('accumulates streamed OpenAI tool-call argument fragments', async () => {
    const chunk = (delta: unknown, finish: string | null = null) =>
      'data: ' + JSON.stringify({ choices: [{ delta, finish_reason: finish }] }) + '\n\n';
    const payload = chunk({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'calculate', arguments: '{"expression":' } }] })
      + chunk({ tool_calls: [{ index: 0, function: { arguments: '"0.15*340 + 0.125*880"}' } }] })
      + chunk({}, 'tool_calls')
      + 'data: [DONE]\n\n';
    const answer = 'data: ' + JSON.stringify({ choices: [{ delta: { content: '161' }, finish_reason: 'stop' }] }) + '\n\n';
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { messages: { role: string; tool_call_id?: string }[] };
      const replied = body.messages.some(message => message.role === 'tool');
      return streamOf([replied ? answer : payload]);
    });
    vi.stubGlobal('fetch', fetch);

    let text = '';
    await streamReply(settings('openrouter'), key, messages, {
      signal: new AbortController().signal,
      onText: chunk => { text += chunk; },
    });

    expect(text).toBe('161');
    const second = JSON.parse(String(fetch.mock.calls[1][1]!.body)) as { messages: { role: string; tool_calls?: unknown[]; tool_call_id?: string; content?: string }[] };
    expect(second.messages.some(message => message.role === 'assistant' && message.tool_calls?.length)).toBe(true);
    const toolMessage = second.messages.find(message => message.role === 'tool');
    expect(toolMessage?.tool_call_id).toBe('call_1');
    expect(JSON.parse(toolMessage!.content as string)).toEqual({ ok: true, value: 161, text: '161' });
  });

  it('falls back to a plain reply when the provider rejects tools', async () => {
    const answer = 'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Hello' }, finish_reason: 'stop' }] }) + '\n\n';
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.method).toBe('POST');
      if (fetch.mock.calls.length === 1) {
        return new Response(JSON.stringify({ error: { message: 'tools is not supported for this model' } }), { status: 400 });
      }
      return streamOf([answer]);
    });
    vi.stubGlobal('fetch', fetch);

    let text = '';
    await streamReply(settings('groq'), key, messages, {
      signal: new AbortController().signal,
      onText: chunk => { text += chunk; },
    });

    expect(text).toBe('Hello');
    expect(fetch).toHaveBeenCalledTimes(2);
    const second = JSON.parse(String(fetch.mock.calls[1][1]!.body)) as { tools?: unknown };
    expect(second).not.toHaveProperty('tools');
  });

  it('leaves a provider error alone when it is not about tools', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'model `nope` does not exist' } }), { status: 404 })));
    let text = '';
    let error: Error | undefined;
    try {
      await streamReply(settings('groq'), key, messages, {
        signal: new AbortController().signal,
        onText: chunk => { text += chunk; },
      });
    } catch (caught) {
      error = caught as Error;
    }
    expect(text).toBe('');
    expect(error?.message).toMatch(/Model unavailable/);
  });
});
