import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { compileExpression, plottable, sampleCurve, autoYRange } from '../shared/expression';
import { parseDrawing, type Drawing } from '../shared/drawing';
import { triangleMesh, ticks, trim, sideText } from '../src/diagram-geometry';
import { Markdown } from '../src/Markdown';

const block = (value: unknown) => '```agila-diagram\n' + JSON.stringify(value) + '\n```';
const render = (value: unknown) => renderToStaticMarkup(<Markdown text={block(value)} />);
const valid = (value: unknown) => parseDrawing(JSON.stringify(value)) as Drawing;
/** Narrows a parsed drawing to the triangle form, for the geometry helpers. */
const asTriangle = (value: unknown) =>
  valid(value) as Extract<Drawing, { type: 'triangle' }>;

describe('graphing is computed, not sampled by the model', () => {
  it('evaluates the expression it is given', () => {
    const square = compileExpression('x^2')!;
    expect(square.evaluate(3)).toBe(9);
    expect(square.evaluate(-4)).toBe(16);
    // Standard precedence and right-associative powers.
    expect(compileExpression('2^3^2')!.evaluate(0)).toBe(512);
    expect(compileExpression('-x^2')!.evaluate(3)).toBe(-9);
    expect(compileExpression('2x + 1')!.evaluate(4)).toBe(9);
    expect(compileExpression('3sin(x)')!.evaluate(Math.PI / 2)).toBeCloseTo(3, 12);
  });

  it('draws a smooth curve for a function, at a resolution a sampled list could not reach', () => {
    const html = render({ type: 'plot', curves: [{ expression: 'sin(x)' }], xRange: [-7, 7] });
    const points = /points="([^"]+)"/.exec(html)![1].split(' ').filter(Boolean);
    // Hundreds of samples, not a handful: the curve is the real shape of sin.
    expect(points.length).toBeGreaterThan(150);
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it('breaks a curve at its asymptotes instead of drawing a false vertical line', () => {
    const tan = compileExpression('tan(x)')!;
    const yRange = autoYRange([tan], -10, 10)!;
    const segments = sampleCurve(tan, -10, 10, yRange);
    /*
     * tan has a branch between each pair of asymptotes across [-10, 10]. The window is fitted to the
     * curve, so the arcs nearest the edges run off the top and bottom of it and are dropped whole
     * rather than drawn as steep lines; the branches that stay on screen are what must survive.
     */
    expect(segments.length).toBeGreaterThanOrEqual(5);
    expect(segments.every(segment => segment.length > 10)).toBe(true);

    const reciprocal = compileExpression('1/x')!;
    expect(sampleCurve(reciprocal, -5, 5, autoYRange([reciprocal], -5, 5)!).length).toBe(2);
  });

  it('fits the y-range to the curve so an asymptote does not flatten it', () => {
    const tan = compileExpression('tan(x)')!;
    const [low, high] = autoYRange([tan], -10, 10)!;
    expect(high - low).toBeLessThan(400); // raw extremes reach the thousands
    expect(low).toBeLessThan(0);
    expect(high).toBeGreaterThan(0);
  });

  it('uses round tick values, so the axis labels are readable and exact', () => {
    expect(ticks(-1, 1)).toEqual([-1, -0.5, 0, 0.5, 1]);
    expect(ticks(0, 10)).toEqual([0, 2, 4, 6, 8, 10]);
    // Asking for about three ticks gives a step of 2 covering the range, endpoints included.
    expect(ticks(-3, 3, 3)).toEqual([-2, 0, 2]);
    expect(ticks(-3, 3)).toEqual([-3, -2, -1, 0, 1, 2, 3]);
    // No floating-point noise in the labels.
    expect(trim(0.30000000000000004)).toBe('0.3');
  });

  it('rejects anything that is not a bounded arithmetic expression', () => {
    for (const source of ['x+', 'sin(', 'window', 'alert(1)', 'constructor', 'x.y', 'import("fs")', 'a'.repeat(250), '[1,2]']) {
      expect(compileExpression(source), source).toBeUndefined();
    }
    expect(compileExpression('-'.repeat(200) + 'x')).toBeUndefined();
    expect(compileExpression('('.repeat(60) + 'x' + ')'.repeat(60))).toBeUndefined();
    // Never throws, whatever it is handed.
    expect(() => compileExpression('x^x^x^x^x^x^x^x')).not.toThrow();
  });

  it('keeps a graph whose expression is unusable readable as code, not as a broken figure', () => {
    const drawing = { type: 'plot', curves: [{ expression: 'sin(x) + (' }], xRange: [-5, 5] };
    expect(parseDrawing(JSON.stringify(drawing))).toBeUndefined();
    // And an expression that parses but evaluates to a non-number is simply not plotted as NaN.
    expect(plottable(compileExpression('sqrt(-1)')!.evaluate(0))).toBe(false);
  });
});

