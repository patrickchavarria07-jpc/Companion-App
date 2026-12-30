import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseDrawing } from '../shared/drawing';
import { drawingKind } from '../electron/diagram-guidance';
import { Markdown } from '../src/Markdown';
import type { Message } from '../shared/protocol';

const render = (text: string, streaming = false) => renderToStaticMarkup(<Markdown text={text} streaming={streaming} />);
const block = (value: unknown) => '```agila-diagram\n' + JSON.stringify(value) + '\n```';
const triangle = { type: 'geometry', polygons: [{ vertices: [['0','0'], {x:'4',y:0}, [0,3]], fill: '#abcdef' }], segments: [{ from: [0,0], to: [4,0], rightAngle: true }, { from: [0,0], to: [0,3] }], points: [{ x: '4', y: '0', label: 'B' }] };

describe('Cartesian geometry', () => {
  it('normalizes coordinates and renders a right triangle at equal scale', () => {
    const diagram = parseDrawing(JSON.stringify(triangle));
    expect(diagram?.type).toBe('geometry');
    if (diagram?.type !== 'geometry') throw new Error('missing geometry');
    expect(diagram.polygons?.[0].vertices).toEqual([[0,0],[4,0],[0,3]]);
    const html = render(block(triangle));
    expect(html).toContain('geometry-right-angle');
    expect(html).toContain('>B</text>');
    const coords = html.match(/<polygon[^>]*points="([^"]+)"/)?.[1].split(' ').map(p => p.split(',').map(Number));
    expect(coords).toBeDefined();
    expect(Math.abs((coords![1][0] - coords![0][0]) / (coords![2][1] - coords![0][1]))).toBeCloseTo(4 / 3);
    expect(coords![2][1]).toBeLessThan(coords![0][1]);
  });
  it('supports larger polygons and mixed primitives, but rejects unsafe data', () => {
    const polygon = Array.from({length: 16}, (_, i) => [Math.cos(i * Math.PI / 8), Math.sin(i * Math.PI / 8)]);
    expect(parseDrawing(JSON.stringify({type:'geometry', polygons:[{vertices:polygon}], circles:[{center:[0,0],radius:'1'}]}))).toBeDefined();
    expect(parseDrawing(JSON.stringify({type:'polygon', vertices:polygon}))).toBeDefined();
    expect(parseDrawing(JSON.stringify({type:'geometry', polygons:[{vertices:polygon, fill:'url(https://example.com)'}]}))).toBeUndefined();
    expect(parseDrawing(JSON.stringify({type:'geometry', points:[{x:0,y:0,label:'<script>'}]}))).toBeUndefined();
  });
  it('shows a placeholder for incomplete streams and a notice for malformed finished data', () => {
    expect(render('```agila-diagram\n{"type":', true)).toContain('Drawing diagram');
    expect(render('1. Example\n\n   ```agila-diagram\n   {"type":', true)).toContain('Drawing diagram');
    expect(render('```agila-diagram\n{"type":\n```')).toContain('Could not draw this diagram');
    expect(render(block(triangle), true)).toContain('<polygon');
  });
  it('routes coordinate shapes while preserving explicit text-only and function plots', () => {
    const turn = (content: string) => [{role:'user', content}] as Message[];
    expect(drawingKind(turn('Draw a right triangle with vertices (0,0), (4,0), (0,3)'))).toBe('geometry');
    expect(drawingKind(turn('Graph y = x^2'))).toBe('plot');
    expect(drawingKind(turn('Explain vertices in text only, no diagram'))).toBeUndefined();
  });
});

