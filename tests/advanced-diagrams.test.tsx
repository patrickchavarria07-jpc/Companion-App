import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Markdown } from '../src/Markdown';
import { parseDrawing, type Drawing } from '../shared/drawing';
import { defaultPrompt, type Message } from '../shared/protocol';
import { drawingKinds, withDiagramGuidance } from '../electron/diagram-guidance';
import { fitNetFaces, prismNetFaces } from '../src/components/advanced-layout';
import { flowLabelLines, structuredLayout } from '../src/components/drawing-layout';

const block = (value: unknown) => '```agila-diagram\n' + JSON.stringify(value) + '\n```';
const render = (value: unknown) => renderToStaticMarkup(<Markdown text={block(value)} />);
const user = (content: string): Message[] => [{ role: 'user', content }];

describe('richer declarative diagrams', () => {
  it('renders flowchart notation, swimlanes, and larger graphs', () => {
    const shapes = ['terminator', 'input-output', 'database', 'subroutine', 'document', 'decision', 'process'] as const;
    const diagram = {
      type: 'flowchart', direction: 'right',
      lanes: [{ id: 'team', label: 'Team A' }],
      nodes: shapes.map((shape, index) => ({ id: `n${index}`, label: `Step ${index}`, shape, lane: 'team' })),
      edges: shapes.slice(0, -1).map((_, index) => ({ from: `n${index}`, to: `n${index + 1}`, label: 'next' })),
    };
    const parsed = parseDrawing(JSON.stringify(diagram));
    expect(parsed?.type).toBe('flowchart');
    const html = render(diagram);
    expect(html).not.toContain('Could not draw');
    for (const className of ['flow-lane', 'flow-terminator', 'flow-input-output', 'flow-database', 'flow-subroutine', 'flow-document', 'flow-decision']) expect(html).toContain(className);
    expect(html).toContain('Team A');
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it('renders mind maps, state machines, sequence diagrams, and solids', () => {
    const mindMap = { type: 'mind-map', root: 'root', nodes: [{ id: 'root', label: 'Topic' }, { id: 'child', label: 'Branch' }], edges: [{ from: 'root', to: 'child' }] };
    const stateMachine = { type: 'state-machine', initial: 'idle', final: 'done', states: [{ id: 'idle', label: 'Idle' }, { id: 'done', label: 'Done' }], transitions: [{ from: 'idle', to: 'done', label: 'Finish', guard: 'ready' }] };
    const sequence = { type: 'sequence-diagram', participants: [{ id: 'a', label: 'User' }, { id: 'b', label: 'Server' }], messages: [{ from: 'a', to: 'b', label: 'Request' }, { from: 'b', to: 'a', label: 'Response', kind: 'return' }, { from: 'a', to: 'a', label: 'Retry' }] };
    const solid = { type: 'solid', shape: 'cone', radius: 3, height: 8, label: 'Cone' };
    for (const [diagram, marker] of [[mindMap, 'mind-map'], [stateMachine, 'state-final'], [sequence, 'sequence-diagram'], [solid, 'solid-cone']] as const) {
      expect(parseDrawing(JSON.stringify(diagram))).toBeDefined();
      const html = render(diagram);
      expect(html).not.toContain('Could not draw');
      expect(html).toContain(marker);
      expect(html).not.toMatch(/NaN|Infinity/);
    }
    expect(render(stateMachine)).toContain('state-initial-marker');
    expect(render(sequence)).toContain('structured-return');
  });

  it('accepts the larger graph boundary with distinct edges', () => {
    const nodes = Array.from({ length: 24 }, (_, index) => ({ id: `n${index}`, label: `Node ${index}` }));
    const edges = Array.from({ length: 48 }, (_, index) => ({ from: `n${index % 24}`, to: `n${(index + 1) % 24}`, label: `edge ${index}` }));
    const diagram = { type: 'flowchart', nodes, edges };
    expect(parseDrawing(JSON.stringify(diagram))).toBeDefined();
    const html = render(diagram);
    expect(html).not.toContain('Could not draw');
    expect(html).not.toMatch(/NaN|Infinity/);
    expect(parseDrawing(JSON.stringify({ ...diagram, nodes: [...nodes, { id: 'overflow', label: 'Overflow' }] }))).toBeUndefined();
  });

  it('renders polygonal solid nets and section planes', () => {
    const diagram = { type: 'solid', shape: 'prism', width: 4, height: 6, depth: 3, sides: 6, view: 'net', label: 'Hex prism' };
    expect(parseDrawing(JSON.stringify(diagram))).toBeDefined();
    expect(render(diagram)).toContain('6-sided prism net');
    const projected = render({ ...diagram, view: 'solid', crossSection: 'vertical', at: 0.4 });
    expect(projected).toContain('solid-prism');
    expect(projected).toContain('solid-section');
    expect(projected).toContain('Hex prism');
  });

  it('renders complete rectangular nets and connected congruent polygonal prism nets', () => {
    const rectangular: Extract<Drawing, { type: 'solid' }> = { type: 'solid', shape: 'prism', width: 4, height: 6, depth: 3, view: 'net' };
    const rectangularHtml = render(rectangular);
    expect(rectangularHtml.match(/<rect class="solid-face"/g)).toHaveLength(6);
    expect(rectangularHtml).not.toMatch(/NaN|Infinity/);

    for (const sides of [3, 6, 8]) {
      const diagram: Extract<Drawing, { type: 'solid' }> = { ...rectangular, sides, label: `${sides}-sided prism` };
      const faces = prismNetFaces(diagram), fitted = fitNetFaces(faces);
      const projected = faces.map(face => face.map(fitted.point));
      expect(projected).toHaveLength(sides + 2);
      expect(projected.flat().every(point => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);

      const pointKey = (point: { x: number; y: number }) => `${point.x.toFixed(6)},${point.y.toFixed(6)}`;
      const edgeUses = new Map<string, number[]>();
      projected.forEach((face, index) => face.forEach((point, vertex) => {
        const next = face[(vertex + 1) % face.length];
        const edge = [pointKey(point), pointKey(next)].sort().join('|');
        edgeUses.set(edge, [...edgeUses.get(edge) ?? [], index]);
      }));
      const adjacency = projected.map(() => new Set<number>());
      for (const users of edgeUses.values()) if (users.length === 2) {
        adjacency[users[0]].add(users[1]);
        adjacency[users[1]].add(users[0]);
      }
      const visited = new Set<number>([0]), queue = [0];
      while (queue.length) {
        const index = queue.shift()!;
        for (const next of adjacency[index]) if (!visited.has(next)) { visited.add(next); queue.push(next); }
      }
      expect(visited.size).toBe(projected.length);

      const sideLengths = (face: { x: number; y: number }[]) => face.map((point, index) => {
        const next = face[(index + 1) % face.length];
        return Math.hypot(point.x - next.x, point.y - next.y);
      }).sort((a, b) => a - b);
      const base = sideLengths(projected[0]), opposite = sideLengths(projected.at(-1)!);
      base.forEach((length, index) => expect(length).toBeCloseTo(opposite[index], 6));

      const html = render(diagram);
      expect(html.match(/<polygon class="solid-face"/g)).toHaveLength(sides + 2);
      expect(html).not.toMatch(/NaN|Infinity/);
    }
  });

  it('sizes structured nodes for every wrapped label line', () => {
    const label = 'word '.repeat(48).trim();
    const diagram: Extract<Drawing, { type: 'mind-map' }> = { type: 'mind-map', nodes: [{ id: 'root', label }], edges: [] };
    const layout = structuredLayout(diagram), node = layout.nodes.find(item => item.node.id === 'root')!;
    const lines = flowLabelLines({ id: 'root', label });
    expect(lines.length).toBeGreaterThan(2);
    expect(node.height).toBeGreaterThanOrEqual(lines.length * 16 + 14);
    const html = render(diagram);
    expect(html.match(/<tspan/g)).toHaveLength(lines.length);
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it('describes solid views, dimensions, ARIA, and scale honestly', () => {
    const accessible = (diagram: Extract<Drawing, { type: 'solid' }>) => {
      const html = render(diagram);
      const aria = /<svg[^>]*aria-label="([^"]+)"/.exec(html)?.[1];
      const title = /<title>([^<]+)<\/title>/.exec(html)?.[1];
      expect(aria).toBeDefined();
      expect(title).toBeDefined();
      expect(aria).toBe(title);
      return html;
    };
    const projected = accessible({ type: 'solid', shape: 'cone', radius: 3, height: 8, label: 'Cone' });
    expect(projected).toContain('Cone — projected 3D view; radius 3, height 8.');
    expect(projected).toContain('Schematic projection, not to scale.');
    expect(projected).not.toContain('section plane');
    const sectioned = accessible({ type: 'solid', shape: 'cone', radius: 3, height: 8, crossSection: 'vertical', at: 0.4 });
    expect(sectioned).toContain('vertical schematic section plane at 0.4 of the height');
    const net = accessible({ type: 'solid', shape: 'prism', width: 4, height: 6, depth: 3, view: 'net' });
    expect(net).toContain('Rectangular prism — flat net');
    expect(net).toContain('Uniform scale within the net.');
    const sphere = accessible({ type: 'solid', shape: 'sphere', radius: 3, view: 'net' });
    expect(sphere).toContain('Sphere — no planar net');
    expect(sphere).not.toContain('Sphere — flat net');
    const custom = accessible({ type: 'solid', shape: 'cone', radius: 3, height: 8, label: 'My solid' });
    expect(custom).toContain('My solid (cone) — projected 3D view');
    expect(custom).not.toContain('My solid cone');
  });

  it('rejects unsafe labels and invalid references without emitting markup', () => {
    expect(parseDrawing(JSON.stringify({ type: 'mind-map', nodes: [{ id: 'a', label: '<script>alert(1)</script>' }], edges: [] }))).toBeUndefined();
    expect(parseDrawing(JSON.stringify({ type: 'sequence-diagram', participants: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], messages: [{ from: 'a', to: 'missing' }] }))).toBeUndefined();
    expect(parseDrawing(JSON.stringify({ type: 'solid', shape: 'cone', radius: -1, height: 4 }))).toBeUndefined();
  });
});

describe('automatic geometry constructions', () => {
  const triangle = [[0, 0], [4, 0], [0, 3]];
  it('compiles bounded construction operations into ordinary geometry primitives', () => {
    const diagram = {
      type: 'geometry', polygons: [{ vertices: triangle }],
      constructions: [
        { operation: 'regular-polygon', center: [0, 0], radius: 2, sides: 6, label: 'Hexagon' },
        { operation: 'median', vertices: triangle, from: 0, label: 'Median' },
        { operation: 'perpendicular-bisector', from: [0, 0], to: [4, 0] },
        { operation: 'circumcircle', vertices: triangle, label: 'Circumcircle' },
        { operation: 'arc', center: [0, 0], radius: 2, startAngle: 0, endAngle: 90, label: 'Quarter arc' },
        { operation: 'sector', center: [0, 0], radius: 1, startAngle: 0, endAngle: 45 },
        { operation: 'transform', vertices: [[1, 1], [2, 1], [1, 2]], transform: 'rotate', angle: 90, transformedLabel: 'Rotated' },
        { operation: 'unit-circle' },
      ],
    };
    const parsed = parseDrawing(JSON.stringify(diagram));
    expect(parsed?.type).toBe('geometry');
    if (parsed?.type !== 'geometry') throw new Error('missing geometry');
    expect(parsed.polygons?.length).toBeGreaterThan(1);
    expect(parsed.circles?.length).toBeGreaterThan(1);
    expect(parsed.points?.some(point => point.label === 'Midpoint')).toBe(true);
    const html = render(diagram);
    expect(html).not.toContain('Could not draw');
    expect(html).toContain('Hexagon');
    expect(html).toContain('Rotated');
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it('supports translation and dilation and rejects degenerate or unsafe constructions', () => {
    const translated = { type: 'geometry', constructions: [{ operation: 'transform', vertices: [[0, 0], [2, 0], [0, 2]], transform: 'translate', by: [3, 4] }, { operation: 'transform', vertices: [[0, 0], [2, 0], [0, 2]], transform: 'dilate', factor: 2 }] };
    expect(parseDrawing(JSON.stringify(translated))?.type).toBe('geometry');
    expect(parseDrawing(JSON.stringify({ type: 'geometry', constructions: [{ operation: 'circumcircle', vertices: [[0, 0], [1, 0], [2, 0]] }] }))).toBeUndefined();
    expect(parseDrawing(JSON.stringify({ type: 'geometry', constructions: [{ operation: 'regular-polygon', center: [0, 0], radius: 2, sides: 2 }] }))).toBeUndefined();
    expect(parseDrawing(JSON.stringify({ type: 'geometry', constructions: [{ operation: 'sector', center: [0, 0], radius: 1, startAngle: 0, endAngle: 1e-12 }] }))).toBeUndefined();
    expect(parseDrawing(JSON.stringify({ type: 'geometry', constructions: [{ operation: 'transform', vertices: triangle, transform: 'dilate', factor: 1e-12 }] }))).toBeUndefined();
    expect(parseDrawing(JSON.stringify({ type: 'geometry', constructions: [{ operation: 'unit-circle', href: 'https://example.com' }] }))).toBeUndefined();
  });
});

describe('mixed-family guidance', () => {
  it('selects multiple explicitly requested formats and asks for separate fences', () => {
    const messages = user('Draw a bar chart and a flowchart, plus a coordinate geometry figure.');
    expect(drawingKinds(messages)).toEqual(expect.arrayContaining(['bar-chart', 'flowchart', 'geometry']));
    const prompt = withDiagramGuidance(defaultPrompt, messages);
    expect(prompt).toContain('"type":"bar-chart"');
    expect(prompt).toContain('"type":"flowchart"');
    expect(prompt).toContain('"type":"geometry"');
    expect(prompt).toContain('separate fenced');
  });

  it('routes dedicated diagram families without changing text-only opt-out', () => {
    expect(drawingKinds(user('Draw a mind map of photosynthesis.'))).toEqual(['mind-map']);
    expect(drawingKinds(user('Draw a UML sequence diagram.'))).toEqual(['sequence-diagram']);
    expect(drawingKinds(user('Draw a state machine for login.'))).toEqual(['state-machine']);
    expect(drawingKinds(user('Visualize a square inscribed inside a circle centered at the origin.'))).toEqual(['inscribed-square']);
    expect(drawingKinds(user('Explain a flowchart in text only, no diagram'))).toEqual([]);
  });

  it('keeps specialized geometry formats without redundant generic shape formats', () => {
    expect(drawingKinds(user('Draw a circle centered at (2, -3) with radius 5.'))).toEqual(['coordinate-circle']);
    expect(drawingKinds(user('Draw a triangle with vertices A(1, 1), B(5, 1), and C(3, 4).'))).toEqual(['geometry']);
    expect(drawingKinds(user('Draw a triangle with a circle inscribed in it.'))).toEqual(['triangle-incircle']);
    const mixed = drawingKinds(user('Draw a triangle with an incircle and a bar chart.'));
    expect(mixed).toHaveLength(2);
    expect(mixed).toEqual(expect.arrayContaining(['triangle-incircle', 'bar-chart']));
    expect(mixed).not.toContain('circle');
    expect(mixed).not.toContain('triangle');
    const coordinateMixed = drawingKinds(user('Draw a triangle with vertices A(1, 1), B(5, 1), C(3, 4), plus a bar chart.'));
    expect(coordinateMixed).toHaveLength(2);
    expect(coordinateMixed).toEqual(expect.arrayContaining(['geometry', 'bar-chart']));
    expect(coordinateMixed).not.toContain('triangle');
    expect(drawingKinds(user('Draw a triangle with vertices A(0, 0), B(2, 0), C(0, 2) and an incircle.'))).toEqual(['triangle-incircle']);
    const circleAndRectangle = drawingKinds(user('Draw a coordinate circle and a rectangle.'));
    expect(circleAndRectangle).toHaveLength(2);
    expect(circleAndRectangle).toEqual(expect.arrayContaining(['coordinate-circle', 'rectangle']));
    expect(circleAndRectangle).not.toContain('geometry');
  });

  it('keeps circle-inside-square as one construction in mixed requests', () => {
    expect(drawingKinds(user('Draw a circle inscribed in a square.'))).toEqual(['geometry']);
    expect(drawingKinds(user('Draw a circle centered at the origin inscribed in a square.'))).toEqual(['geometry']);
    expect(drawingKinds(user('Draw a coordinate circle inscribed in a square.'))).toEqual(['geometry']);
    const mixed = user('Draw a circle inscribed in a square and a bar chart.');
    expect(drawingKinds(mixed)).toEqual(['bar-chart', 'geometry']);
    expect(withDiagramGuidance(defaultPrompt, mixed)).toContain('one geometry object containing both a square polygon and a circle');
    expect(drawingKinds(user('Draw a circle inscribed in a square and then a rectangle.'))).toEqual(['geometry', 'rectangle']);
    // Independent shapes remain separate, and the established reverse construction is unchanged.
    expect(drawingKinds(user('Draw a circle and a square.'))).toEqual(['circle', 'rectangle']);
    expect(drawingKinds(user('Draw a square inscribed in a circle.'))).toEqual(['inscribed-square']);
  });

  it('preserves several different diagram fences in one Markdown answer', () => {
    const text = [
      block({ type: 'bar-chart', categories: ['A'], series: [{ label: 'Value', values: [2] }] }),
      block({ type: 'flowchart', nodes: [{ id: 'a', label: 'Start' }], edges: [] }),
      block({ type: 'geometry', points: [{ x: 0, y: 0, label: 'Origin' }] }),
    ].join('\n\n');
    const html = renderToStaticMarkup(<Markdown text={text} />);
    expect(html.match(/<figure class="app-diagram"/g)).toHaveLength(3);
    expect(html).toContain('Start');
    expect(html).toContain('Origin');
  });
});

describe('declarative fence compatibility', () => {
  it('recognizes every new family in an explicit plain JSON fence', () => {
    const diagrams = [
      { type: 'mind-map', nodes: [{ id: 'root', label: 'Root' }], edges: [] },
      { type: 'state-machine', initial: 'idle', states: [{ id: 'idle', label: 'Idle' }], transitions: [] },
      { type: 'sequence-diagram', participants: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], messages: [{ from: 'a', to: 'b' }] },
      { type: 'solid', shape: 'cone', radius: 1, height: 2 },
    ];
    for (const diagram of diagrams) {
      const source = '```json\n' + JSON.stringify(diagram) + '\n```';
      const html = renderToStaticMarkup(<Markdown text={source} drawingRequest="Draw the diagram." />);
      expect(html).toContain('class="app-diagram"');
      expect(html).not.toContain('language-json');
    }
  });
});