describe('geometry is drawn to scale from real measurements', () => {
  it('gives a 3-4-5 triangle a genuine right angle and the right angles', () => {
    const mesh = triangleMesh(asTriangle({ type: 'triangle', sides: { a: 3, b: 4, c: 5 } }))!;
    expect(mesh.accurate).toBe(true);
    expect(mesh.angles.C).toBeCloseTo(90, 9);
    expect(mesh.angles.A).toBeCloseTo(Math.asin(3 / 5) * 180 / Math.PI, 6);
    expect(mesh.angles.B).toBeCloseTo(Math.asin(4 / 5) * 180 / Math.PI, 6);
    expect(mesh.right).toBe(true);

    // The drawn sides carry their real lengths: a is B→C, b is A→C, c is A→B.
    const { A, B, C } = mesh.vertices;
    const length = (p: typeof A, q: typeof A) => Math.hypot(p.x - q.x, p.y - q.y);
    expect(length(B, C)).toBeCloseTo(3, 6);
    expect(length(A, C)).toBeCloseTo(4, 6);
    expect(length(A, B)).toBeCloseTo(5, 6);
  });

  it('does not give a scalene triangle a right angle', () => {
    const mesh = triangleMesh(asTriangle({ type: 'triangle', sides: { a: 4, b: 5, c: 6 } }))!;
    expect(mesh.right).toBe(false);
    expect(mesh.angles.C).toBeCloseTo(Math.acos((16 + 25 - 36) / (2 * 4 * 5)) * 180 / Math.PI, 6);
  });

  it('completes a triangle from two sides and the included angle', () => {
    // Law of cosines: sides 5 and 6 with 60 degrees between them.
    const mesh = triangleMesh(asTriangle({ type: 'triangle', sides: { a: 5, b: 6, c: '?' }, angles: { C: 60 } }))!;
    expect(mesh.accurate).toBe(true);
    // c = sqrt(25 + 36 - 2*5*6*cos60) = sqrt(31), and the known sides are unchanged.
    const { A, B, C } = mesh.vertices;
    const length = (p: typeof A, q: typeof A) => Math.hypot(p.x - q.x, p.y - q.y);
    expect(length(A, B)).toBeCloseTo(Math.sqrt(31), 6);
    expect(length(B, C)).toBeCloseTo(5, 6);
    expect(length(A, C)).toBeCloseTo(6, 6);
  });

  it('refuses an impossible triangle rather than drawing a bent line', () => {
    // 1 + 1 < 3: no such triangle exists.
    const html = render({ type: 'triangle', sides: { a: 1, b: 1, c: 3 } });
    expect(html).toContain('can’t be drawn');
    expect(html).not.toContain('NaN');
  });

  it('draws an 8 by 2 rectangle four times wider than it is tall', () => {
    const html = render({ type: 'rectangle', width: 8, height: 2 });
    const rect = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(html)!;
    expect(Number(rect[3]) / Number(rect[4])).toBeCloseTo(4, 2);
  });

  it('draws a square when only the area is known', () => {
    const html = render({ type: 'rectangle', area: 16 });
    const rect = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(html)!;
    expect(Number(rect[3])).toBeCloseTo(Number(rect[4]), 2);
    expect(html).toContain('Drawn to scale');
  });

  it('derives the measures a circle question leaves out', () => {
    const html = render({ type: 'circle', radius: 5, area: '?' });
    expect(html).toContain('A ≈ 78.54');
    expect(html).toContain('Drawn to scale');
    // From a diameter, the same circle.
    const fromDiameter = render({ type: 'circle', diameter: 10, area: '?' });
    expect(fromDiameter).toContain('r = 5');
    expect(fromDiameter).toContain('A ≈ 78.54');
  });

  it('keeps the old label-only figures working as schematics', () => {
    const html = render({ type: 'triangle', a: 'a', b: 'b', c: '?' });
    expect(html).toContain('<polygon');
    expect(html).toContain('Schematic');
    expect(sideText(5)).toBe('5');
    expect(sideText('?')).toBe('?');
    expect(sideText(undefined)).toBe('?');
  });
});

