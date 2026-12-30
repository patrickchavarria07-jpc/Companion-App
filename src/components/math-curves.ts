import { compileExpression, plottable, type Expression } from '../../shared/expression';
import type { Drawing } from '../../shared/drawing';

export type MathPoint = { x: number; y: number };
export type MathWindow = { xMin: number; xMax: number; yMin: number; yMax: number };
type CurvePlot = Extract<Drawing, { type: 'curve-plot' }>;

const TAU = Math.PI * 2;

function fittedRange(values: number[], fallback: [number, number], requested?: [number, number]): [number, number] {
  if (requested) return requested;
  if (!values.length) return fallback;
  let low = Math.min(...values), high = Math.max(...values);
  if (high - low < 1e-9) {
    const centre = values[0], span = Math.max(1, Math.abs(centre) * 0.2);
    low = centre - span; high = centre + span;
  }
  const padding = (high - low) * 0.12;
  return [low - padding, high + padding];
}

/** The parameter window is shared by all curves in a parametric or polar figure. */
export function curveParameterRange(diagram: Extract<CurvePlot, { mode: 'parametric' | 'polar' }>): [number, number] {
  return diagram.parameterRange ?? [0, TAU];
}

type ParameterEvaluator = { x?: Expression; y?: Expression; radius?: Expression };

function parameterEvaluator(diagram: CurvePlot, index: number): ParameterEvaluator {
  const curve = diagram.curves[index];
  if (!curve) return {};
  if (diagram.mode === 'parametric' && 'x' in curve && 'y' in curve) {
    return { x: compileExpression(curve.x), y: compileExpression(curve.y) };
  }
  if (diagram.mode === 'polar' && 'expression' in curve) return { radius: compileExpression(curve.expression) };
  return {};
}

export function parameterPoint(diagram: CurvePlot, index: number, parameter: number, evaluator = parameterEvaluator(diagram, index)): MathPoint | undefined {
  if (diagram.mode === 'parametric') {
    if (!evaluator.x || !evaluator.y) return undefined;
    const px = evaluator.x.evaluateAt({ t: parameter, theta: parameter }), py = evaluator.y.evaluateAt({ t: parameter, theta: parameter });
    return plottable(px) && plottable(py) ? { x: px, y: py } : undefined;
  }
  if (diagram.mode === 'polar' && evaluator.radius) {
    const r = evaluator.radius.evaluateAt({ t: parameter, theta: parameter }), px = r * Math.cos(parameter), py = r * Math.sin(parameter);
    return plottable(px) && plottable(py) ? { x: px, y: py } : undefined;
  }
  return undefined;
}

/** A coarse pass used only to choose a useful initial viewport. */
function viewportPoints(diagram: CurvePlot): MathPoint[] {
  if (diagram.mode === 'implicit') return [];
  const [from, to] = curveParameterRange(diagram);
  const points: MathPoint[] = [];
  diagram.curves.forEach((curve, index) => {
    const evaluator = parameterEvaluator(diagram, index);
    const start = Math.max(from, 'from' in curve && typeof curve.from === 'number' ? curve.from : from);
    const end = Math.min(to, 'to' in curve && typeof curve.to === 'number' ? curve.to : to);
    if (!(end > start)) return;
    for (let step = 0; step <= 240; step++) {
      const point = parameterPoint(diagram, index, start + (end - start) * step / 240, evaluator);
      if (point) points.push(point);
    }
  });
  return points;
}

/** Resolve explicit windows or fit a sampled parametric/polar figure without clipping its data. */
export function curvePlotWindow(diagram: CurvePlot): MathWindow {
  if (diagram.mode === 'implicit') {
    return {
      xMin: diagram.xRange?.[0] ?? -5, xMax: diagram.xRange?.[1] ?? 5,
      yMin: diagram.yRange?.[0] ?? -5, yMax: diagram.yRange?.[1] ?? 5,
    };
  }
  const points = viewportPoints(diagram), xs = points.map(point => point.x), ys = points.map(point => point.y);
  return {
    xMin: fittedRange(xs, [-5, 5], diagram.xRange)[0], xMax: fittedRange(xs, [-5, 5], diagram.xRange)[1],
    yMin: fittedRange(ys, [-5, 5], diagram.yRange)[0], yMax: fittedRange(ys, [-5, 5], diagram.yRange)[1],
  };
}

/**
 * Sample a parametric or polar curve, breaking at invalid values and huge jumps. The latter keeps
 * asymptotes from becoming a line across the whole viewport.
 */
