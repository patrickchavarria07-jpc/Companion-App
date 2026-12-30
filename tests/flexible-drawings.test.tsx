import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { drawingKind, withDiagramGuidance } from '../electron/diagram-guidance';
import { drawingInstructions, parseDrawing } from '../shared/drawing';
import { compileExpression, calculateExpression } from '../shared/expression';
import { defaultPrompt, type Message } from '../shared/protocol';
import { Markdown } from '../src/Markdown';
import { sampleParameterCurve } from '../src/components/math-curves';

const user = (content: string): Message => ({ role: 'user', content });
const block = (value: unknown) => '```agila-diagram\n' + JSON.stringify(value) + '\n```';
const render = (value: unknown) => renderToStaticMarkup(<Markdown text={block(value)} />);

describe('flexible charts', () => {
  it('draws pie and donut charts from nonnegative slice values', () => {
    const pie = { type: 'pie-chart', slices: [{ label: 'A', value: 50 }, { label: 'B', value: 30 }, { label: 'C', value: 20 }] };
    expect(parseDrawing(JSON.stringify(pie))).toEqual(pie);
    const html = render(pie);
    expect(html).toContain('chart-slice');
    expect(html).toContain('50.0%');
    expect(html).toContain('role="img"');
    const donut = render({ ...pie, donut: true });
    expect(donut).toContain('fill-rule="evenodd"');
    expect(donut).not.toMatch(/NaN|Infinity/);
  });

  it('accepts signed values and renders stacked horizontal bars around zero', () => {
    const chart = {
      type: 'bar-chart', categories: ['A', 'B'],
      series: [{ label: 'Profit', values: [5, -3] }, { label: 'Cost', values: [2, -4] }],
      stacked: true, orientation: 'horizontal',
    };
    expect(parseDrawing(JSON.stringify(chart))).toEqual(chart);
    const html = render(chart);
    expect(html).toContain('Stacked horizontal bar chart');
    // Four data bars plus two legend swatches.
    expect(html.match(/class="chart-bar chart-bar-/g)).toHaveLength(6);
    expect(html).toContain('-3');
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it('keeps signed line-chart values plottable', () => {
    const chart = { type: 'line-chart', categories: ['A', 'B'], series: [{ label: 'Change', values: [-2, 3] }] };
    expect(parseDrawing(JSON.stringify(chart))).toEqual(chart);
    const html = render(chart);
    expect(html.match(/class="line-chart-dot/g)).toHaveLength(2);
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it.each([
    { type: 'pie-chart', slices: [{ label: 'A', value: -1 }] },
    { type: 'pie-chart', slices: [{ label: 'A', value: 0 }] },
    { type: 'pie-chart', slices: [{ label: 'A', value: 1, svg: '<svg>' }] },
    { type: 'bar-chart', categories: ['A'], series: [{ label: 'A', values: ['1'] }] },
  ])('rejects invalid or unsafe chart data %#', value => expect(parseDrawing(JSON.stringify(value))).toBeUndefined());
});

describe('number lines and inequality regions', () => {
  it('draws bounded and unbounded intervals with open and closed endpoints', () => {
    const line = {
      type: 'number-line', range: [-5, 5],
      intervals: [{ from: 2, fromClosed: true }, { to: -1, toClosed: false }], points: [0],
    };
    expect(parseDrawing(JSON.stringify(line))).toEqual(line);
    const html = render(line);
    expect(html.match(/class="number-line-interval"/g)).toHaveLength(2);
    expect(html).toContain('number-line-endpoint-closed');
    expect(html).toContain('number-line-endpoint-open');
    expect(html).toContain('number-line-point');
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it('derives a viewport when a number-line range is omitted', () => {
    const parsed = parseDrawing(JSON.stringify({ type: 'number-line', intervals: [{ from: 2, fromClosed: true }] }));
    expect(parsed).toMatchObject({ type: 'number-line', range: expect.any(Array) });
    expect(render({ type: 'number-line', intervals: [{ from: 2, fromClosed: true }] })).toContain('number-line-interval');
  });

  it('clips a linear feasible region and marks strict boundaries', () => {
    const graph = {
      type: 'inequality-graph', xRange: [-5, 5], yRange: [-5, 5],
      inequalities: [{ left: 'y', op: '>', right: '2*x+1' }, { left: 'x', op: '>=', right: '0' }],
    };
    expect(parseDrawing(JSON.stringify(graph))).toEqual(graph);
    const html = render(graph);
    expect(html).toContain('inequality-region');
    expect(html).toContain('inequality-boundary strict');
    expect(html).not.toContain('Feasible shading requires');
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it('does not claim exact shading for nonlinear inequalities', () => {
    const html = render({ type: 'inequality-graph', inequalities: [{ left: 'y', op: '>', right: 'x^2' }] });
    expect(html).toContain('inequality-boundary nonlinear');
    expect(html).toContain('Feasible shading requires linear inequalities');
    expect(html).not.toContain('class="plot-region inequality-region"');
  });

  it.each([
    { type: 'number-line' },
    { type: 'number-line', intervals: [{ from: 2, to: 1 }] },
    { type: 'number-line', intervals: [{ from: 2, fromClosed: 'yes' }] },
    { type: 'inequality-graph', inequalities: [{ left: 'y', op: '=', right: 'x' }] },
    { type: 'inequality-graph', inequalities: [{ left: 'y', op: '>', right: 't' }] },
  ])('rejects invalid math inputs %#', value => expect(parseDrawing(JSON.stringify(value))).toBeUndefined());
});

describe('parametric, polar and implicit curves', () => {
  it('evaluates named variables without weakening the constant calculator', () => {
    expect(compileExpression('cos(t)')?.evaluateAt({ t: 0 })).toBe(1);
    expect(compileExpression('x^2+y^2')?.evaluateAt({ x: 3, y: 4 })).toBe(25);
    expect(compileExpression('theta')?.evaluateAt({ theta: 2 })).toBe(2);
    expect(compileExpression('t+theta')?.evaluateAt({ t: 1, theta: 2 })).toBe(3);
    expect(calculateExpression('y^2').ok).toBe(false);
    expect(calculateExpression('t+1').ok).toBe(false);
    expect(compileExpression('2*x+3*y-1')?.affine).toEqual({ x: 2, y: 3, c: -1 });
    expect(compileExpression('x^2')?.affine).toBeUndefined();
    expect(compileExpression('x*abs(x)')?.affine).toBeUndefined();
  });

  it('excludes open parameter endpoints from the sampled polyline', () => {
    const curve = {
      type: 'curve-plot', mode: 'parametric', parameterRange: [0, 1],
      curves: [{ x: 't', y: 't', from: 0, to: 1, fromClosed: false, toClosed: false }],
    } as const;
    const parsed = parseDrawing(JSON.stringify(curve));
    if (parsed?.type !== 'curve-plot' || parsed.mode === 'implicit') throw new Error('expected a parametric curve');
    const segments = sampleParameterCurve(parsed, 0);
    expect(segments).toHaveLength(1);
    expect(segments[0][0].x).toBeGreaterThan(0);
    expect(segments[0].at(-1)!.x).toBeLessThan(1);
    expect(render(curve)).toContain('plot-endpoint-open');
  });

  it('draws a parametric unit circle', () => {
    const curve = { type: 'curve-plot', mode: 'parametric', parameterRange: [0, Math.PI * 2], curves: [{ x: 'cos(t)', y: 'sin(t)' }] };
    expect(parseDrawing(JSON.stringify(curve))).toEqual(curve);
    const html = render(curve);
    expect(html).toContain('<polyline class="plot-line');
    expect(html).toContain('Parametric curves');
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it('draws a polar curve and honors a restricted parameter domain', () => {
    const curve = { type: 'curve-plot', mode: 'polar', parameterRange: [0, Math.PI * 2], curves: [{ expression: '2+cos(theta)', from: 0, to: Math.PI, fromClosed: true }] };
    expect(parseDrawing(JSON.stringify(curve))).toEqual(curve);
    const html = render(curve);
    expect(html).toContain('<polyline class="plot-line');
    expect(html).toContain('plot-endpoint-closed');
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it('keeps extreme finite expressions out of invalid SVG coordinates', () => {
    const values = [
      { type: 'inequality-graph', xRange: [-10000, 10000], yRange: [-10000, 10000], inequalities: [{ left: '1e308*x', op: '>', right: 'y' }] },
      { type: 'curve-plot', mode: 'implicit', xRange: [-10000, 10000], yRange: [-10000, 10000], curves: [{ expression: '1e308*x+1e308*y' }] },
      { type: 'curve-plot', mode: 'parametric', curves: [{ x: '1e308*t', y: '1e308*t' }] },
    ];
    for (const value of values) {
      expect(parseDrawing(JSON.stringify(value))).toBeDefined();
      expect(render(value)).not.toMatch(/NaN|Infinity|undefined/);
    }
    expect(render(values[0])).toContain('Feasible shading requires linear inequalities');
  });

  it('contours an implicit circle', () => {
    const curve = { type: 'curve-plot', mode: 'implicit', xRange: [-3, 3], yRange: [-3, 3], curves: [{ expression: 'x^2+y^2-4' }] };
    expect(parseDrawing(JSON.stringify(curve))).toEqual(curve);
    const html = render(curve);
    expect(html).toContain('implicit-curve');
    expect(html).not.toContain('No implicit contour could be found');
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it.each([
    { type: 'curve-plot', mode: 'parametric', curves: [{ x: 'x', y: 't' }] },
    { type: 'curve-plot', mode: 'polar', curves: [{ expression: 'x+1' }] },
    { type: 'curve-plot', mode: 'implicit', curves: [{ expression: '1' }] },
    { type: 'curve-plot', mode: 'implicit', parameterRange: [0, 1], curves: [{ expression: 'x+y' }] },
  ])('rejects variables or ranges from the wrong curve mode %#', value => expect(parseDrawing(JSON.stringify(value))).toBeUndefined());
});

describe('new drawing request routing', () => {
  it.each([
    ['Draw a pie chart of the budget.', 'pie-chart'],
    ['Make a donut chart.', 'pie-chart'],
    ['Draw a number line for the solution.', 'number-line'],
    ['Graph the feasible region for these inequalities.', 'inequality-graph'],
    ['Plot the parametric curve x=cos(t), y=sin(t).', 'curve-plot'],
    ['Graph the polar curve r=2+cos(theta).', 'curve-plot'],
    ['Graph the implicit curve x^2+y^2=4.', 'curve-plot'],
  ] as const)('selects %s', (request, kind) => {
    expect(drawingKind([user(request)])).toBe(kind);
    expect(withDiagramGuidance(defaultPrompt, [user(request)])).toContain(drawingInstructions(kind));
  });

  it('adds horizontal and stacked bar instructions only when requested', () => {
    const prompt = withDiagramGuidance(defaultPrompt, [user('Draw a stacked horizontal bar chart.')]);
    expect(prompt).toContain('"orientation":"horizontal"');
    expect(prompt).toContain('"stacked":true');
  });

  it('selects donut rendering when requested', () => {
    expect(withDiagramGuidance(defaultPrompt, [user('Make a donut chart.')])).toContain('"donut":true');
  });
});