describe('flowcharts show decisions as decisions', () => {
  it('draws a decision as a diamond and a step as a box', () => {
    const html = render({
      type: 'flowchart',
      nodes: [
        { id: 'q', label: 'Is it raining?', shape: 'decision' },
        { id: 'y', label: 'Take an umbrella' },
      ],
      edges: [{ from: 'q', to: 'y', label: 'yes' }],
    });
    expect(html).toContain('flow-decision');
    expect(html).toContain('<polygon');
    expect(html).toContain('yes');
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it('rejects an unknown shape', () => {
    expect(parseDrawing(JSON.stringify({
      type: 'flowchart', nodes: [{ id: 'a', label: 'A', shape: 'star' }], edges: [],
    }))).toBeUndefined();
  });
});

describe('figures are comparable to each other', () => {
  /** The bounding box of a triangle as drawn, in view-box pixels. */
  const drawn = (sides: { a: number; b: number; c: number }) => {
    const html = render({ type: 'triangle', sides });
    const points = /<polygon[^>]*points="([^"]+)"/.exec(html)![1]
      .split(' ').map(p => p.split(',').map(Number));
    const xs = points.map(p => p[0]);
    const ys = points.map(p => p[1]);
    return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  };

  it('draws a 6-8-10 twice the size of a 3-4-5', () => {
    const small = drawn({ a: 4, b: 3, c: 5 });
    const large = drawn({ a: 8, b: 6, c: 10 });
    // Each figure used to be scaled to fill its own box, so these were pixel-identical.
    expect(large.width / small.width).toBeCloseTo(2, 1);
    expect(large.height / small.height).toBeCloseTo(2, 1);
  });

  it('draws an 8x2 rectangle twice the size of a 4x1 one', () => {
    const rect = (width: number, height: number) => {
      const parsed = /<rect[^>]*width="([\d.]+)" height="([\d.]+)"/.exec(render({ type: 'rectangle', width, height }))!;
      return { width: Number(parsed[1]), height: Number(parsed[2]) };
    };
    const big = rect(8, 2);
    const small = rect(4, 1);
    expect(big.width / small.width).toBeCloseTo(2, 1);
    expect(big.height / small.height).toBeCloseTo(2, 1);
  });

  it('draws a circle of radius 5 two and a half times the radius of one of radius 2', () => {
    const radiusOf = (radius: number) =>
      Number(/<circle[^>]*r="([\d.]+)"/.exec(render({ type: 'circle', radius }))![1]);
    expect(radiusOf(5) / radiusOf(2)).toBeCloseTo(2.5, 1);
  });

  it('shrinks a figure that would overflow its box, rather than letting it spill out', () => {
    // 16 units at the shared scale is 416px, wider than the 480px box allows with padding.
    const html = render({ type: 'rectangle', width: 16, height: 4 });
    const parsed = /<rect[^>]*x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(html)!;
    const [x, y, width, height] = parsed.slice(1).map(Number);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(480);
    expect(y + height).toBeLessThanOrEqual(340);
    // Its proportions are still exact, even though its absolute size had to shrink.
    expect(width / height).toBeCloseTo(4, 2);
  });

  it('keeps a very large figure inside its box instead of overflowing', () => {
    const html = render({ type: 'triangle', sides: { a: 300, b: 400, c: 500 } });
    const points = /<polygon[^>]*points="([^"]+)"/.exec(html)![1].split(' ').map(p => p.split(',').map(Number));
    for (const [x, y] of points) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(480);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(330);
    }
  });
});

