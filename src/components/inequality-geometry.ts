import { compileExpression, plottable, type Expression } from '../../shared/expression';
import type { Drawing } from '../../shared/drawing';
import type { MathPoint, MathWindow } from './math-curves';

type InequalityGraph = Extract<Drawing, { type: 'inequality-graph' }>;
type Inequality = InequalityGraph['inequalities'][number];
export type Affine = { a: number; b: number; c: number };

export function differenceExpression(item: Inequality): Expression | undefined {
  const left = compileExpression(item.left), right = compileExpression(item.right);
  if (!left || !right) return undefined;
  const coefficients = left.affine && right.affine ? {
    x: left.affine.x - right.affine.x,
    y: left.affine.y - right.affine.y,
    c: left.affine.c - right.affine.c,
  } : undefined;
  return {
    source: `${left.source} - (${right.source})`,
    ...(coefficients ? { affine: coefficients } : {}),
    evaluate: (x = NaN, y = NaN, t = NaN, theta = NaN) => left.evaluate(x, y, t, theta) - right.evaluate(x, y, t, theta),
    evaluateAt: variables => left.evaluateAt(variables) - right.evaluateAt(variables),
    variables: [...new Set([...left.variables, ...right.variables])],
  };
}

/** Use the parser's structural proof; never infer affinity from a finite set of probes. */
export function affineCoefficients(expression: Expression): Affine | undefined {
  const coefficients = expression.affine;
  if (!coefficients) return undefined;
  const result = { a: coefficients.x, b: coefficients.y, c: coefficients.c };
  return Number.isFinite(result.a) && Number.isFinite(result.b) && Number.isFinite(result.c) ? result : undefined;
}

function samePoint(a: MathPoint, b: MathPoint): boolean {
  return Math.abs(a.x - b.x) < 1e-8 * Math.max(1, Math.abs(a.x), Math.abs(b.x))
    && Math.abs(a.y - b.y) < 1e-8 * Math.max(1, Math.abs(a.y), Math.abs(b.y));
}

function finitePoint(point: MathPoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

/** Reject coefficient overflow before it can become an invalid clipping intersection. */
function usableInWindow(affine: Affine, window: MathWindow): boolean {
  const probes = [
    { x: window.xMin, y: window.yMin }, { x: window.xMax, y: window.yMin },
    { x: window.xMax, y: window.yMax }, { x: window.xMin, y: window.yMax },
    { x: (window.xMin + window.xMax) / 2, y: (window.yMin + window.yMax) / 2 },
  ];
  return probes.every(point => plottable(affine.a * point.x + affine.b * point.y + affine.c));
}

/** Sutherland–Hodgman clipping against a*x+b*y+c >= 0. */
export function clipHalfPlane(polygon: MathPoint[], affine: Affine, strict = false): MathPoint[] {
  const epsilon = 1e-9;
  if (![affine.a, affine.b, affine.c].every(Number.isFinite)) return [];
  if (Math.abs(affine.a) + Math.abs(affine.b) <= epsilon) {
    return (strict ? affine.c > 0 : affine.c >= -epsilon) ? polygon : [];
  }
  const value = (point: MathPoint) => affine.a * point.x + affine.b * point.y + affine.c;
  const result: MathPoint[] = [];
  for (let index = 0; index < polygon.length; index++) {
    const current = polygon[index], next = polygon[(index + 1) % polygon.length];
    const currentValue = value(current), nextValue = value(next);
    if (!Number.isFinite(currentValue) || !Number.isFinite(nextValue)) return [];
    const currentInside = currentValue >= -epsilon, nextInside = nextValue >= -epsilon;
    if (currentInside) result.push(current);
    if (currentInside !== nextInside) {
      const denominator = currentValue - nextValue;
      if (!Number.isFinite(denominator)) return [];
      if (Math.abs(denominator) > epsilon) {
        const ratio = currentValue / denominator;
        if (!Number.isFinite(ratio)) return [];
        const point = { x: current.x + (next.x - current.x) * ratio, y: current.y + (next.y - current.y) * ratio };
        if (!finitePoint(point)) return [];
        result.push(point);
      }
    }
  }
  return result.filter((point, index) => finitePoint(point) && !samePoint(point, result[(index + 1) % result.length]));
}

/** Intersect an affine boundary with the viewport rectangle, returning its two visible ends. */
export function boundarySegment(affine: Affine, window: MathWindow): [MathPoint, MathPoint] | undefined {
  const points: MathPoint[] = [], epsilon = 1e-9;
  const add = (point: MathPoint) => {
    if (!finitePoint(point)) return;
    if (point.x < window.xMin - epsilon || point.x > window.xMax + epsilon || point.y < window.yMin - epsilon || point.y > window.yMax + epsilon) return;
    if (!points.some(existing => samePoint(existing, point))) points.push(point);
  };
  if (Math.abs(affine.b) > epsilon) {
    for (const x of [window.xMin, window.xMax]) add({ x, y: -(affine.a * x + affine.c) / affine.b });
  }
  if (Math.abs(affine.a) > epsilon) {
    for (const y of [window.yMin, window.yMax]) add({ x: -(affine.b * y + affine.c) / affine.a, y });
  }
  if (points.length < 2) return undefined;
  let best: [MathPoint, MathPoint] | undefined, distance = -1;
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    const candidateDistance = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
    if (candidateDistance > distance) { best = [points[i], points[j]]; distance = candidateDistance; }
  }
  return best;
}

export type InequalityAnalysis = {
  polygon?: MathPoint[];
  empty: boolean;
  boundaries: { item: Inequality; affine?: Affine; line?: [MathPoint, MathPoint]; expression?: Expression }[];
  warning?: string;
};

/** Analyze all constraints together; never shade a non-linear feasible region as if it were exact. */
export function analyzeInequalities(diagram: InequalityGraph, window: MathWindow): InequalityAnalysis {
  let polygon: MathPoint[] = [
    { x: window.xMin, y: window.yMin }, { x: window.xMax, y: window.yMin },
    { x: window.xMax, y: window.yMax }, { x: window.xMin, y: window.yMax },
  ];
  let empty = false, nonlinear = false;
  const boundaries: InequalityAnalysis['boundaries'] = [];
  for (const item of diagram.inequalities) {
    const expression = differenceExpression(item);
    let affine = expression ? affineCoefficients(expression) : undefined;
    if (affine && !usableInWindow(affine, window)) affine = undefined;
    if (!expression || !affine) nonlinear = true;
    boundaries.push({ item, affine, line: affine ? boundarySegment(affine, window) : undefined, expression: affine ? undefined : expression });
    if (!affine || empty) continue;
    const reverse = item.op === '<' || item.op === '<=';
    const oriented = reverse ? { a: -affine.a, b: -affine.b, c: -affine.c } : affine;
    polygon = clipHalfPlane(polygon, oriented, item.op === '<' || item.op === '>');
    if (polygon.length < 3) empty = true;
  }
  const validPolygon = polygon.every(finitePoint);
  if (!validPolygon) empty = true;
  const warning = nonlinear ? 'Feasible shading requires linear inequalities; nonlinear boundaries are approximate.'
    : empty ? 'No feasible region in this window.' : undefined;
  return { polygon: !nonlinear && !empty && validPolygon && polygon.length >= 3 ? polygon : undefined, empty, boundaries, warning };
}