describe('geometry color compatibility', () => {
  const exactTriangle = {
    type: 'geometry', viewport: { xMin: -1.5, xMax: 5, yMin: -1.5, yMax: 4 },
    polygons: [{ vertices: [[0, 0], [4, 0], [0, 3]], fill: 'rgba(100, 150, 250, 0.1)' }],
    segments: [{ from: [0, 0], to: [4, 0], label: '4', rightAngle: true }, { from: [0, 0], to: [0, 3], label: '3' }, { from: [4, 0], to: [0, 3], label: '5' }],
    points: [{ x: 0, y: 0, label: 'A (90°)' }, { x: 4, y: 0, label: 'B (36.87°)' }, { x: 0, y: 3, label: 'C (53.13°)' }],
    caption: 'A 3-4-5 right-angled triangle with interior angles.',
  };
  it('renders a 3-4-5 triangle including sides, angles, marker and translucent fill', () => {
    const html = render(block(exactTriangle));
    expect(html).not.toContain('Could not draw');
    expect(html).toContain('fill:rgba(100, 150, 250, 0.1)');
    expect(html).toContain('geometry-right-angle');
    for (const text of ['>3</text>', '>4</text>', '>5</text>', 'A (90°)', 'B (36.87°)', 'C (53.13°)']) expect(html).toContain(text);
  });
  it('renders the reported triangle with an optional blank polygon label', () => {
    const reported = {
      type: 'geometry',
      viewport: { xMin: -1.5, xMax: 5.5, yMin: -1.5, yMax: 4.5, showAxes: true, showGrid: true },
      polygons: [{ ...exactTriangle.polygons[0], label: ' ' }],
      segments: exactTriangle.segments,
      points: exactTriangle.points,
    };
    expect(parseDrawing(JSON.stringify(reported))).toMatchObject({ polygons: exactTriangle.polygons });
    const html = renderToStaticMarkup(<Markdown text={block(reported)} drawingRequest="Plot a right-angled triangle with vertices at A(0,0), B(4,0), and C(0,3). Label the lengths of all three sides and display the interior angles." />);
    expect(html).not.toContain('Could not draw');
    for (const text of ['fill:rgba(100, 150, 250, 0.1)', 'geometry-right-angle', '>3</text>', '>4</text>', '>5</text>', 'A (90°)', 'B (36.87°)', 'C (53.13°)']) expect(html).toContain(text);
  });
  it.each(['rgb(1, 2, 255)', 'rgba(1,2,3,.5)', '#1234', '#11223344', 'transparent'])('accepts safe literal %s', fill => {
    expect(parseDrawing(JSON.stringify({ ...exactTriangle, polygons: [{ ...exactTriangle.polygons[0], fill }] }))).toBeDefined();
  });
  it.each(['url(https://example.com/x)', 'var(--x)', 'rgba(1,2,256,0.1)', 'rgba(1,2,3,1.1)', 'rgba(1,2,3)', 'rgb(1,2,3,0.5)', 'red;stroke:url(x)'])('rejects unsafe or invalid paint %s', fill => {
    expect(parseDrawing(JSON.stringify({ ...exactTriangle, polygons: [{ ...exactTriangle.polygons[0], fill }] }))).toBeUndefined();
  });
});

describe('requested interior angles', () => {
  const source = block({ type: 'geometry', polygons: [{ vertices: [[0, 0], [4, 0], [0, 3]] }], points: [{ x: 0, y: 0, label: 'A(0,0)' }, { x: 4, y: 0, label: 'B(4,0)' }, { x: 0, y: 3, label: 'C(0,3)' }] });
  const draw = (drawingRequest: string, text = source) => renderToStaticMarkup(<Markdown text={text} drawingRequest={drawingRequest} />);
  it('computes the three angles from the plotted triangle if explicitly requested', () => {
    const html = draw('Plot a right-angled triangle and display the interior angles.');
    for (const angle of ['90°', '36.87°', '53.13°']) expect(html).toContain(angle);
    expect(html.match(/class="geometry-label geometry-angle"/g)).toHaveLength(3);
  });
  it('does not reveal angles when not requested, forbidden, or part of a quiz', () => {
    for (const request of ['Draw a triangle', 'Draw a triangle without interior angles', 'For a quiz, display the interior angles with missing answers']) expect(draw(request)).not.toContain('geometry-angle');
  });
  it('does not add angles for quadrilaterals or duplicate a point angle label', () => {
    expect(draw('Show interior angles', block({ type: 'geometry', polygons: [{ vertices: [[0,0],[1,0],[1,1],[0,1]] }] }))).not.toContain('geometry-angle');
    const text = block({ type:'geometry', polygons:[{ vertices:[[0,0],[4,0],[0,3]] }], points:[{ x:0,y:0,label:'A (90°)' }] });
    expect(draw('Show interior angles', text).match(/class="geometry-label geometry-angle"/g)).toHaveLength(2);
  });
  it('corrects swapped angle labels at the plotted vertices', () => {
    const coordinates = [[0, 0], [4, 0], [0, 3]];
    const text = block({
      type: 'geometry',
      polygons: [{ vertices: coordinates }],
      segments: [
        { from: [0, 0], to: [4, 0], label: '4' },
        { from: [0, 0], to: [0, 3], label: '3' },
        { from: [4, 0], to: [0, 3], label: '5' },
      ],
      points: coordinates.map(([x, y], i) => ({ x, y, label: ['A (53.1°)', 'B (36.9°)', 'C (90°)'][i] })),
    });
    const html = draw('Plot a right-angled triangle with vertices at A(0,0), B(4,0), and C(0,3). Label the lengths of all three sides and display the interior angles.', text);
    for (const label of ['A (90°)', 'B (36.87°)', 'C (53.13°)', '3', '4', '5']) expect(html).toContain(`>${label}</text>`);
    for (const label of ['A (53.1°)', 'C (90°)', 'geometry-angle']) expect(html).not.toContain(label);
    expect(html).toContain('<title>A (90°) (0, 0)</title>');
  });
});