describe('flowchart branches stay clear of the nodes', () => {
  const umbrella = {
    type: 'flowchart',
    nodes: [
      { id: 'rain', label: 'Is it raining or forecast to rain?', shape: 'decision' },
      { id: 'clouds', label: 'Are there dark, threatening clouds?', shape: 'decision' },
      { id: 'yes', label: 'Bring the umbrella' },
      { id: 'maybe', label: 'Maybe bring it just in case' },
      { id: 'no', label: 'Leave it at home' },
    ],
    edges: [
      { from: 'rain', to: 'yes', label: 'yes' },
      { from: 'rain', to: 'clouds', label: 'no' },
      { from: 'clouds', to: 'maybe', label: 'yes' },
      { from: 'clouds', to: 'no', label: 'no' },
    ],
  };

  /** Node boxes as drawn: every rect, and the bounding box of every decision diamond. */
  function nodeBoxes(html: string) {
    const rects = [...html.matchAll(/<rect class="flow-node" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)]
      .map(m => ({ left: +m[1], top: +m[2], right: +m[1] + +m[3], bottom: +m[2] + +m[4] }));
    const diamonds = [...html.matchAll(/<polygon class="flow-node[^"]*" points="([^"]+)"/g)].map(m => {
      const points = m[1].split(' ').map(p => p.split(',').map(Number));
      const xs = points.map(p => p[0]);
      const ys = points.map(p => p[1]);
      return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
    });
    return [...rects, ...diamonds];
  }

  /** Every drawn edge path, as the points of its command list. */
  function edgePaths(html: string) {
    return [...html.matchAll(/<path d="(M [^"]+)"/g)].map(m => m[1]);
  }

  /**
   * Walks an axis-aligned path ("M x y H x V y H x") and reports the interior of every segment.
   * A vertical lane at x=374 is not crossing anything; a vertical run at x=240 is inside the column
   * of boxes, which is precisely what the old routing did.
   */
  function segments(path: string) {
    const tokens = path.match(/([MHV])\s*(-?[\d.]+)(?:\s+(-?[\d.]+))?/g) ?? [];
    let x = 0, y = 0;
    return tokens.map(token => {
      const [command] = token;
      const numbers = token.slice(1).trim().split(/\s+/).map(Number);
      const from = { x, y };
      if (command === 'M' || command === 'L') { x = numbers[0]; y = numbers[1]; }
      else if (command === 'H') x = numbers[0];
      else if (command === 'V') y = numbers[0];
      return { from, to: { x, y } };
    });
  }

  it('never draws a branch through a node it does not connect', () => {
    const html = render(umbrella);
    const boxes = nodeBoxes(html);
    expect(boxes).toHaveLength(5);
    for (const path of edgePaths(html)) {
      for (const segment of segments(path).slice(1)) {
        for (const box of boxes) {
          const verticalInside = segment.from.x === segment.to.x
            && segment.from.x > box.left && segment.from.x < box.right
            && Math.max(segment.from.y, segment.to.y) > box.top
            && Math.min(segment.from.y, segment.to.y) < box.bottom;
          expect(verticalInside, `edge ${path} crosses a node at x=${segment.from.x}`).toBe(false);
        }
      }
    }
  });

  it('gives every arrowhead its own landing point', () => {
    const arrows = [...render(umbrella).matchAll(/<path class="diagram-arrow" d="([^"]+)"/g)].map(m => m[1]);
    expect(arrows).toHaveLength(4);
    // Each arrow tip is unique, so two edges no longer converge on one point.
    const tips = arrows.map(arrow => /L (-?[\d.]+) (-?[\d.]+)/.exec(arrow)!.slice(1).join(','));
    expect(new Set(tips).size).toBe(4);
  });
});

describe('every label sits on the side it measures', () => {
  it('puts 3, 4 and 5 on the matching edges of a right triangle', () => {
    const html = render({ type: 'triangle', sides: { a: 4, b: 3, c: 5 }, angles: { C: 90 } });
    const vertices = /<polygon[^>]*points="([^"]+)"/.exec(html)![1].split(' ').map(p => p.split(',').map(Number));
    const labels = [...html.matchAll(/<text(?![^>]*class[^>]*triangle-angles)[^>]*x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]+)</g)]
      .map(m => ({ x: +m[1], y: +m[2], text: m[3] }));
    const length = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    /** The side whose midpoint is nearest a label, as drawn length. */
    const sideFor = (label: { x: number; y: number }) => {
      const sides = [[0, 1], [1, 2], [2, 0]].map(([i, j]) => ({
        length: length(vertices[i], vertices[j]),
        mid: { x: (vertices[i][0] + vertices[j][0]) / 2, y: (vertices[i][1] + vertices[j][1]) / 2 },
      }));
      return sides.sort((a, b) => Math.hypot(a.mid.x - label.x, a.mid.y - label.y) - Math.hypot(b.mid.x - label.x, b.mid.y - label.y))[0];
    };
    const numeric = labels.filter(label => /^\d+(\.\d+)?$/.test(label.text));
    expect(numeric.map(label => label.text).sort()).toEqual(['3', '4', '5']);

    // A label's number must be proportional to the length of the edge it is beside. This is the
    // check that would have caught "4" printed on the hypotenuse.
    const ratios = numeric.map(label => Number(label.text) / sideFor(label).length);
    const mean = ratios.reduce((sum, value) => sum + value, 0) / ratios.length;
    for (const [index, ratio] of ratios.entries()) {
      expect(ratio / mean, `label ${numeric[index].text} is not on its own side`).toBeCloseTo(1, 1);
    }
  });

  it('does the same for a scalene triangle', () => {
    const html = render({ type: 'triangle', sides: { a: 4, b: 5, c: 6 } });
    const vertices = /<polygon[^>]*points="([^"]+)"/.exec(html)![1].split(' ').map(p => p.split(',').map(Number));
    // Vertices are laid out as A, B, C, so side a is B→C, b is A→C and c is A→B.
    const drawn = [
      Math.hypot(vertices[1][0] - vertices[2][0], vertices[1][1] - vertices[2][1]), // side a: B→C
      Math.hypot(vertices[0][0] - vertices[2][0], vertices[0][1] - vertices[2][1]), // side b: A→C
      Math.hypot(vertices[0][0] - vertices[1][0], vertices[0][1] - vertices[1][1]), // side c: A→B
    ];
    expect(drawn[0] / drawn[2]).toBeCloseTo(4 / 6, 2);
    expect(drawn[1] / drawn[2]).toBeCloseTo(5 / 6, 2);
  });

  it('prints the computed angles inside the corners', () => {
    const html = render({ type: 'triangle', sides: { a: 3, b: 4, c: 5 } });
    const angles = [...html.matchAll(/class="triangle-angles"[^>]*>([^<]+)</g)].map(m => m[1]);
    expect(angles.sort()).toEqual(['36.9°', '53.1°', '90°']);
  });
});

describe('figures fill their card without lying about size', () => {
  /** The drawn width and height of a triangle, from its rendered vertices. */
  const drawn = (value: unknown) => {
    const html = render(value);
    const points = /<polygon[^>]*points="([^"]+)"/.exec(html)![1]
      .split(' ')
      .map(pair => pair.split(',').map(Number));
    const width = Math.max(...points.map(p => p[0])) - Math.min(...points.map(p => p[0]));
    const height = Math.max(...points.map(p => p[1])) - Math.min(...points.map(p => p[1]));
    const viewHeight = Number(/viewBox="0 0 480 (\d+)"/.exec(html)![1]);
    return { width, height, viewHeight, html };
  };

  it('draws an ordinary 3-4-5 large enough to read', () => {
    const { width } = drawn({ type: 'triangle', sides: { a: 3, b: 4, c: 5 } });
    // 5 units of hypotenuse at the shared scale. Below ~160 px the figure looked lost in its card.
    expect(width).toBeGreaterThanOrEqual(155);
  });

  it('still draws a 6-8-10 at exactly twice a 3-4-5', () => {
    const small = drawn({ type: 'triangle', sides: { a: 3, b: 4, c: 5 } });
    const large = drawn({ type: 'triangle', sides: { a: 6, b: 8, c: 10 } });
    expect(large.width / small.width).toBeCloseTo(2, 2);
    expect(large.height / small.height).toBeCloseTo(2, 2);
    // The bigger figure has to fit its frame, not be cropped by it.
    expect(large.height).toBeLessThan(large.viewHeight - 40);
  });

  it('keeps the 4x1 to 8x2 rectangle doubling, and fits a tall one', () => {
    const rect = (width: number, height: number) => {
      const html = render({ type: 'rectangle', width, height });
      const match = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(html)!;
      return { w: +match[3], h: +match[4], y: +match[2], viewHeight: Number(/viewBox="0 0 480 (\d+)"/.exec(html)![1]) };
    };
    const small = rect(4, 1);
    const large = rect(8, 2);
    expect(large.w / small.w).toBeCloseTo(2, 2);
    expect(large.h / small.h).toBeCloseTo(2, 2);
    // A portrait rectangle gets a taller frame rather than spilling out of a landscape one.
    const tall = rect(1, 8);
    expect(tall.y + tall.h).toBeLessThan(tall.viewHeight);
  });

  it('draws a radius-5 circle twice a radius-2.5 one and never crops it', () => {
    const circle = (radius: number) => {
      const html = render({ type: 'circle', radius });
      const match = /<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/.exec(html)!;
      return { r: +match[3], cy: +match[2], viewHeight: Number(/viewBox="0 0 480 (\d+)"/.exec(html)![1]) };
    };
    const small = circle(2.5);
    const large = circle(5);
    expect(large.r / small.r).toBeCloseTo(2, 2);
    expect(large.cy + large.r).toBeLessThan(large.viewHeight);
  });
});

