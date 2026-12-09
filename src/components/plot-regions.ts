import { compileExpression, plottable } from '../../shared/expression';
import type { Drawing } from '../../shared/drawing';

type Plot = Extract<Drawing, { type: 'plot' }>;
type Point = { x: number; y: number };

/** Approximate intersections and bounded regions for two continuous expression curves. */
export function plotRegions(diagram: Plot, xMin: number, xMax: number, yMin: number, yMax: number) {
  const curves = diagram.curves;
  if (curves?.length !== 2 || !('expression' in curves[0]) || !('expression' in curves[1])) {
    return { points: [] as Point[], regions: [] as Point[][], warning: 'Intersection shading requires exactly two expression curves.' };
  }
  const f = compileExpression(curves[0].expression), g = compileExpression(curves[1].expression);
  if (!f || !g) return { points: [] as Point[], regions: [] as Point[][], warning: 'Could not evaluate both curves.' };
  const start = Math.max(xMin, curves[0].from ?? xMin, curves[1].from ?? xMin);
  const end = Math.min(xMax, curves[0].to ?? xMax, curves[1].to ?? xMax);
  if (!(end > start)) return { points: [] as Point[], regions: [] as Point[][], warning: 'The curves have no shared domain in this window.' };
  const values = (x: number) => {
    const a = f.evaluate(x), b = g.evaluate(x);
    return plottable(a) && plottable(b) ? { a, b, diff: a - b } : undefined;
  };
  const tolerance = (a: number, b: number) => 1e-8 * Math.max(1, Math.abs(a), Math.abs(b));
  const count = 512, step = (end - start) / count;
  const samples = Array.from({ length: count + 1 }, (_, i) => values(start + step * i));
  const roots: number[] = [];
  let tooManyRoots = false;
  const addRoot = (x: number, tangency = false) => {
    const v = values(x);
    if (!v) return;
    const allowedError = tangency ? Number.EPSILON * 8 * Math.max(1, Math.abs(v.a), Math.abs(v.b)) : tolerance(v.a, v.b);
    if (Math.abs(v.diff) > allowedError) return;
    if (!roots.some(root => Math.abs(root - x) < step / 4)) {
      if (roots.length >= 32) tooManyRoots = true;
      else roots.push(x);
    }
  };
  for (let i = 0; i < count; i++) {
    const a = samples[i], b = samples[i + 1];
    if (!a || !b) continue;
    const left = start + step * i, right = start + step * (i + 1);
    if (a.diff === 0 && b.diff !== 0) addRoot(left);
    if (a.diff * b.diff < 0) {
      let lo = left, hi = right, loDiff = a.diff;
      for (let j = 0; j < 50; j++) {
        const mid = (lo + hi) / 2, v = values(mid);
        if (!v) break;
        if (v.diff === 0) { lo = mid; hi = mid; break; }
        if (Math.sign(v.diff) === Math.sign(loDiff)) { lo = mid; loDiff = v.diff; } else hi = mid;
      }
      addRoot((lo + hi) / 2);
    }
    if (i === count - 1 && b.diff === 0 && a.diff !== 0) addRoot(right);
  }
  // A tangency may touch zero without changing sign. Refine local minima of |f-g|.
  for (let i = 1; i < count; i++) {
    const prev = samples[i - 1], current = samples[i], next = samples[i + 1];
    if (!prev || !current || !next || Math.abs(current.diff) >= Math.abs(prev.diff) || Math.abs(current.diff) >= Math.abs(next.diff)) continue;
    let lo = start + step * (i - 1), hi = start + step * (i + 1);
    for (let j = 0; j < 45; j++) {
      const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
      const v1 = values(m1), v2 = values(m2);
      if (!v1 || !v2) break;
      if (Math.abs(v1.diff) < Math.abs(v2.diff)) hi = m2; else lo = m1;
    }
    addRoot((lo + hi) / 2, true);
  }
  if (tooManyRoots) return { points: [] as Point[], regions: [] as Point[][], warning: 'Too many intersections to mark safely; narrow the x-range.' };
  roots.sort((a, b) => a - b);
  const points = roots.flatMap(x => {
    const v = values(x);
    return v && v.a >= yMin && v.a <= yMax ? [{ x, y: v.a }] : [];
  });
  const regions: Point[][] = [];
  let skipped = false;
  for (let i = 1; i < roots.length; i++) {
    const upper: Point[] = [], lower: Point[] = [];
    let previous: ReturnType<typeof values>;
    let safe = true;
    for (let j = 0; j <= 256; j++) {
      const x = roots[i - 1] + (roots[i] - roots[i - 1]) * j / 256;
      const v = values(x);
      if (!v || (previous && (Math.abs(v.a - previous.a) > (yMax - yMin) * 0.6 || Math.abs(v.b - previous.b) > (yMax - yMin) * 0.6))) { safe = false; break; }
      upper.push({ x, y: v.a }); lower.push({ x, y: v.b }); previous = v;
    }
    if (safe) regions.push([...upper, ...lower.reverse()]);
    else skipped = true;
  }
  const warning = skipped ? 'Some regions could not be safely shaded.'
    : diagram.shadeBetween && regions.length === 0 ? 'No bounded region found in this window.'
    : diagram.showIntersections && points.length === 0 ? 'No intersections found in this window.' : undefined;
  return { points, regions, warning };
}
