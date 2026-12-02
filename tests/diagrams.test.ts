import { describe, expect, it } from 'vitest';
import { diagramInstructions, parseTriangleDiagram } from '../shared/diagrams';
import { composeSystemPrompt, defaultPrompt } from '../shared/protocol';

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
  it('teaches the built-in model prompt to include lesson and per-question quiz diagrams', () => {
    expect(defaultPrompt).toContain(diagramInstructions);
    expect(diagramInstructions).toContain('automatically');
    expect(diagramInstructions).toContain('separate diagram beside each relevant question');
    expect(diagramInstructions).toContain('Do not calculate or reveal an unknown side');
    expect(diagramInstructions).toContain('text only or no diagrams');
    const examples = [...diagramInstructions.matchAll(/```agila-triangle\n([\s\S]*?)\n```/g)];
    expect(examples).toHaveLength(2);
    for (const example of examples) expect(parseTriangleDiagram(example[1])).toBeDefined();
  });

  it('keeps diagram guidance with additional custom instructions and respects replacement mode', () => {
    const prompt = { id: 'p', name: 'Teacher', text: 'Teach in Tagalog', replace: false };
    expect(composeSystemPrompt(prompt)).toContain(diagramInstructions);
    expect(composeSystemPrompt({ ...prompt, replace: true })).toBe(prompt.text);
  });
});