describe('multiline geometry labels', () => {
  const reported = {
    type: 'geometry',
    polygons: [{ vertices: [[0, 0], [4, 0], [0, 3]], fill: '#e6f2ff', stroke: '#0066cc' }],
    segments: [{ from: [0, 0], to: [4, 0], rightAngle: true, label: '4' }, { from: [4, 0], to: [0, 3], label: '5' }, { from: [0, 3], to: [0, 0], label: '3' }],
    points: [{ x: 0, y: 0, label: 'A (0,0)\n90°' }, { x: 4, y: 0, label: 'B (4,0)\n36.87°' }, { x: 0, y: 3, label: 'C (0,3)\n53.13°' }],
  };
  it('renders the exact reported triangle and preserves its point and angle labels', () => {
    const data = parseDrawing(JSON.stringify(reported));
    expect(data?.type).toBe('geometry');
    if (data?.type !== 'geometry') throw new Error('geometry missing');
    expect(data.points?.map(p => p.label)).toEqual(['A (0,0) 90°', 'B (4,0) 36.87°', 'C (0,3) 53.13°']);
    const html = renderToStaticMarkup(<Markdown text={block(reported)} drawingRequest="Plot a right-angled triangle and display the interior angles." />);
    expect(html).not.toContain('Could not draw');
    for (const text of ['A (0,0) 90°', 'B (4,0) 36.87°', 'C (0,3) 53.13°', '>3</text>', '>4</text>', '>5</text>', 'geometry-right-angle']) expect(html).toContain(text);
    expect(html).not.toContain('geometry-angle');
  });
  it('normalizes CRLF across geometry labels, and continues rejecting unsafe text', () => {
    const input = { type:'geometry', polygons:[{vertices:[[0,0],[1,0],[0,1]],label:'poly\r\nline'}], segments:[{from:[0,0],to:[1,0],label:'side\nline'}], circles:[{center:[0,0],radius:1,label:'circle\nline'}], points:[{x:0,y:0,label:'point\nline'}],caption:'caption\nline' };
    const d = parseDrawing(JSON.stringify(input));
    expect(d?.type).toBe('geometry');
    if (d?.type !== 'geometry') throw new Error('geometry missing');
    expect([d.polygons?.[0].label, d.segments?.[0].label, d.circles?.[0].label, d.points?.[0].label, d.caption]).toEqual(['poly line', 'side line', 'circle line', 'point line', 'caption line']);
    for (const bad of ['evil\u0000text', '<script>\nno</script>', '\n'.repeat(81), '\t', null]) expect(parseDrawing(JSON.stringify({type:'geometry',points:[{x:0,y:0,label:bad}]}))).toBeUndefined();
  });
  it('omits blank labels on all geometry primitives and the caption', () => {
    const input = { type: 'geometry', polygons: [{ vertices: [[0, 0], [1, 0], [0, 1]], label: ' ' }], segments: [{ from: [0, 0], to: [1, 0], label: '' }], circles: [{ center: [0, 0], radius: 1, label: '\n\r' }], points: [{ x: 0, y: 0, label: '  ' }], caption: ' ' };
    expect(parseDrawing(JSON.stringify(input))).toEqual({ type: 'geometry', polygons: [{ vertices: [[0, 0], [1, 0], [0, 1]] }], segments: [{ from: [0, 0], to: [1, 0] }], circles: [{ center: [0, 0], radius: 1 }], points: [{ x: 0, y: 0 }] });
  });
});

