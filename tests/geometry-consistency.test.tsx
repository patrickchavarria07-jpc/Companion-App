import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { parseDrawing, type Drawing } from '../shared/drawing';
import { geometryConsistency, triangleConsistency } from '../src/components/geometry-consistency';
import { triangleMesh } from '../src/diagram-geometry';
import { Markdown } from '../src/Markdown';

const block = (value: unknown, request = '') => ({ markdown: '```agila-diagram\n' + JSON.stringify(value) + '\n```', request });
const render = (value: unknown, request = '', diagramsEnabled = true) =>
  renderToStaticMarkup(<Markdown text={block(value).markdown} drawingRequest={request} diagramsEnabled={diagramsEnabled} />);
const valid = (value: unknown) => parseDrawing(JSON.stringify(value)) as Drawing;
const asGeometry = (value: unknown) => valid(value) as Extract<Drawing, { type: 'geometry' }>;
const asTriangle = (value: unknown) => valid(value) as Extract<Drawing, { type: 'triangle' }>;

describe('geometry request checks', () => {
  it('accepts a figure whose drawn points match the stated coordinates', () => {
    const request = 'Triangle ABC with A(0, 0), B = (4, 0), and C(0, 3). Draw it.';
    const figure = asGeometry({ type: 'geometry', points: [{ x: 0, y: 0, label: 'A' }, { x: 4, y: 0, label: 'B' }, { x: 0, y: 3, label: 'C' }] });
    expect(geometryConsistency(figure, request)).toBeUndefined();
  });

  it('warns when a labelled point is drawn somewhere other than where the question places it', () => {
    const request = 'Triangle ABC with A(0, 0), B = (4, 0), and C(0, 3). Draw it.';
    const figure = asGeometry({ type: 'geometry', points: [{ x: 0, y: 0, label: 'A' }, { x: 4, y: 0, label: 'B' }, { x: 2, y: 3, label: 'C' }] });
    const warning = geometryConsistency(figure, request)!;
    expect(warning).toMatch(/places C at \(0, 3\)/);
    expect(warning).toMatch(/draws C at \(2, 3\)/);
  });

  it('warns when a stated point is missing from the plotted figure', () => {
    const request = 'Plot the points (0, 0), (4, 0), and (4, 3) and connect them.';
    const figure = asGeometry({ type: 'geometry', points: [{ x: 0, y: 0, label: 'A' }, { x: 4, y: 0, label: 'B' }] });
    expect(geometryConsistency(figure, request)).toMatch(/\(4, 3\)/);
    // A single matching pair is not enough to accuse the figure when the other point is absent…
    const pair = asGeometry({ type: 'geometry', points: [{ x: 0, y: 0, label: 'A' }] });
    expect(geometryConsistency(pair, 'Point (0, 0) and point (9, 9).')).toBeUndefined();
    // …but three stated points with none drawn is still a mismatch.
    const elsewhere = asGeometry({ type: 'geometry', points: [{ x: 1, y: 1, label: 'A' }, { x: 2, y: 2, label: 'B' }] });
    expect(geometryConsistency(elsewhere, 'Plot the points (0, 0), (4, 0), and (4, 3).')).toMatch(/Check the diagram/);
  });

  it('does not read prose numbers such as side lengths as coordinates', () => {
    const request = 'Find the area of a triangle with base 4 and height 3.';
    const figure = asGeometry({ type: 'geometry', points: [{ x: 0, y: 0, label: 'A' }, { x: 4, y: 0, label: 'B' }] });
    expect(geometryConsistency(figure, request)).toBeUndefined();
  });

  it('ignores ambiguous duplicate labels instead of claiming a mismatch', () => {
    const request = 'Draw with A(0, 0) and B(4, 0).';
    const figure = asGeometry({ type: 'geometry', points: [{ x: 1, y: 1, label: 'A' }, { x: 2, y: 2, label: 'A' }, { x: 4, y: 0, label: 'B' }] });
    expect(geometryConsistency(figure, request)).toBeUndefined();
  });

  it('accepts points drawn as polygons, segments, and circle centers', () => {
    const request = 'Draw the triangle through (0, 0), (4, 0), (4, 3).';
    const figure = asGeometry({ type: 'geometry', polygons: [{ vertices: [[0, 0], [4, 0], [4, 3]] }] });
    expect(geometryConsistency(figure, request)).toBeUndefined();
    const circle = asGeometry({ type: 'geometry', circles: [{ center: [2, -1], radius: 1 }] });
    expect(geometryConsistency(circle, 'A circle centered at (2, -1).')).toBeUndefined();
    expect(geometryConsistency(circle, 'A circle centered at (5, -1).')).toMatch(/Check the diagram/);
  });
});

describe('triangle request checks', () => {
  it('accepts a 3-4-5 right triangle', () => {
    const figure = asTriangle({ type: 'triangle', sides: { a: 3, b: 4, c: 5 }, right: true });
    expect(triangleConsistency(figure, 'Draw a right triangle with legs 3 and 4.')).toBeUndefined();
    expect(triangleConsistency(figure, 'Draw the hypotenuse of a right triangle.')).toBeUndefined();
  });

  it('warns when a requested right triangle is not right', () => {
    const figure = asTriangle({ type: 'triangle', sides: { a: 3, b: 4, c: 6 }, right: true });
    const warning = triangleConsistency(figure, 'Draw a right-angled triangle with legs 3 and 4.')!;
    expect(warning).toMatch(/do not make a right triangle/);
  });

  it('warns when the drawn sides disagree with the stated legs', () => {
    const figure = asTriangle({ type: 'triangle', sides: { a: 5, b: 6, c: 7 } });
    const warning = triangleConsistency(figure, 'Draw a triangle with legs 3 and 4.')!;
    expect(warning).toMatch(/legs 3 and 4/);
    expect(warning).toMatch(/5, 6, 7/);
  });

  it('says nothing while the mesh is still a proportional sketch', () => {
    // One known side with no angles cannot be checked numerically yet.
    const figure = asTriangle({ type: 'triangle', sides: { a: 3, b: '?', c: '?' } });
    const mesh = triangleMesh(figure)!;
    expect(mesh.accurate).toBe(false);
    expect(triangleConsistency(figure, 'Draw a triangle with legs 3 and 4.')).toBeUndefined();
  });

  it('only applies when the question actually claims a right triangle', () => {
    const figure = asTriangle({ type: 'triangle', sides: { a: 3, b: 4, c: 6 } });
    expect(triangleConsistency(figure, 'Draw this triangle.')).toBeUndefined();
  });
});

