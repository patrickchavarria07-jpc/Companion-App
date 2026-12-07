import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { drawingInstructions, parseDrawing, type DiagramKind } from '../shared/drawing';
import { normalizeDiagramFences } from '../shared/diagrams';
import { defaultPrompt } from '../shared/protocol';
import { drawingKind, withDiagramGuidance } from '../electron/diagram-guidance';
import { Markdown } from '../src/Markdown';
import { drawings } from './helpers/drawings';
import { nodeLines } from '../src/diagram-labels';

const block = (value: unknown) => '```agila-diagram\n' + JSON.stringify(value) + '\n```';
const render = (source: string) => renderToStaticMarkup(<Markdown text={source} />);
const turn = (content: string) => ({ role: 'user' as const, content });
const plot = drawings[7] as Extract<typeof drawings[number], { type: 'plot' }>;
const flow = drawings[10] as Extract<typeof drawings[number], { type: 'flowchart' }>;

describe('general declarative drawings', () => {
  it.each(drawings)('validates and renders $type without executing model content', drawing => {
    expect(parseDrawing(JSON.stringify(drawing))).toEqual(drawing);
    const html = render(block(drawing));
    expect(html).toContain('<figure');
    expect(html).toContain('role="img"');
    expect(html).toContain('<title>');
    expect(html).not.toContain('<pre>');
    expect(html).not.toMatch(/NaN|Infinity|undefined/);
    if ('caption' in drawing) expect(html).toContain('<figcaption>');
  });

  it('wraps node labels without splitting Unicode code points', () => {
    const label = 'a'.repeat(15) + '😀' + 'z'.repeat(10);
    const lines = nodeLines(label);
    expect(lines.join('')).toBe(label);
    expect(lines[0]).toBe('a'.repeat(15) + '😀');
    expect(lines[1]).toBe('z'.repeat(10));
  });

  it('supports new-format diagrams in list items beside math and citations', () => {
    const html = render('1. Find the radius.\n\n   ' + block(drawings[2]).replace(/\n/g, '\n   ') + '\n\nUse $A=\\pi r^2$.');
    expect(html).toContain('<ol>');
    expect(html).toContain('<figure');
    expect(html).toContain('class="katex"');
  });

  it('renders non-right triangles without a right-angle marker', () => {
    expect(render(block(drawings[0]))).not.toContain('triangle-angle');
    // Measured 3-4-5: a genuine right angle, so the square marker is drawn.
    expect(render(block(drawings[2]))).toContain('triangle-angle');
    // `right: true` on a label-only figure is honoured with a right-triangle sketch, so the square
    // sits on a corner that really is 90°.
    expect(render(block(drawings[1]))).toContain('class="triangle-angle"');
    // The unknown side keeps its label, and the app never invents a value for it.
    expect(render(block(drawings[1]))).toContain('>?</text>');
    expect(render(block(drawings[1]))).not.toContain('>5</text>');
  });

  it('maps numeric samples to bounded SVG points and shows axis ranges', () => {
    const html = render(block(plot));
    expect(html).toContain('<polyline');
    expect(html).toContain('>-2</text>');
    expect(html).toContain('>2</text>');
    expect(html).toContain('Graph. x from -2 to 2');
    // Axes outside the sampled domain are still placed in view, never off-canvas.
    const offOrigin = render(block({ ...plot, xRange: [1, 4], yRange: [2, 5], points: [[1, 2], [4, 5]] }));
    expect(offOrigin).toContain('plot-tick');
    expect(offOrigin).not.toContain('NaN');
  });

  it('draws flowchart links, including branches/backwards links, without external markers', () => {
    const html = render(block(flow));
    expect(html).toContain('Start');
    expect(html).toContain('Retry');
    expect(html).toContain('b to a: Retry');
    expect(html).not.toContain('url(');
    expect(html).not.toContain('href=');
  });

  const invalid: unknown[] = [
    null, [], 42, {}, { type: 'svg', source: '<svg/>' },
    { type: 'circle', radius: '' },
    { type: 'circle', radius: 'r', url: 'https://example.com' },
    { type: 'circle', radius: '<script>' }, { type: 'circle', radius: 'x\ny' },
    { type: 'circle', radius: 'x'.repeat(25) },
    { ...drawings[0], right: 'yes' }, { ...drawings[0], a: 'x'.repeat(17) },
    { type: 'rectangle', width: '4', height: null },
    { ...plot, points: [[0, 0]] }, { ...plot, points: Array(81).fill([0, 0]) },
    { ...plot, points: [[0, 0], [3, 1]] }, { ...plot, points: [[0, 0, 1], [1, 1]] },
    { ...plot, points: [[0, 0], ['1', 1]] }, { ...plot, xRange: [1, -1] },
    { ...plot, yRange: [0, 0] }, { ...plot, yRange: [0, 0.0001] },
    { ...plot, xRange: [-10001, 10001] }, { ...plot, xLabel: '<b>' },
    { ...flow, nodes: [] }, { ...flow, nodes: Array(11).fill({ id: 'a', label: 'A' }) },
    { ...flow, nodes: [{ id: 'a', label: 'A' }, { id: 'a', label: 'B' }] },
    { ...flow, edges: [{ from: 'a', to: 'missing' }] }, { ...flow, edges: [{ from: 'a', to: 'a' }] },
    { ...flow, edges: Array(17).fill({ from: 'a', to: 'b' }) },
    { ...flow, nodes: [{ id: 'x y', label: 'No' }] },
    { ...flow, edges: [{ from: 'a', to: 'b', onload: 'alert(1)' }] },
    { ...drawings[0], caption: 'x'.repeat(601) }, { ...drawings[0], caption: null },
  ];
  it.each(invalid.map((value, i) => [i, value] as const))('rejects invalid structure %s and leaves it readable', (_i, value) => {
    expect(parseDrawing(JSON.stringify(value))).toBeUndefined();
    const html = render(block(value));
    expect(html).toContain('<pre><code class="language-agila-diagram">');
    expect(html).not.toContain('<figure');
    expect(html).not.toContain('<script>');
  });

  it('keeps a figure whose free text is merely too long, shortening the text instead', () => {
    // A model writing a 300-character caption, or a node label one character over the limit, used to
    // destroy the whole diagram and leave raw JSON on screen.
    const longCaption = parseDrawing(JSON.stringify({ ...drawings[0], caption: 'c'.repeat(500) })) as { caption: string };
    expect(longCaption.caption.length).toBeLessThanOrEqual(160);
    expect(longCaption.caption.endsWith('…')).toBe(true);

    // Every label the validator accepts is displayable: long ones are shortened for the figure.
    const clamped = parseDrawing(JSON.stringify({
      type: 'flowchart', nodes: [{ id: 'a', label: 'x'.repeat(200) }, { id: 'b', label: 'B' }], edges: [],
    })) as { nodes: { label: string }[] };
    expect(clamped.nodes[0].label.length).toBeLessThanOrEqual(120);
    // A label far beyond any real use is still rejected as an unbounded payload.
    expect(parseDrawing(JSON.stringify({
      type: 'flowchart', nodes: [{ id: 'a', label: 'x'.repeat(300) }, { id: 'b', label: 'B' }], edges: [],
    }))).toBeUndefined();
  });

  it('renders the diagram that was rejected in practice: a 49-character node label', () => {
    // This exact figure (photosynthesis) was discarded and shown as raw JSON because one node label
    // ran one character past a 48-character limit. Structural limits must not police prose.
    const label = 'Chloroplasts capture energy & transform molecules';
    expect(label.length).toBeGreaterThan(48);
    const html = render(block({
      type: 'flowchart',
      nodes: [
        { id: 'inputs', label: 'Sunlight, Water, Carbon Dioxide' },
        { id: 'plant', label, shape: 'process' },
        { id: 'outputs', label: 'Glucose (sugar) & Oxygen' },
      ],
      edges: [{ from: 'inputs', to: 'plant' }, { from: 'plant', to: 'outputs' }],
      caption: 'The basic recipe for plant food.',
    }));
    expect(html).toContain('<figure');
    expect(html).not.toContain('<pre>');
    expect(html).toContain('Sunlight');
    expect(html).toContain('Chloroplasts');
    expect(html).toContain('<figcaption>');
  });

  it.each(['{"type":', ' '.repeat(12001), '{"type":"plot","points":[[0,0],[1,1]],"xRange":[0,1e309],"yRange":[0,1]}', '{"type":"circle","radius":"r","__proto__":{}}'])('rejects partial, oversized or unsafe JSON', source => {
    expect(parseDrawing(source)).toBeUndefined();
  });

  it('escapes text and does not render arbitrary SVG or image URLs', () => {
    expect(render(block({ type: 'circle', radius: 'a & b' }))).toContain('a &amp; b');
    expect(render(block({ type: 'circle', radius: 'r', svg: '<svg onload="alert(1)"/>' }))).not.toContain('<figure');
    expect(render(block({ type: 'circle', radius: 'r', image: 'https://example.com/x.png' }))).not.toContain('<img');
  });

  it('normalizes only validated new-format diagram fences and preserves following prose', () => {
    const source = block(drawings[2]).replace(/```$/, 'ي```') + '\n\n**Explanation**';
    const normalized = normalizeDiagramFences(source);
    expect(normalized).not.toContain('ي```');
    expect(normalizeDiagramFences(normalized)).toBe(normalized);
    expect(render(source)).toContain('<strong>Explanation</strong>');
    // A circle with no measurement is now a valid schematic, so use a genuinely invalid block.
    const invalid = '```agila-diagram\n{"type":"circle","radius":"r","url":"x"}\nي```';
    expect(normalizeDiagramFences(invalid)).toBe(invalid);
  });

  it('renders multiple diagrams and preserves ordinary code and incomplete streamed output', () => {
    expect(render(drawings.map(block).join('\n\n')).match(/<figure/g)).toHaveLength(drawings.length);
    expect(render('```json\n' + JSON.stringify(drawings[2]) + '\n```')).toContain('<pre>');
    expect(render('```agila-diagram\n{"type":"circle","radius":')).toContain('<pre>');
  });
});

describe('selective drawing capabilities', () => {
  it.each([
    ['Draw an equilateral triangle.', 'triangle'], ['Teach me about the area of circles.', 'circle'],
    ['Draw a circle with radius 5.', 'circle'], ['Show a rectangle 4 by 8.', 'rectangle'],
    ['Graph y = x^2.', 'plot'], ['Plot these points: (0,0), (1,1).', 'plot'],
    ['Make a flowchart of the water cycle.', 'flowchart'], ['Draw a diagram of photosynthesis.', 'flowchart'],
    ['Draw a diagram of this short story.', 'flowchart'],
  ] as const)('selects only the requested format for %s', (request, kind) => {
    expect(drawingKind([turn(request)])).toBe(kind);
    const prompt = withDiagramGuidance(defaultPrompt, [turn(request)]);
    expect(prompt).toContain(drawingInstructions(kind));
    expect(prompt).not.toContain('agila-triangle');
    for (const other of ['triangle', 'circle', 'rectangle', 'plot', 'flowchart'] as DiagramKind[]) {
      if (other !== kind) expect(prompt).not.toContain(`"type":"${other}"`);
    }
  });

  it.each([
    'Define circle.', 'What does flowchart mean?', 'Write a poem about a circle.',
    'Tell me the plot of a novel.', 'I bought a plot of land.', 'What is the plot of Hamlet?',
    'Do not make a flowchart.', 'Explain the area of a circle without drawings.', 'What are social circles?', 'Draw a photorealistic cat.',
    'Graph y = x, text only.', 'Draw a rectangle without diagrams.',
    'Explain the meaning of need.', 'Make a quiz about history.',
  ])('does not activate drawing for %s', request => {
    expect(withDiagramGuidance(defaultPrompt, [turn(request)])).toBe(defaultPrompt);
  });

  it('inherits the current user-established type, never assistant suggestions or stale topics', () => {
    const circle = [turn('Teach me the area of a circle.')];
    expect(drawingKind([...circle, turn('Show a diagram.')])).toBe('circle');
    expect(drawingKind([...circle, turn('Give me 3 quiz questions.')])).toBe('circle');
    expect(drawingKind([...circle, turn('Define need.'), turn('Show a diagram.')])).toBeUndefined();
    expect(drawingKind([turn('Hello'), { role: 'assistant', content: 'Let us plot y=x' }, turn('Show a diagram.')])).toBeUndefined();
    expect(drawingKind([...circle, turn('Make a flowchart of a recipe.'), turn('One more example.')])).toBe('flowchart');
  });

  it('keeps built-in prompts free of drawing formats, even after other turns used drawings', () => {
    expect(defaultPrompt).not.toContain('agila-diagram');
    expect(defaultPrompt).not.toContain('agila-triangle');
    for (const kind of ['triangle', 'circle', 'rectangle', 'plot', 'flowchart'] as DiagramKind[]) {
      const instructions = drawingInstructions(kind);
      // The guidance stays a bounded addition to the prompt, not a second system prompt.
      expect(instructions.length).toBeLessThan(1700);
      expect(instructions).toContain('leave unknown answers as ?');
    }
    expect(withDiagramGuidance('My replacement prompt', [turn('Draw a circle.')])).toBe('My replacement prompt');
  });
});
