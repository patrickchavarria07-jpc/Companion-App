import { compileExpression, plottable } from '../../shared/expression';
import type { Drawing } from '../../shared/drawing';
import { plotRegions } from './plot-regions';
import { expressionBranches, inBranch } from './plot-branches';

type Plot = Extract<Drawing, { type: 'plot' }>;
type Point = { x: number; y: number };
type Asymptote = NonNullable<Plot['asymptotes']>[number];

/** Conservative numerical checks for model-supplied candidates; these are not symbolic proofs. */
export function plotAnnotations(diagram: Plot, xMin: number, xMax: number, yMin: number, yMax: number) {
  const branches = expressionBranches(diagram);
  const empty = { intercepts: [] as Point[], holes: [] as Point[], asymptotes: [] as Asymptote[] };
  if (!branches) return { ...empty, warning: 'Annotations require one expression curve.' };
  const fn = compileExpression(branches[0].expression);
  if (!fn) return { ...empty, warning: 'Could not evaluate the curve.' };
  const withinDomain = (x: number) => branches.some(curve => inBranch(curve, x));
  const visible = (point: Point) => point.x >= xMin && point.x <= xMax && point.y >= yMin && point.y <= yMax;
  const holes = (diagram.holes ?? []).filter(point => {
    if (Number.isFinite(fn.evaluate(point.x))) return false;
    const h = 1e-5 * Math.max(1, Math.abs(point.x));
    if (![point.x - h, point.x + h, point.x - h / 10, point.x + h / 10].every(withinDomain)) return false;
    const values = [fn.evaluate(point.x - h), fn.evaluate(point.x + h), fn.evaluate(point.x - h / 10), fn.evaluate(point.x + h / 10)];
    const tolerance = 0.001 * Math.max(1, Math.abs(point.y));
    return values.every(value => plottable(value) && Math.abs(value - point.y) <= tolerance);
  });
  const asymptotes = (diagram.asymptotes ?? []).filter(item => {
    if (item.type === 'vertical') {
      const h = Math.max(1e-6, (xMax - xMin) * 1e-3);
      return [-1, 1].some(direction => {
        if (!branches.some(curve => inBranch(curve, item.x + direction * h) && inBranch(curve, item.x + direction * h / 32))) return false;
        const far = fn.evaluate(item.x + direction * h), near = fn.evaluate(item.x + direction * h / 32);
        return Number.isFinite(far) && Number.isFinite(near) && Math.abs(near) > Math.max(10, Math.abs(far) * 5);
      });
    }
    return [-1, 1].some(direction => {
      const x1 = direction * 10_000, x2 = direction * 100_000;
      if (!branches.some(curve => (direction > 0 ? curve.to === undefined : curve.from === undefined) && inBranch(curve, x1) && inBranch(curve, x2))) return false;
      const difference = (x: number) => fn.evaluate(x) - (item.slope * x + item.intercept);
      const near = difference(x1), far = difference(x2);
      return Number.isFinite(near) && Number.isFinite(far) && Math.abs(near) > 1e-10 * Math.max(1, Math.abs(item.slope * x1 + item.intercept)) && Math.abs(far) <= 0.01 * Math.max(1, Math.abs(item.slope), Math.abs(item.intercept)) && Math.abs(far) <= Math.abs(near) + 1e-8;
    });
  });
  const intercepts: Point[] = [];
  let rootWarning: string | undefined;
  if (diagram.showIntercepts) {
    for (const curve of branches) {
      const roots = plotRegions({ type: 'plot', curves: [curve, { expression: '0' }], showIntersections: true }, xMin, xMax, yMin, yMax);
      if (roots.warning?.startsWith('Too many')) rootWarning = roots.warning;
      for (const point of roots.points) {
        if (inBranch(curve, point.x) && visible(point) && !holes.some(hole => Math.abs(hole.x - point.x) < 1e-6 * Math.max(1, Math.abs(point.x))) && !intercepts.some(existing => Math.abs(existing.x - point.x) < 1e-6 * Math.max(1, Math.abs(point.x)))) intercepts.push(point);
      }
    }
    intercepts.sort((a, b) => a.x - b.x);
    if (withinDomain(0) && xMin <= 0 && xMax >= 0) {
      const y = fn.evaluate(0);
      if (plottable(y) && visible({ x: 0, y }) && !intercepts.some(point => Math.abs(point.x) < 1e-7 && Math.abs(point.y - y) < 1e-7)) intercepts.push({ x: 0, y });
    }
  }
  const rejected = holes.length !== (diagram.holes?.length ?? 0) || asymptotes.length !== (diagram.asymptotes?.length ?? 0);
  return { intercepts, holes: holes.filter(visible), asymptotes, warning: rootWarning ?? (rejected ? 'Some annotations could not be verified numerically.' : undefined) };
}
