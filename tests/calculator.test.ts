import { afterEach, describe, expect, it, vi } from 'vitest';
import { calculatorName, calculatorSchema, runCalculator, toolExpression } from '../electron/calculator';
import { buildRequest, streamReply } from '../electron/provider';
import { calculateExpression, compileExpression, formatNumber } from '../shared/expression';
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
  it('rejects malformed decimals and accepts multiplication after a variable', () => {
    expect(calculateExpression('1..2').ok).toBe(false);
    expect(compileExpression('x(x+1)')?.evaluate(3)).toBe(12);
  });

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

  it('rejects adjacent numbers, undefined intermediate results, and unsafe integer arithmetic', () => {
    for (const input of ['1 2', '(1/0)^0', '9007199254740992+1']) {
      expect(calculateExpression(input).ok).toBe(false);
    }
    expect(calculateExpression('9007199254740990+1')).toMatchObject({ text: '9007199254740991' });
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
  it('keeps distinct Ollama calculations in a single batch', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(streamOf([JSON.stringify({
        message: { tool_calls: ['2+2', '3+3'].map(expression => ({
          function: { name: 'calculate', arguments: { expression } },
        })) },
        done: true,
      }) + '\n'], 'application/x-ndjson'))
      .mockResolvedValueOnce(streamOf(['{"message":{"content":"Done."},"done":true}\n'], 'application/x-ndjson'));
    vi.stubGlobal('fetch', fetchMock);
    await streamReply(settings('ollama'), '', messages, {
      signal: new AbortController().signal, onText: () => {},
    });
    const continuation = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(continuation.messages.filter((message: { role: string }) => message.role === 'tool')
      .map((message: Message) => JSON.parse(message.content).value)).toEqual([4, 6]);
  });

  it('applies the response length limit across calculator rounds', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ choices: [{ message: {
        content: 'a'.repeat(300),
        tool_calls: [{ id: 'call', function: { name: 'calculate', arguments: '{"expression":"2+2"}' } }],
      }, finish_reason: 'tool_calls' }] }))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'b'.repeat(300) }, finish_reason: 'stop' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const chunks: string[] = [];
    await expect(streamReply(settings('groq'), key, messages, {
      signal: new AbortController().signal, onText: text => chunks.push(text), maxOutputCharacters: 400,
    })).rejects.toThrow('maximum length limit');
    expect(chunks.join('')).toBe('a'.repeat(300) + 'b'.repeat(100));
  });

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
    expect(String(fetch.mock.calls[3][1]!.body)).toContain('calculator is unavailable');
    expect(final.contents.flatMap(content => content.parts).filter(part => part.functionResponse)).toHaveLength(3);
  });

  it('stops repeated tool calls with an honest incomplete answer instead of looping', async () => {
    const call = { candidates: [{ content: { parts: [{ functionCall: { name: 'calculate', args: { expression: '2+2' } }, thoughtSignature: 'signed' }] }, finishReason: 'STOP' }] };
    const fetch = vi.fn(async (url: string, init: RequestInit) => { expect(url).toContain('generativelanguage.googleapis.com'); expect(init.method).toBe('POST'); return streamOf([`data: ${JSON.stringify(call)}\n\n`]); });
    vi.stubGlobal('fetch', fetch);
    let text = '';
    await streamReply(settings('gemini'), key, messages, { signal: new AbortController().signal, onText: chunk => { text += chunk; } });
    expect(text).toContain('could not finish');
    expect(text).toContain('results may be incomplete');
    expect(fetch).toHaveBeenCalledTimes(6);
    const final = JSON.parse(String(fetch.mock.calls[5][1]!.body)) as { tools?: unknown; systemInstruction: { parts: { text:string }[] } };
    expect(final.tools).toBeUndefined();
    expect(final.systemInstruction.parts[0].text).toContain('never invent a calculation');
  });

  it('finishes the reported parabola after an extra Gemini calculation with tools disabled', async () => {
    const call = (expression:string, index:number) => ({ candidates:[{ content:{ parts:[{functionCall:{name:'calculate',args:{expression}},thoughtSignature:`signature-${index}`}] }, finishReason:'STOP' }] });
    const answer = { candidates:[{content:{parts:[{text:'Vertex (2, -9); x-intercepts (-1, 0) and (5, 0).'}]},finishReason:'STOP'}] };
    const expressions = ['4/(2*1)', '2^2-4*2-5', '(4-sqrt(36))/2', '(4+sqrt(36))/2'];
    const fetch = vi.fn(async (url:string, init:RequestInit) => {
      expect(url).toContain('generativelanguage.googleapis.com');
      expect(init.method).toBe('POST');
      const index = fetch.mock.calls.length - 1;
      return streamOf([`data: ${JSON.stringify(index < expressions.length ? call(expressions[index], index) : answer)}\n\n`]);
    });
    vi.stubGlobal('fetch', fetch);
    let text = '';
    await streamReply(settings('gemini'), key, [{role:'user',content:'Plot y = x^2 - 4x - 5 and mark the vertex and x-intercepts.'}], {signal:new AbortController().signal,onText:chunk => { text += chunk; }});
    expect(text).toContain('Vertex (2, -9)');
    expect(text).toContain('(5, 0)');
    expect(fetch).toHaveBeenCalledTimes(5);
    const last = JSON.parse(String(fetch.mock.calls[4][1]!.body)) as {tools?:unknown; contents:{role:string;parts:{functionResponse?:{response:{content:string}};thoughtSignature?:string}[]}[]; systemInstruction:{parts:{text:string}[]}};
    expect(last.tools).toBeUndefined();
    expect(last.systemInstruction.parts[0].text).toContain('Do not call any tools');
    expect(last.contents.filter(c => c.role === 'model').map(c => c.parts[0].thoughtSignature)).toEqual(['signature-0','signature-1','signature-2','signature-3']);
    const responses = last.contents.flatMap(c => c.parts).flatMap(part => part.functionResponse ? [JSON.parse(part.functionResponse.response.content).value] : []);
    expect(responses).toEqual([2,-9,-1,5]);
  });

  it('discards provisional no-tool prose when the provider still asks for a calculation', async () => {
    const call = (withText:boolean) => ({ candidates:[{content:{parts:[...(withText ? [{text:'Wrong provisional answer.'}] : []),{functionCall:{name:'calculate',args:{expression:'2+2'}}}]},finishReason:'STOP'}] });
    const answer = {candidates:[{content:{parts:[{text:'The verified answer is 4.'}]},finishReason:'STOP'}]};
    const fetch = vi.fn(async () => streamOf([`data: ${JSON.stringify(fetch.mock.calls.length <= 3 ? call(false) : fetch.mock.calls.length === 4 ? call(true) : answer)}\n\n`]));
    vi.stubGlobal('fetch', fetch);
    let text = '';
    await streamReply(settings('gemini'), key, messages, {signal:new AbortController().signal,onText:chunk => { text += chunk; }});
    expect(text).toBe('The verified answer is 4.');
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it('caps a parallel batch without silently executing only part of it', async () => {
    const parts = Array.from({length:17}, (_,i) => ({functionCall:{name:'calculate',args:{expression:`${i}+1`}}}));
    const fetch = vi.fn(async () => streamOf([`data: ${JSON.stringify({candidates:[{content:{parts},finishReason:'STOP'}]})}\n\n`]));
    vi.stubGlobal('fetch', fetch);
    let text = '';
    await streamReply(settings('gemini'), key, messages, {signal:new AbortController().signal,onText:chunk => {text += chunk;}});
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(text).toContain('could not finish');
    expect(text).not.toContain('The answer is');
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

describe('calculator finalization across providers', () => {
  it('continues an OpenAI-compatible final tool call with its matching result', async () => {
    const call = (i: number) => ({ choices:[{delta:{tool_calls:[{index:0,id:`id-${i}`,function:{name:'calculate',arguments:JSON.stringify({expression:`${i}+1`})}}]},finish_reason:'tool_calls'}] });
    const answer = {choices:[{delta:{content:'Done with verified results.'},finish_reason:'stop'}]};
    const fetch = vi.fn(async (url:string, init:RequestInit) => {
      expect(url).toContain('openrouter'); expect(init.method).toBe('POST');
      const i = fetch.mock.calls.length - 1;
      return streamOf([`data: ${JSON.stringify(i < 4 ? call(i) : answer)}\n\n`]);
    });
    vi.stubGlobal('fetch', fetch);
    let output = '';
    await streamReply(settings('openrouter'), key, messages, {signal:new AbortController().signal,onText:chunk => {output += chunk;}});
    expect(output).toBe('Done with verified results.');
    expect(fetch).toHaveBeenCalledTimes(5);
    const body = JSON.parse(String(fetch.mock.calls[4][1]!.body)) as { tools?:unknown; messages:{role:string;tool_call_id?:string;content?:string}[] };
    expect(body.tools).toBeUndefined();
    expect(body.messages.some(m => m.role === 'tool' && m.tool_call_id === 'id-3' && JSON.parse(m.content!).value === 4)).toBe(true);
    expect(body.messages.find(m => m.role === 'system')?.content).toContain('Do not call any tools');
  });

  it('does not execute unsolicited tool calls after a provider rejects tools', async () => {
    const fetch = vi.fn(async () => {
      if (fetch.mock.calls.length === 1) return new Response(JSON.stringify({error:{message:'tools not supported'}}), {status:400});
      return streamOf([`data: ${JSON.stringify({choices:[{delta:{tool_calls:[{index:0,id:'x',function:{name:'calculate',arguments:'{"expression":"3+4"}'}}]},finish_reason:'tool_calls'}]})}\n\n`]);
    });
    vi.stubGlobal('fetch', fetch);
    let output = '';
    await streamReply(settings('groq'), key, messages, {signal:new AbortController().signal,onText:chunk => {output += chunk;}});
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(output).toContain('calculator is unavailable');
    expect(output).not.toContain('7');
  });
});

it('preserves buffered partial text when finalization is interrupted', async () => {
  const call = {candidates:[{content:{parts:[{functionCall:{name:'calculate',args:{expression:'2+2'}}}]},finishReason:'STOP'}]};
  const partial = {candidates:[{content:{parts:[{text:'Partial explanation'}]}}]};
  const fetch = vi.fn(async () => streamOf([`data: ${JSON.stringify(fetch.mock.calls.length <= 3 ? call : partial)}\n\n`]));
  vi.stubGlobal('fetch', fetch);
  let text = '';
  await expect(streamReply(settings('gemini'), key, messages, {signal:new AbortController().signal,onText:chunk => {text += chunk;}})).rejects.toThrow('stream ended early');
  expect(text).toBe('Partial explanation');
});