describe('graph-style node/edge geometry variant', () => {
  // The exact shape a model produced for "can you make a simple diagram" after a right-triangle
  // lesson: nodes with ids, edges referencing them, and an unknown extra field.
  const reported = {
    type: 'geometry',
    direction: 'right',
    caption: 'A right triangle with legs a and b, and hypotenuse c.',
    nodes: [{ id: 'A', x: 0, y: 0, label: 'A' }, { id: 'B', x: 4, y: 0, label: 'B' }, { id: 'C', x: 0, y: 3, label: 'C' }],
    edges: [{ from: 'A', to: 'B', label: 'b = 4' }, { from: 'A', to: 'C', label: 'a = 3' }, { from: 'B', to: 'C', label: 'c = ?' }],
  };

  it('converts the fully specified node/edge shape into segments and points', () => {
    const data = parseDrawing(JSON.stringify(reported));
    expect(data?.type).toBe('geometry');
    if (data?.type !== 'geometry') throw new Error('geometry missing');
    expect(data.segments).toEqual([
      { from: [0, 0], to: [4, 0], label: 'b = 4' },
      { from: [0, 0], to: [0, 3], label: 'a = 3' },
      { from: [4, 0], to: [0, 3], label: 'c = ?' },
    ]);
    expect(data.points).toEqual([{ x: 0, y: 0, label: 'A' }, { x: 4, y: 0, label: 'B' }, { x: 0, y: 3, label: 'C' }]);
  });

  it('renders the converted triangle with its labels and a conversion notice', () => {
    const html = renderToStaticMarkup(<Markdown text={block(reported)} drawingRequest="can you make a simple diagram" />);
    expect(html).toContain('<svg');
    expect(html).not.toContain('Could not draw');
    expect(html).toContain('>b = 4</text>');
    expect(html).toContain('>A</text>');
    expect(html).toContain('Node-and-edge diagram data was converted to points and segments');
  });

  it('falls back to the node id when a node has no label, and accepts direct coordinates on edges', () => {
    const data = parseDrawing(JSON.stringify({
      type: 'geometry',
      nodes: [{ id: 'A', x: 0, y: 0 }, { id: 'B', x: 2, y: 0 }],
      edges: [{ from: 'A', to: [2, 2], dashed: true }],
    }));
    expect(data).toEqual({ type: 'geometry', segments: [{ from: [0, 0], to: [2, 2], dashed: true }], points: [{ x: 0, y: 0, label: 'A' }, { x: 2, y: 0, label: 'B' }] });
  });

  it('keeps the strict error for anything not fully specified', () => {
    const invalid = [
      { type: 'geometry', nodes: [{ id: 'A', x: 0, y: 0 }], edges: [{ from: 'A', to: 'Z' }] },
      { type: 'geometry', nodes: [{ id: 'A', x: 0, y: 'wide' }] },
      { type: 'geometry', nodes: [{ id: 'A', x: 0, y: 0 }, { id: 'A', x: 1, y: 1 }] },
      { type: 'geometry', nodes: [{ id: 'A', x: 0, y: 0 }], edges: [{ from: 'A', to: 'A' }] },
      { type: 'geometry', nodes: [{ id: 'A', x: 0, y: 0, label: '<script>' }] },
      { type: 'geometry', nodes: 'A', edges: [] },
      { type: 'geometry', edges: [{ from: 'A', to: 'B' }] },
      { type: 'geometry', nodes: Array.from({ length: 101 }, (_, i) => ({ id: `n${i}`, x: i, y: i })) },
    ];
    for (const value of invalid) expect(parseDrawing(JSON.stringify(value))).toBeUndefined();
    // Existing primitives are unaffected: unknown extra fields are ignored there as before.
    expect(parseDrawing(JSON.stringify({ type: 'geometry', points: [{ x: 0, y: 0 }], nodes: [{ id: 'A', x: 9, y: 9 }] }))).toEqual({ type: 'geometry', points: [{ x: 0, y: 0 }] });
  });
});