describe('a plot is drawn, not shown as raw JSON', () => {
  /** The payload from the transcript that fell through to raw JSON: no xRange, bounds on the curves. */
  const transcript = {
    type: 'plot',
    curves: [
      { expression: 'x^2 - 3x + 1', from: -2, to: 6 },
      { expression: '2x - 2', from: -2, to: 6 },
    ],
  };

  it('accepts a plot whose window is carried on the curves', () => {
    const parsed = valid(transcript) as Extract<Drawing, { type: 'plot' }>;
    expect(parsed.xRange).toEqual([-2, 6]);
  });

  it('renders it as a figure with both curves, never as a code block', () => {
    const html = render(transcript);
    expect(html).toContain('<figure class="app-diagram">');
    expect(html).not.toContain('<pre>');
    expect([...html.matchAll(/class="plot-line[ "]/g)]).toHaveLength(2);
  });

  it('derives the window when nothing states one, instead of rejecting the figure', () => {
    const parsed = valid({ type: 'plot', curves: [{ expression: 'sin(x)' }] }) as Extract<Drawing, { type: 'plot' }>;
    expect(parsed.xRange).toEqual([-5, 5]);
    const samples = valid({ type: 'plot', points: [[1, 2], [3, 4], [7, 9]] }) as Extract<Drawing, { type: 'plot' }>;
    expect(samples.xRange).toEqual([1, 7]);
  });

  it('still rejects a plot that states a broken window', () => {
    // A stated window has to make sense; only a *missing* one is derived.
    expect(parseDrawing(JSON.stringify({ type: 'plot', curves: [{ expression: 'x^2' }], xRange: ['-2', '6'] }))).toBeUndefined();
    expect(parseDrawing(JSON.stringify({ type: 'plot', curves: [{ expression: 'x^2' }], xRange: [6, -2] }))).toBeUndefined();
  });

  it('does not crop a curve that stays on screen, and clips the ones that run off', () => {
    // Both curves cross twice in this window; the parabola's peak must be inside the frame.
    const html = render(transcript);
    // Curves are wrapped in one clipped group.
    expect(html).toMatch(/<g clip-path="url\(#[^)]+\)">/);
    const curves = [...html.matchAll(/<polyline class="plot-line[^"]*" points="([^"]+)"/g)]
      .map(m => m[1].split(' ').map(pair => pair.split(',').map(Number)));
    expect(curves).toHaveLength(2);
    // Both stay inside the plot frame (top 26, bottom 268): the parabola's peak must not be cut off.
    for (const curve of curves) {
      const ys = curve.map(point => point[1]);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(26);
      expect(Math.max(...ys)).toBeLessThanOrEqual(268);
    }
    // An asymptote does run off: those samples must be clipped rather than drawn over the caption.
    const tan = render({ type: 'plot', xRange: [-5, 5], curves: [{ expression: 'tan(x)' }] });
    const tanYs = [...tan.matchAll(/<polyline class="plot-line[^"]*" points="([^"]+)"/g)]
      .flatMap(m => m[1].split(' ').map(pair => Number(pair.split(',')[1])));
    expect(Math.max(...tanYs)).toBeLessThan(330);
  });
});

describe('a labelled multi-curve plot is drawn with a legend', () => {
  /** The second reported payload: correct xRange, but each curve carries a "label". */
  const labelled = {
    type: 'plot',
    xRange: [-2, 6],
    curves: [
      { expression: 'x^2 - 3x + 1', label: 'y = x² - 3x + 1' },
      { expression: '2x - 2', label: 'y = 2x - 2' },
    ],
  };

  it('accepts a curve label instead of discarding the figure', () => {
    expect(render(labelled)).toContain('<figure class="app-diagram">');
    expect(render(labelled)).not.toContain('<pre>');
    expect([...render(labelled).matchAll(/class="plot-line[ "]/g)]).toHaveLength(2);
  });

  it('names each curve in a legend, inside the frame', () => {
    const html = render(labelled);
    const legend = [...html.matchAll(/class="plot-legend"[^>]*y="([\d.]+)"[^>]*>([^<]+)</g)];
    expect(legend.map(match => match[2])).toEqual(['y = x² - 3x + 1', 'y = 2x - 2']);
    // Two curves share one stroke colour, so an unlabelled line is indistinguishable.
    const viewHeight = Number(/viewBox="0 0 480 (\d+)"/.exec(html)![1]);
    for (const [, y] of legend) expect(Number(y)).toBeLessThan(viewHeight);
  });

  it('falls back to the expression when a curve has no label, and needs no legend for one curve', () => {
    const html = render({ type: 'plot', xRange: [-1, 1], curves: [{ expression: 'x^2' }, { expression: 'x^3' }] });
    expect([...html.matchAll(/class="plot-legend"[^>]*>([^<]+)</g)].map(m => m[1])).toEqual(['y = x^2', 'y = x^3']);
    expect(render({ type: 'plot', xRange: [-1, 1], curves: [{ expression: 'x^2' }] })).not.toContain('plot-legend');
  });

  it('ignores harmless unknown fields but still refuses dangerous ones', () => {
    // An unrecognised field must not destroy the figure: this is what broke the reported graph.
    const odd = parseDrawing(JSON.stringify({ type: 'plot', xRange: [-1, 1], curves: [{ expression: 'x', color: 'red', width: 2 }] }));
    expect(odd).toBeDefined();
    // Fields that smuggle markup, code or the prototype stay fatal.
    for (const evil of [{ svg: '<svg onload="alert(1)"/>' }, { onload: 'alert(1)' }, { url: 'https://x/y.png' }, { ['__proto__' as string]: { polluted: true } }]) {
      expect(parseDrawing(JSON.stringify({ ...labelled, ...evil }))).toBeUndefined();
      expect(parseDrawing(JSON.stringify({ type: 'plot', xRange: [-1, 1], curves: [{ expression: 'x', ...evil }] }))).toBeUndefined();
    }
  });
});

