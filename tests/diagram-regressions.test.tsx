import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { compileExpression } from '../shared/expression';
import { parseDrawing, type Drawing } from '../shared/drawing';
import { triangleMesh } from '../src/diagram-geometry';
import { Markdown } from '../src/Markdown';

const block = (value: unknown) => '```agila-diagram\n' + JSON.stringify(value) + '\n```';
const render = (value: unknown) => renderToStaticMarkup(<Markdown text={block(value)} />);
const asTriangle = (value: unknown) => parseDrawing(JSON.stringify(value)) as Extract<Drawing, { type: 'triangle' }>;
const asPlot = (value: unknown) => parseDrawing(JSON.stringify(value)) as Extract<Drawing, { type: 'plot' }>;

describe('a requested right angle is only drawn where the geometry puts it', () => {
  it('honours right:true on a label-only figure with a right-triangle sketch, not an equilateral one', () => {
    const mesh = triangleMesh(asTriangle({ type: 'triangle', a: '3 cm', b: '4 cm', c: '?', right: true }))!;
    expect(mesh.accurate).toBe(false);
    expect(mesh.right).toBe(true);
    expect(mesh.rightAt).toBe('C');
    const html = render({ type: 'triangle', a: '3 cm', b: '4 cm', c: '?', right: true });
    expect(html).toContain('class="triangle-angle"');
    // A sketch has no measured angles to print.
    expect(html).not.toContain('triangle-angles');
    expect(html).toContain('Schematic');
  });

  it('rejects a hypotenuse that is not longer than a leg instead of inventing a side', () => {
    for (const sides of [{ a: 3, b: '?', c: 3 }, { a: '?', b: 3, c: 3 }, { a: 3, b: '?', c: 2 }]) {
      const html = render({ type: 'triangle', sides, right: true });
      expect(html).toContain('can’t be drawn');
      expect(html).toContain('hypotenuse');
      expect(html).toContain('No valid triangle from these measurements');
      expect(html).not.toMatch(/NaN|Infinity/);
    }
  });

  it('does not mark a corner that is not 90 degrees', () => {
    const mesh = triangleMesh(asTriangle({ type: 'triangle', sides: { a: 3, b: 4, c: 6 }, right: true }))!;
    expect(mesh.right).toBe(false);
    expect(mesh.rightAt).toBeUndefined();
    expect(mesh.conflict).toMatch(/right angle/);
    const html = render({ type: 'triangle', sides: { a: 3, b: 4, c: 6 }, right: true });
    expect(html).not.toContain('class="triangle-angle"');
    expect(html).not.toContain('One angle is a right angle');
    expect(html).toMatch(/right angle was requested/);
  });

  it('names the contradiction when the right angle is claimed through angles.C', () => {
    const html = render({ type: 'triangle', sides: { a: 3, b: '?', c: 3 }, angles: { C: 90 } });
    expect(html).toContain('can’t be drawn');
    expect(html).toContain('hypotenuse');
  });

  it('puts the marker on the real right angle when the sides place it elsewhere', () => {
    const mesh = triangleMesh(asTriangle({ type: 'triangle', sides: { a: 5, b: 3, c: 4 }, right: true }))!;
    expect(mesh.angles.A).toBeCloseTo(90, 9);
    expect(mesh.rightAt).toBe('A');
    expect(render({ type: 'triangle', sides: { a: 5, b: 3, c: 4 }, right: true })).toContain('class="triangle-angle"');
  });
});