describe('standalone angle primitive', () => {
  const angle = { type: 'geometry', angles: [{ vertex: [0, 0], from: [4, 0], to: [3, 2] }] };

  it('parses an angle and counts it as a drawable primitive', () => {
    const data = parseDrawing(JSON.stringify(angle));
    expect(data?.type).toBe('geometry');
    if (data?.type !== 'geometry') throw new Error('geometry missing');
    expect(data.angles).toEqual([{ vertex: [0, 0], from: [4, 0], to: [3, 2] }]);
    expect(parseDrawing(JSON.stringify({ type: 'geometry', angles: [{ vertex: [0, 0], from: [4, 0], to: [3, 2], label: 'θ' }] }))?.type).toBe('geometry');
  });

  it('draws the rays, the arc, and the angle itself as the label', () => {
    const html = renderToStaticMarkup(<Markdown text={block(angle)} drawingRequest="draw an acute angle" />);
    expect(html).toContain('geometry-angle-arc');
    expect(html).toContain('33.69°');
    // Rays that really make 40 degrees, labelled 40°: no mismatch warning.
    const labelled = renderToStaticMarkup(<Markdown text={block({ type: 'geometry', angles: [{ vertex: [0, 0], from: [4, 0], to: [4 * Math.cos(Math.PI / 4.5), 4 * Math.sin(Math.PI / 4.5)], label: '40°' }] })} />);
    expect(labelled).toContain('>40°</text>');
    expect(labelled).not.toContain('circle-answer-warning');
  });

  it('fits the window around the rays without a viewport', () => {
    const html = renderToStaticMarkup(<Markdown text={block({ type: 'geometry', angles: [{ vertex: [10, 10], from: [14, 10], to: [13, 12] }] })} />);
    expect(html).toContain('<svg');
    expect(html).not.toContain('NaN');
  });

  it('infers the geometry type for a typeless angle-only block', () => {
    const html = renderToStaticMarkup(<Markdown text={'```agila-diagram\n' + JSON.stringify({ angles: [{ vertex: [0, 0], from: [4, 0], to: [3, 2] }] }) + '\n```'} />);
    expect(html).toContain('<svg');
    expect(html).toContain('Diagram type was inferred from its geometry fields.');
    expect(html).toContain('33.69°');
  });

  it('keeps the strict error for degenerate or unsafe angles', () => {
    const invalid = [
      { type: 'geometry', angles: [{ vertex: [0, 0], from: [4, 0], to: [8, 0] }] },
      { type: 'geometry', angles: [{ vertex: [0, 0], from: [4, 0], to: [0, 0] }] },
      { type: 'geometry', angles: [{ vertex: [0, 0], from: [2, 0], to: [2, 0] }] },
      { type: 'geometry', angles: [{ vertex: [0, 0], from: [4, 0], to: [3, 2], label: '<script>' }] },
      { type: 'geometry', angles: [{ vertex: [0, 0], from: [4, 0], to: [3, 2], url: 'https://example.com' }] },
      { type: 'geometry', angles: [{ vertex: [0, 'wide'], from: [4, 0], to: [3, 2] }] },
      { type: 'geometry', angles: 'x' },
      { type: 'geometry', angles: Array.from({ length: 81 }, () => ({ vertex: [0, 0], from: [4, 0], to: [3, 2] })) },
    ];
    for (const value of invalid) expect(parseDrawing(JSON.stringify(value))).toBeUndefined();
    // Existing primitives are unaffected, and angles combine with them.
    expect(parseDrawing(JSON.stringify({ type: 'geometry', segments: [{ from: [0, 0], to: [4, 0] }], angles: [{ vertex: [0, 0], from: [4, 0], to: [3, 2] }] }))?.type).toBe('geometry');
  });
});