describe('the graph draws the function, not an approximation of it', () => {
  /** Recovers the pixel-to-value mapping from the axis tick labels, independently of the renderer. */
  const axes = (html: string) => {
    // Tick text sits 4 px below its gridline; the baseline offset has to come off first.
    const ys = [...html.matchAll(/class="plot-tick" x="54" y="([\d.]+)" text-anchor="end">(-?[\d.]+)</g)]
      .map(m => ({ px: +m[1] - 4, v: +m[2] })).sort((a, b) => a.v - b.v);
    const xs = [...html.matchAll(/class="plot-tick" x="([\d.]+)" y="286" text-anchor="middle">(-?[\d.]+)</g)]
      .map(m => ({ px: +m[1], v: +m[2] })).sort((a, b) => a.v - b.v);
    // Explicit indexing: the first and last tick define the straight-line mapping.
    const lastX = xs[xs.length - 1];
    const lastY = ys[ys.length - 1];
    const sx = (lastX.v - xs[0].v) / (lastX.px - xs[0].px);
    // Both tick lists store the pixel position in `px`; the vertical one is a y pixel.
    const sy = (lastY.v - ys[0].v) / (lastY.px - ys[0].px);
    return {
      toX: (px: number) => xs[0].v + (px - xs[0].px) * sx,
      toY: (py: number) => ys[0].v + (py - ys[0].px) * sy,
    };
  };

  it('traces both curves through their true values', () => {
    const html = render({
      type: 'plot', xRange: [-2, 6],
      curves: [{ expression: 'x^2 - 3x + 1' }, { expression: '2x - 2' }],
    });
    const { toX, toY } = axes(html);
    const curves = [...html.matchAll(/<polyline class="plot-line[^"]*" points="([^"]+)"/g)]
      .map(m => m[1].split(' ').map(pair => pair.split(',').map(Number)));
    expect(curves).toHaveLength(2);

    const exact = [(x: number) => x * x - 3 * x + 1, (x: number) => 2 * x - 2];
    curves.forEach((points, index) => {
      // The drawn y must equal the function at the drawn x, to far better than a pixel.
      for (const [px, py] of points) {
        expect(Math.abs(toY(py) - exact[index](toX(px))), `curve ${index + 1} at x=${toX(px).toFixed(2)}`).toBeLessThan(0.01);
      }
    });

    // And the places a reader checks by eye: the parabola's vertex and both ends.
    const dot = (px: number, py: number) => `${Math.round(px)},${Math.round(py)}`;
    const vertex = curves[0].reduce((best, p) => (p[1] > best[1] ? p : best));
    expect(toX(vertex[0])).toBeCloseTo(1.5, 1);
    expect(toY(vertex[1])).toBeCloseTo(-1.25, 2);
    void dot;
  });

  it('puts the intersections where solving the equations puts them', () => {
    const html = render({
      type: 'plot', xRange: [-2, 6],
      curves: [{ expression: 'x^2 - 3x + 1' }, { expression: '2x - 2' }],
    });
    const { toX } = axes(html);
    const [p, q] = [...html.matchAll(/<polyline class="plot-line[^"]*" points="([^"]+)"/g)]
      .map(m => m[1].split(' ').map(pair => pair.split(',').map(Number)));
    const crossings: number[] = [];
    for (let i = 1; i < p.length; i++) {
      if ((p[i - 1][1] - q[i - 1][1]) * (p[i][1] - q[i][1]) < 0) crossings.push(toX(p[i][0]));
    }
    // x^2 - 5x + 3 = 0  =>  (5 ± sqrt(13)) / 2.
    const roots = [(5 - Math.sqrt(13)) / 2, (5 + Math.sqrt(13)) / 2];
    expect(crossings).toHaveLength(2);
    crossings.forEach((crossing, index) => expect(crossing).toBeCloseTo(roots[index], 1));
  });

  it('fits the window to the whole curve, so no part of it is cut off', () => {
    const html = render({ type: 'plot', xRange: [-2, 6], curves: [{ expression: 'x^2 - 3x + 1' }] });
    const { toY } = axes(html);
    const ys = [.../<polyline class="plot-line[^"]*" points="([^"]+)"/.exec(html)![1].split(' ')]
      .map(pair => toY(Number(pair.split(',')[1])));
    // True extremes over [-2, 6] are -1.25 (vertex) and 19 (at x = 6).
    expect(Math.min(...ys)).toBeCloseTo(-1.25, 1);
    expect(Math.max(...ys)).toBeCloseTo(19, 0);
    // The axis should sit just beyond the data, not far past it: earlier the top tick was 20.6 above a
    // curve that tops out at 19, which reads as a clipped or mis-scaled plot.
    const ticks = [...html.matchAll(/class="plot-tick" x="54" y="[\d.]+" text-anchor="end">(-?[\d.]+)</g)].map(m => Number(m[1]));
    expect(Math.max(...ticks) - 19).toBeLessThan(1.1);
  });

  it('gives each curve its own colour, matching its legend swatch', () => {
    const html = render({
      type: 'plot', xRange: [-2, 6],
      curves: [{ expression: 'x^2 - 3x + 1', label: 'parabola' }, { expression: '2x - 2', label: 'line' }],
    });
    const strokes = [...html.matchAll(/class="plot-line (plot-line-\d)"/g)].map(m => m[1]);
    const swatches = [...html.matchAll(/class="plot-legend-swatch (plot-line-\d)"/g)].map(m => m[1]);
    // Two lines sharing one colour cannot be told apart, whatever the legend says.
    expect(new Set(strokes).size).toBe(2);
    expect(swatches).toEqual(strokes);
  });
});

describe('audit defects stay fixed', () => {
  /** Node boxes (rects and decision diamonds) as the renderer drew them. */
  const nodeBoxes = (html: string) => {
    const boxes = [...html.matchAll(/<rect class="flow-node" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)]
      .map(m => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }));
    for (const m of html.matchAll(/<polygon class="flow-node flow-decision" points="([^"]+)"/g)) {
      const points = m[1].split(' ').map(pair => pair.split(',').map(Number));
      const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
      boxes.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
    }
    return boxes;
  };

  /** Every path segment, tested against every node box it does not belong to. */
  const crossings = (html: string) => {
    const boxes = nodeBoxes(html);
    const paths = [...html.matchAll(/<path d="(M [^"]+)"/g)].map(m => m[1]);
    const hits: string[] = [];
    for (const d of paths) {
      const tokens = d.match(/[MHV]|-?[\d.]+/g)!;
      let cx = 0, cy = 0, i = 0;
      while (i < tokens.length) {
        const command = tokens[i++];
        if (command === 'M') { cx = +tokens[i++]; cy = +tokens[i++]; }
        else if (command === 'H') {
          const nx = +tokens[i++];
          const lo = Math.min(cx, nx) + 1, hi = Math.max(cx, nx) - 1;
          if (boxes.some(b => cy > b.y + 1 && cy < b.y + b.h - 1 && hi > b.x + 1 && lo < b.x + b.w - 1)) hits.push(`H in ${d}`);
          cx = nx;
        } else if (command === 'V') {
          const ny = +tokens[i++];
          const lo = Math.min(cy, ny) + 1, hi = Math.max(cy, ny) - 1;
          if (boxes.some(b => cx > b.x + 1 && cx < b.x + b.w - 1 && hi > b.y + 1 && lo < b.y + b.h - 1)) hits.push(`V in ${d}`);
          cy = ny;
        }
      }
    }
    return hits;
  };

  it('routes horizontal flowchart edges clear of every node', () => {
    // Every horizontal edge used to run straight through each intermediate box: 15 crossings for five
    // nodes. Both directions have to route through the gutters.
    for (const count of [2, 3, 5]) {
      const nodes = Array.from({ length: count }, (_, index) => ({ id: `n${index}`, label: `Step ${index}` }));
      const edges = Array.from({ length: count - 1 }, (_, index) => ({ from: `n${index}`, to: `n${index + 1}` }));
      const html = render({ type: 'flowchart', direction: 'right', nodes, edges });
      expect(crossings(html), `horizontal chart with ${count} nodes`).toEqual([]);
      // Every link must still be drawn, with its arrowhead.
      expect([...html.matchAll(/class="diagram-arrow"/g)]).toHaveLength(count - 1);
    }
  });

  it('routes vertical flowchart edges clear of every node, including loops', () => {
    const html = render({
      type: 'flowchart',
      nodes: [
        { id: 'a', label: 'Start' }, { id: 'b', label: 'Is it ok?', shape: 'decision' },
        { id: 'c', label: 'Fix it' }, { id: 'd', label: 'Ship it' }, { id: 'e', label: 'Done' },
      ],
      edges: [
        { from: 'a', to: 'b' }, { from: 'b', to: 'd', label: 'yes' }, { from: 'b', to: 'c', label: 'no' },
        { from: 'c', to: 'b' }, { from: 'd', to: 'e' },
      ],
    });
    expect(crossings(html)).toEqual([]);
  });

  it('never draws part of a triangle outside its own frame', () => {
    // An equilateral triangle of side 10 is 346 px tall; the fixed 330 px frame used to cut its apex
    // off at y = -18.
    for (const sides of [{ a: 10, b: 10, c: 10 }, { a: 100, b: 100, c: 100 }, { a: 6, b: 8, c: 10 }, { a: 4, b: 3, c: 5 }]) {
      const html = render({ type: 'triangle', sides });
      const points = /<polygon[^>]*points="([^"]+)"/.exec(html)![1].split(' ').map(p => p.split(',').map(Number));
      const viewHeight = Number(/viewBox="0 0 480 (\d+)"/.exec(html)![1]);
      const labelYs = [...html.matchAll(/<text[^>]*y="([\d.]+)"[^>]*>/g)].map(m => +m[1]);
      const xs = points.map(p => p[0]);
      expect(Math.min(...points.map(p => p[1])), `top of ${JSON.stringify(sides)}`).toBeGreaterThanOrEqual(0);
      expect(Math.max(...points.map(p => p[1]), ...labelYs)).toBeLessThanOrEqual(viewHeight);
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...xs)).toBeLessThanOrEqual(480);
    }
  });

  it('says so when the measurements contradict each other', () => {
    // React escapes the apostrophe in "can't", so compare on the decoded text.
    const note = (value: unknown) => (/<small>([^<]*)<\/small>/.exec(render(value))?.[1] ?? '').replace(/&#x27;/g, "'");
    // A stated angle that the sides contradict used to be silently replaced by the computed one.
    expect(note({ type: 'triangle', sides: { a: 3, b: 4, c: 5 }, angles: { C: 60 } })).toMatch(/given as 60.*make it 90/);
    expect(note({ type: 'triangle', sides: { a: 3, b: 4, c: 5 }, angles: { C: 90 } })).toContain('Drawn to scale');
    // Rounded values within a degree must not be reported as a conflict.
    expect(note({ type: 'triangle', sides: { a: 3, b: 4, c: 5 }, angles: { A: 37 } })).toContain('Drawn to scale');

    expect(note({ type: 'circle', radius: 5, diameter: 20 })).toContain("can't");
    expect(note({ type: 'circle', radius: 5, diameter: 10 })).toContain('Drawn to scale');
    expect(note({ type: 'rectangle', width: 8, height: 2, area: 100 })).toContain("can't");
    expect(note({ type: 'rectangle', width: 8, height: 2, area: 16 })).toContain('Drawn to scale');
    // Width and height are independent: a 4:1 rectangle is not a contradiction.
    expect(note({ type: 'rectangle', width: 8, height: 2 })).toContain('Drawn to scale');
    expect(note({ type: 'rectangle', width: 8, height: 2, perimeter: 20 })).toContain('Drawn to scale');
  });
});