describe('horizontal flowchart arrows land on the node they point at', () => {
  const nodes = [
    { id: 'a', label: 'Start' }, { id: 'b', label: 'Middle' }, { id: 'c', label: 'End' },
  ];
  const boxes = (html: string) =>
    [...html.matchAll(/<rect class="flow-node" x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)"/g)]
      .map(m => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }));
  const arrows = (html: string) =>
    [...html.matchAll(/<path class="diagram-arrow" d="M ([\d.-]+) ([\d.-]+) L ([\d.-]+) ([\d.-]+) L ([\d.-]+) ([\d.-]+)"/g)]
      .map(m => ({ wings: [{ x: +m[1], y: +m[2] }, { x: +m[5], y: +m[6] }], tip: { x: +m[3], y: +m[4] } }));
  it('routes edges to their target boxes with arrowheads pointing into them', () => {
    const html = render({ type: 'flowchart', direction: 'right', nodes, edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] });
    const box = boxes(html), heads = arrows(html);
    expect(box).toHaveLength(3);
    expect(heads).toHaveLength(2);
    heads.forEach((head, i) => {
      const target = box[i + 1];
      expect(head.tip.x).toBeCloseTo(target.x);
      expect(head.tip.y).toBeGreaterThanOrEqual(target.y);
      expect(head.tip.y).toBeLessThanOrEqual(target.y + target.h);
      expect(head.wings.every(wing => wing.x < head.tip.x)).toBe(true);
    });
  });
});