export function sampleParameterCurve(diagram: CurvePlot, index: number, window?: MathWindow): MathPoint[][] {
  if (diagram.mode === 'implicit') return [];
  const curve = diagram.curves[index];
  if (!curve) return [];
  const [globalFrom, globalTo] = curveParameterRange(diagram);
  const evaluator = parameterEvaluator(diagram, index);
  const from = Math.max(globalFrom, 'from' in curve && typeof curve.from === 'number' ? curve.from : globalFrom);
  const to = Math.min(globalTo, 'to' in curve && typeof curve.to === 'number' ? curve.to : globalTo);
  if (!(to > from)) return [];
  const segments: MathPoint[][] = [];
  let current: MathPoint[] = [];
  const end = () => { if (current.length > 1) segments.push(current); current = []; };
  const count = 720;
  const jumpLimit = window ? Math.max(window.xMax - window.xMin, window.yMax - window.yMin) * 4 : 1e6;
  for (let step = 0; step <= count; step++) {
    const parameter = from + (to - from) * step / count;
    const openFrom = step === 0 && 'from' in curve && curve.from === from && curve.fromClosed === false;
    const openTo = step === count && 'to' in curve && curve.to === to && curve.toClosed === false;
    if (openFrom || openTo) { end(); continue; }
    const point = parameterPoint(diagram, index, parameter, evaluator);
    if (!point) { end(); continue; }
    const previous = current.at(-1);
    if (previous && Math.hypot(point.x - previous.x, point.y - previous.y) > jumpLimit) end();
    current.push(point);
  }
  end();
  return segments;
}

function samePoint(a: MathPoint, b: MathPoint): boolean {
  return Math.abs(a.x - b.x) <= 1e-8 * Math.max(1, Math.abs(a.x), Math.abs(b.x))
    && Math.abs(a.y - b.y) <= 1e-8 * Math.max(1, Math.abs(a.y), Math.abs(b.y));
}

/**
 * Marching-squares contour of f(x,y)=0. Each returned item is one app-owned line segment. The
 * fixed grid and interpolation bounds keep malformed or pathological expressions from allocating
 * unbounded geometry.
 */
export function implicitSegments(expression: Expression, window: MathWindow, columns = 80, rows = 60): MathPoint[][] {
  const xs = Array.from({ length: columns + 1 }, (_, index) => window.xMin + (window.xMax - window.xMin) * index / columns);
  const ys = Array.from({ length: rows + 1 }, (_, index) => window.yMin + (window.yMax - window.yMin) * index / rows);
  const values = ys.map(y => xs.map(x => expression.evaluateAt({ x, y })));
  const segments: MathPoint[][] = [];
  const corners = (x: number, y: number): MathPoint[] => [
    { x: xs[x], y: ys[y] }, { x: xs[x + 1], y: ys[y] },
    { x: xs[x + 1], y: ys[y + 1] }, { x: xs[x], y: ys[y + 1] },
  ];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const points = corners(column, row);
      const cell = [values[row][column], values[row][column + 1], values[row + 1][column + 1], values[row + 1][column]];
      if (cell.some(value => !Number.isFinite(value))) continue;
      const crossings: MathPoint[] = [];
      for (let edge = 0; edge < 4; edge++) {
        const next = (edge + 1) % 4, a = cell[edge], b = cell[next];
        // Treat exact zero as nonnegative. Adjacent cells still catch a contour through a vertex.
        if ((a < 0) === (b < 0) || a === b) continue;
        const ratio = a / (a - b);
        const point = {
          x: points[edge].x + (points[next].x - points[edge].x) * ratio,
          y: points[edge].y + (points[next].y - points[edge].y) * ratio,
        };
        if (plottable(point.x) && plottable(point.y) && !crossings.some(existing => samePoint(existing, point))) crossings.push(point);
      }
      if (crossings.length < 2) continue;
      if (crossings.length === 2 || crossings.length === 3) {
        for (let index = 1; index < crossings.length; index += 2) segments.push([crossings[0], crossings[index]]);
      } else {
        // Four crossings are a saddle cell. Pair adjacent crossings; the centre sign chooses the
        // topological convention, and the renderer discloses that contours are numerical.
        const centre = expression.evaluateAt({ x: (xs[column] + xs[column + 1]) / 2, y: (ys[row] + ys[row + 1]) / 2 });
        const reverse = Number.isFinite(centre) && centre < 0;
        const pairs = reverse ? [[0, 3], [1, 2]] : [[0, 1], [2, 3]];
        for (const [a, b] of pairs) segments.push([crossings[a], crossings[b]]);
      }
      if (segments.length >= 20000) return segments;
    }
  }
  return segments;
}