describe('horizontal flowcharts stay legible as they get longer', () => {
  /** Average advance width per character for the diagram font stack, in em. */
  const ADVANCE = 0.56;

  const measure = (count: number) => {
    const nodes = Array.from({ length: count }, (_, index) => ({ id: `n${index}`, label: 'Decision point' }));
    const edges = Array.from({ length: count - 1 }, (_, index) => ({ from: `n${index}`, to: `n${index + 1}` }));
    const html = render({ type: 'flowchart', direction: 'right', nodes, edges });
    const view = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(html)!;
    const boxes = [...html.matchAll(/<rect class="flow-node" x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/g)]
      .map(m => ({ x: +m[1], width: +m[2] }));
    const fonts = [...html.matchAll(/<text class="flow-node-label"[^>]*font-size="([\d.]+)"/g)].map(m => +m[1]);
    const lines = [...html.matchAll(/<tspan[^>]*>([^<]*)</g)].map(m => m[1]);
    return { width: +view[1], boxes, fonts, lines };
  };

  it('keeps every label inside its box and the boxes inside the frame', () => {
    // An even split used to leave 30 px boxes holding 100 px of text, with no wrapping and no scaling.
    for (const count of [2, 3, 4, 6, 8, 10]) {
      const { width, boxes, fonts, lines } = measure(count);
      const widest = Math.max(...lines.map(line => line.length)) * Math.min(...fonts) * ADVANCE;
      for (const box of boxes) {
        expect(widest, `${count} nodes: label ${widest.toFixed(0)}px in a ${box.width.toFixed(0)}px box`).toBeLessThanOrEqual(box.width - 8);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
      // Boxes must not overlap: a label written over its neighbour is not readable either.
      for (let index = 1; index < boxes.length; index++) {
        expect(boxes[index].x).toBeGreaterThanOrEqual(boxes[index - 1].x + boxes[index - 1].width - 0.5);
      }
    }
  });
});
