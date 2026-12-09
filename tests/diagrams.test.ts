import { describe, expect, it } from 'vitest';
import { normalizeDiagramFences, parseTriangleDiagram } from '../shared/diagrams';
import { drawingInstructions } from '../shared/drawing';
import { composeSystemPrompt, defaultPrompt } from '../shared/protocol';

const diagramInstructions = drawingInstructions('triangle');

const valid = { a: '3 cm', b: '4 cm', c: '?', caption: 'Find the hypotenuse.' };

describe('triangle diagram format', () => {
  it('accepts quiz labels without solving or changing the unknown', () => {
    expect(parseTriangleDiagram(JSON.stringify(valid))).toEqual(valid);
  });

  it('supports symbolic labels, optional captions, and Unicode units', () => {
    expect(parseTriangleDiagram('{"a":" a ","b":"√2 cm","c":"c"}')).toEqual({ a: 'a', b: '√2 cm', c: 'c' });
  });

  it.each([
    '', '{"a":', 'null', '[]', '42',
    '{}', '{"a":"3","b":"4"}',
    JSON.stringify({ ...valid, a: 3 }),
    JSON.stringify({ ...valid, b: '' }),
    JSON.stringify({ ...valid, c: ' '.repeat(5) }),
    JSON.stringify({ ...valid, a: 'x'.repeat(17) }),
    JSON.stringify({ ...valid, caption: 'x'.repeat(161) }),
    JSON.stringify({ ...valid, caption: null }),
    JSON.stringify({ ...valid, a: '<script>' }),
    JSON.stringify({ ...valid, b: 'a\nb' }),
    JSON.stringify({ ...valid, c: '\u0000' }),
    JSON.stringify({ ...valid, svg: '<svg onload="alert(1)"/>' }),
    JSON.stringify({ ...valid, url: 'https://example.com/image.svg' }),
    '{"__proto__":{},"a":"3","b":"4","c":"?"}',
    ' '.repeat(2049),
  ])('rejects malformed, partial, oversized, or unsupported data: %s', source => {
    expect(parseTriangleDiagram(source)).toBeUndefined();
  });
});

describe('automatic teaching diagram instructions', () => {
  it('keeps diagram examples out of the global prompt and provides valid topical guidance', () => {
    expect(defaultPrompt).not.toContain(diagramInstructions);
    expect(defaultPrompt).not.toContain('agila-triangle');
    expect(defaultPrompt).toContain('Answer the actual question first');
    expect(diagramInstructions.length).toBeLessThan(1700);
    expect(defaultPrompt).toContain('MATH & CALCULATIONS');
    expect(defaultPrompt).toContain('calculator tool');
    expect(defaultPrompt).toContain('say what could not be verified rather than guessing');
    expect(defaultPrompt).toContain('Never answer with code');
    expect(diagramInstructions).toContain('agila-diagram');
    expect(diagramInstructions).toContain('leave unknown answers as ?');
    expect(diagramInstructions).toContain('text-only');
    expect(diagramInstructions).not.toContain('flowchart');
  });

  it('keeps general topicality with additive prompts and respects replacement mode', () => {
    const prompt = { id: 'p', name: 'Teacher', text: 'Teach in Tagalog', replace: false };
    expect(composeSystemPrompt(prompt)).toContain(defaultPrompt);
    expect(composeSystemPrompt(prompt)).not.toContain(diagramInstructions);
    expect(composeSystemPrompt({ ...prompt, replace: true })).toBe(prompt.text);
  });
});


describe('triangle fence recovery', () => {
  const json = JSON.stringify(valid);

  it.each(['ي', 'x', 'é'])('recovers a single stray letter %s after a valid diagram', letter => {
    const source = '```agila-triangle\n' + json + '\n' + letter + '```\n\n**Lesson**';
    expect(normalizeDiagramFences(source)).toBe(source.replace(letter + '```', '```'));
  });

  it('preserves CRLF, indentation, and a matching longer tilde fence', () => {
    const source = '   ~~~~agila-triangle\r\n' + json + '\r\n   ي~~~~\r\nText';
    expect(normalizeDiagramFences(source)).toBe(source.replace('ي~~~~', '~~~~'));
  });

  it('leaves valid diagrams and ordinary code unchanged', () => {
    for (const source of [
      '```agila-triangle\n' + json + '\n```',
      '```json\n' + json + '\nي```',
      '````text\n```agila-triangle\n' + json + '\nي```\n````',
      '```agila-triangle\n' + json + '\n',
    ]) expect(normalizeDiagramFences(source)).toBe(source);
  });

  it.each(['ي~~~', 'ي``', 'text```', '<script>```', '1```'])('does not guess at mismatched or ambiguous closers: %s', closer => {
    const source = '```agila-triangle\n' + json + '\n' + closer;
    expect(normalizeDiagramFences(source)).toBe(source);
  });

  it('does not recover incomplete, unsafe, or oversized diagrams', () => {
    for (const body of ['{"a":', '{"a":"<script>","b":"b","c":"c"}', ' '.repeat(2049) + json]) {
      const source = '```agila-triangle\n' + body + '\nي```';
      expect(normalizeDiagramFences(source)).toBe(source);
    }
  });

  it('handles multiple malformed diagrams and is idempotent', () => {
    const source = [1, 2, 3].map(() => '```agila-triangle\n' + json + '\nي```').join('\n\n');
    const normalized = normalizeDiagramFences(source);
    expect(normalized).not.toContain('ي```');
    expect(normalizeDiagramFences(normalized)).toBe(normalized);
  });
});
