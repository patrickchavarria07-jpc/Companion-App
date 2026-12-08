import { compileExpression, plottable } from '../../shared/expression';
import type { Drawing } from '../../shared/drawing';
import { plotRegions } from './plot-regions';

type Plot = Extract<Drawing, { type: 'plot' }>;
type Point = { x: number; y: number };
type Asymptote = NonNullable<Plot['asymptotes']>[number];

/** Conservative numerical checks for model-supplied candidates; these are not symbolic proofs. */
export function plotAnnotations(diagram: Plot, xMin: number, xMax: number, yMin: number, yMax: number) {
  const curves = diagram.curves;
  const empty = { intercepts: [] as Point[], holes: [] as Point[], asymptotes: [] as Asymptote[] };
  if (curves?.length !== 1 || !('expression' in curves[0])) return { ...empty, warning: 'Annotations require one expression curve.' };
  const curve = curves[0], fn = compileExpression(curve.expression);
  if (!fn) return { ...empty, warning: 'Could not evaluate the curve.' };
  const withinDomain = (x: number) => x >= (curve.from ?? -Infinity) && x <= (curve.to ?? Infinity);
  const visible = (point: Point) => point.x >= xMin && point.x <= xMax && point.y >= yMin && point.y <= yMax;
  const holes = (diagram.holes ?? []).filter(point => {
    if (!withinDomain(point.x) || Number.isFinite(fn.evaluate(point.x))) return false;
    const h = 1e-5 * Math.max(1, Math.abs(point.x));
    const values = [fn.evaluate(point.x - h), fn.evaluate(point.x + h), fn.evaluate(point.x - h / 10), fn.evaluate(point.x + h / 10)];
    const tolerance = 0.001 * Math.max(1, Math.abs(point.y));
    return values.every(value => plottable(value) && Math.abs(value - point.y) <= tolerance);
  });
  const asymptotes = (diagram.asymptotes ?? []).filter(item => {
    if (item.type === 'vertical') {
      if (!withinDomain(item.x)) return false;
      const h = Math.max(1e-6, (xMax - xMin) * 1e-3);
      return [-1, 1].some(direction => {
        const far = fn.evaluate(item.x + direction * h), near = fn.evaluate(item.x + direction * h / 32);
        return Number.isFinite(far) && Number.isFinite(near) && Math.abs(near) > Math.max(10, Math.abs(far) * 5);
      });
    }
    return [-1, 1].some(direction => {
      const x1 = direction * 10_000, x2 = direction * 100_000;
      if (!withinDomain(x1) || !withinDomain(x2)) return false;
      const difference = (x: number) => fn.evaluate(x) - (item.slope * x + item.intercept);
      const near = difference(x1), far = difference(x2);
      return Number.isFinite(near) && Number.isFinite(far) && Math.abs(far) <= 0.01 * Math.max(1, Math.abs(item.slope), Math.abs(item.intercept)) && Math.abs(far) <= Math.abs(near) + 1e-8;
    });
  });
  let intercepts: Point[] = [];
  let rootWarning: string | undefined;
  if (diagram.showIntercepts) {
    const roots = plotRegions({ type: 'plot', curves: [curve, { expression: '0' }], showIntersections: true }, xMin, xMax, yMin, yMax);
    rootWarning = roots.warning?.startsWith('Too many') ? roots.warning : undefined;
    intercepts = roots.points.filter(point => visible(point) && !holes.some(hole => Math.abs(hole.x - point.x) < 1e-6 * Math.max(1, Math.abs(point.x))));
    if (withinDomain(0) && xMin <= 0 && xMax >= 0) {
      const y = fn.evaluate(0);
      if (plottable(y) && visible({ x: 0, y }) && !intercepts.some(point => Math.abs(point.x) < 1e-7 && Math.abs(point.y - y) < 1e-7)) intercepts.push({ x: 0, y });
    }
  }
  const rejected = holes.length !== (diagram.holes?.length ?? 0) || asymptotes.length !== (diagram.asymptotes?.length ?? 0);
  return { intercepts, holes: holes.filter(visible), asymptotes, warning: rootWarning ?? (rejected ? 'Some annotations could not be verified numerically.' : undefined) };
}