describe('rendered warnings and the off switch', () => {
  it('shows the mismatch on the rendered figure', () => {
    const request = 'Triangle ABC with A(0, 0), B = (4, 0), and C(0, 3). Draw it.';
    const html = render({ type: 'geometry', points: [{ x: 0, y: 0, label: 'A' }, { x: 4, y: 0, label: 'B' }, { x: 2, y: 3, label: 'C' }] }, request);
    expect(html).toContain('role="status"');
    expect(html).toContain('places C at (0, 3)');
    expect(html).toContain('<svg');
  });

  it('still shows the existing triangle conflict alongside the request check', () => {
    const html = render({ type: 'triangle', sides: { a: 3, b: 4, c: 6 }, right: true }, 'Draw a right triangle with legs 3 and 4.');
    expect(html).toContain('right angle');
    expect(html).toContain('do not make a right triangle');
  });

  it('does not warn when the figure matches the request', () => {
    const request = 'Triangle ABC with A(0, 0), B = (4, 0), and C(0, 3). Draw it.';
    const html = render({ type: 'geometry', points: [{ x: 0, y: 0, label: 'A' }, { x: 4, y: 0, label: 'B' }, { x: 0, y: 3, label: 'C' }] }, request);
    expect(html).not.toContain('Check the diagram');
  });

  it('renders diagram blocks as code when diagrams are off', () => {
    const request = 'Triangle ABC with A(0, 0), B = (4, 0), and C(0, 3). Draw it.';
    const value = { type: 'geometry', points: [{ x: 2, y: 3, label: 'C' }] };
    const html = render(value, request, false);
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('role="status"');
    expect(html).toContain('agila-diagram');
    expect(html).not.toContain('Check the diagram');
  });

  it('renders diagrams when the off switch is not supplied', () => {
    const html = renderToStaticMarkup(<Markdown text={block({ type: 'triangle', sides: { a: 3, b: 4, c: 5 } }).markdown} />);
    expect(html).toContain('<svg');
  });

  it('keeps mesh-derived labels honest for the helper', () => {
    const mesh = triangleMesh(asTriangle({ type: 'triangle', sides: { a: 3, b: 4, c: 5 }, right: true }))!;
    expect(mesh.right).toBe(true);
    expect(mesh.accurate).toBe(true);
  });
});

describe('angle request checks', () => {
  const rays = (degrees: number, label?: string) => ({
    type: 'geometry',
    angles: [{ vertex: [0, 0], from: [4, 0], to: [4 * Math.cos(degrees * Math.PI / 180), 4 * Math.sin(degrees * Math.PI / 180)], ...(label ? { label } : {}) }],
  });

  it('accepts rays that make the requested angle', () => {
    expect(geometryConsistency(asGeometry(rays(40)), 'draw a 40 degree angle')).toBeUndefined();
    expect(geometryConsistency(asGeometry(rays(90)), 'show a right angle')).toBeUndefined();
  });

  it('warns when the drawn rays make a different angle than requested', () => {
    const warning = geometryConsistency(asGeometry(rays(33.69)), 'draw a 40 degree angle')!;
    expect(warning).toMatch(/asks for a 40° angle/);
    expect(warning).toMatch(/33\.69°/);
  });

  it('warns when an angle primitive is mislabeled', () => {
    const warning = geometryConsistency(asGeometry(rays(40, '90°')), 'draw an angle')!;
    expect(warning).toMatch(/labels the angle 90°/);
    expect(warning).toMatch(/40°/);
  });

  it('tolerates rounding and unrelated degree mentions', () => {
    expect(geometryConsistency(asGeometry(rays(40.4)), 'draw a 40 degree angle')).toBeUndefined();
    // A second degree mention ("90° is a right angle") is not a single stated measure.
    expect(geometryConsistency(asGeometry(rays(33.69)), 'Draw a 40° angle. Note that 90° is a right angle.')).toBeUndefined();
  });

  it('says nothing without angle primitives', () => {
    const figure = asGeometry({ type: 'geometry', segments: [{ from: [0, 0], to: [4, 0] }] });
    expect(geometryConsistency(figure, 'draw a 40 degree angle')).toBeUndefined();
  });

  it('counts angle rays when checking stated coordinates', () => {
    const figure = asGeometry({ type: 'geometry', angles: [{ vertex: [1, 1], from: [5, 1], to: [4, 3] }] });
    expect(geometryConsistency(figure, 'Draw an acute angle with A(0, 0) as its vertex.')).toMatch(/Check the diagram/);
    const honest = asGeometry({ type: 'geometry', angles: [{ vertex: [0, 0], from: [5, 0], to: [4, 3] }] });
    expect(geometryConsistency(honest, 'Draw an acute angle with A(0, 0) as its vertex.')).toBeUndefined();
  });
});