describe('point-only plots are drawn inside their frame', () => {
  const frame = { top: 26, bottom: 268 };
  const polylinePoints = (html: string) =>
    [...html.matchAll(/<polyline class="plot-line[^"]*" points="([^"]+)"/g)]
      .flatMap(m => m[1].split(' ').map(pair => pair.split(',').map(Number)));

  it('fits the window to legacy samples instead of defaulting to [-5, 5]', () => {
    const parsed = asPlot({ type: 'plot', points: [[1, 2], [3, 4], [7, 9]] });
    expect(parsed.xRange).toEqual([1, 7]);
    const html = render({ type: 'plot', points: [[1, 2], [3, 4], [7, 9]] });
    const points = polylinePoints(html);
    expect(points).toHaveLength(3);
    for (const [, py] of points) {
      expect(py).toBeGreaterThanOrEqual(frame.top);
      expect(py).toBeLessThanOrEqual(frame.bottom);
    }
    const dots = [...html.matchAll(/<circle class="diagram-dot" cx="([\d.-]+)" cy="([\d.-]+)"/g)]
      .map(m => ({ x: +m[1], y: +m[2] }));
    expect(dots).toHaveLength(3);
    for (const dot of dots) {
      expect(dot.y).toBeGreaterThanOrEqual(0);
      expect(dot.y).toBeLessThanOrEqual(360);
    }
    expect(html).toContain('Sampled points');
  });

  it('derives both windows from a points curve, so the figure is not blank', () => {
    const parsed = asPlot({ type: 'plot', curves: [{ points: [[0, 100], [1, 200]] }] });
    expect(parsed.xRange).toEqual([0, 1]);
    const html = render({ type: 'plot', curves: [{ points: [[0, 100], [1, 200]] }] });
    const points = polylinePoints(html);
    expect(points).toHaveLength(2);
    for (const [, py] of points) {
      expect(py).toBeGreaterThanOrEqual(frame.top);
      expect(py).toBeLessThanOrEqual(frame.bottom);
    }
  });

  it('draws legacy samples alongside expression curves', () => {
    const html = render({ type: 'plot', xRange: [-2, 6], curves: [{ expression: 'x' }], points: [[0, 0], [1, 1]] });
    expect([...html.matchAll(/<polyline class="plot-line/g)]).toHaveLength(2);
  });
});

describe('a rectangle with an impossible derived side falls back to the schematic', () => {
  it('never emits a negative width or height', () => {
    for (const value of [{ width: 8, perimeter: 10 }, { height: 8, perimeter: 10 }]) {
      const html = render({ type: 'rectangle', ...value });
      const rects = [...html.matchAll(/<rect[^>]*>/g)];
      expect(rects.length).toBeGreaterThan(0);
      for (const match of rects) {
        expect(Number(/width="([\d.-]+)"/.exec(match[0])![1])).toBeGreaterThan(0);
        expect(Number(/height="([\d.-]+)"/.exec(match[0])![1])).toBeGreaterThan(0);
      }
      expect(html).toContain('impossible side');
    }
  });
});

describe('plot chrome stays inside the viewBox', () => {
  it('does not draw the origin label off-canvas when x = 0 is outside the window', () => {
    const html = render({ type: 'plot', xRange: [1, 7], yRange: [-5, 5], curves: [{ expression: 'x' }] });
    const ticks = [...html.matchAll(/<text class="plot-tick" x="([\d.-]+)"/g)].map(m => +m[1]);
    expect(ticks.length).toBeGreaterThan(0);
    for (const x of ticks) expect(x).toBeGreaterThanOrEqual(0);
  });

  it('keeps a tall skinny triangle and its labels inside the frame', () => {
    for (const sides of [
      { a: 10, b: 0.1, c: Math.sqrt(100 + 0.01) },
      { a: 97.5, b: 22.22, c: 100 },
    ]) {
      const html = render({ type: 'triangle', sides });
      const points = /<polygon[^>]*points="([^"]+)"/.exec(html)![1].split(' ').map(p => p.split(',').map(Number));
      const viewHeight = Number(/viewBox="0 0 480 (\d+)"/.exec(html)![1]);
      const labelYs = [...html.matchAll(/<text[^>]*y="([\d.-]+)"/g)].map(m => +m[1]);
      for (const [, py] of points) {
        expect(py).toBeGreaterThanOrEqual(0);
        expect(py).toBeLessThanOrEqual(viewHeight);
      }
      for (const y of labelYs) {
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(viewHeight);
      }
    }
  });
});

describe('expression and parser edge cases', () => {
  it('rejects an incomplete exponent instead of reading it as 1 × e', () => {
    expect(compileExpression('1e')).toBeUndefined();
    expect(compileExpression('2.5E+')).toBeUndefined();
    expect(compileExpression('1e5')!.evaluate(0)).toBe(100000);
  });

  it('applies the dangerous-field blocklist to points curves too', () => {
    expect(parseDrawing(JSON.stringify({ type: 'plot', curves: [{ points: [[0, 0], [1, 1]], onload: 'alert(1)' }] }))).toBeUndefined();
    expect(parseDrawing(JSON.stringify({ type: 'plot', curves: [{ points: [[0, 0], [1, 1]], color: 'red' }] }))).toBeDefined();
  });
});

describe('plot axis aspect ratios', () => {
  it('shows a coordinate circle and its tangent without stretching the circle', () => {
    const html = render({
      type: 'plot', xRange: [-3, 7], yRange: [-6, 6],
      curves: [
        { expression: '-1+sqrt(16-(x-2)^2)', label: 'upper semicircle' },
        { expression: '-1-sqrt(16-(x-2)^2)', label: 'lower semicircle' },
        { expression: '3', label: 'tangent' },
      ],
    });
    const frame = /<rect class="plot-frame" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(html)!;
    const [, left, top, width, height] = frame.map(Number);
    expect(width / 10).toBeCloseTo(height / 12, 10);
    expect(html).toContain('equal axis scale');
    const x = (value: number) => left + (value + 3) * width / 10;
    const y = (value: number) => top + (6 - value) * height / 12;
    const lines = [...html.matchAll(/<polyline class="plot-line[^"]*" points="([^"]+)"/g)]
      .map(match => match[1].split(' ').map(point => point.split(',').map(Number)));
    expect(lines.length).toBeGreaterThanOrEqual(3);
    // At x=2 the upper semicircle and horizontal line meet at (2,3).
    const upper = lines[0].reduce((best, point) => Math.abs(point[0] - x(2)) < Math.abs(best[0] - x(2)) ? point : best);
    expect(upper[0]).toBeCloseTo(x(2), 0);
    expect(upper[1]).toBeCloseTo(y(3), 1);
    expect(lines[2].every(point => Math.abs(point[1] - y(3)) < 1e-8)).toBe(true);
    expect(x(6) - x(2)).toBeCloseTo(y(-1) - y(3), 10);
  });

  it('discloses independent scaling when equal units would collapse a very different range', () => {
    const html = render({ type: 'plot', xRange: [0, 1], yRange: [0, 100], points: [[0, 0], [1, 100]] });
    expect(html).toContain('axes scaled independently');
    expect(html).toContain('width="400" height="242"');
  });
});
