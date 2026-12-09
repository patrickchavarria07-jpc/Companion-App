import { compileExpression } from '../../shared/expression';
import type { Drawing } from '../../shared/drawing';
import { plotAnnotations } from './plot-annotations';
import { expressionBranches, inBranch } from './plot-branches';

type Plot = Extract<Drawing, { type: 'plot' }>;
type Line = NonNullable<Plot['asymptotes']>[number];

/** Numerically locate strong, sign-changing poles. This deliberately cannot find every asymptote. */
function signChangingPoles(diagram: Plot): number[] {
  const branches = expressionBranches(diagram);
  if (!branches) return [];
  const curve = branches[0];
  const fn = compileExpression(curve.expression);
  if (!fn) return [];
  const [min, max] = diagram.xRange ?? [-5, 5];
  const from = min, to = max;
  if (to <= from) return [];
  const step = (to - from) / 512;
  const result: number[] = [];
  const f = (x: number) => fn.evaluate(x);
  for (let i = 0; i < 512 && result.length < 8; i++) {
    let left = from + i * step, right = from + (i + 1) * step;
    // An exact sample at an undefined pole must be bracketed, not silently discarded.
    if (!Number.isFinite(f(left)) && left > from) left -= step * 1e-4;
    if (!Number.isFinite(f(right)) && right < to) right += step * 1e-4;
    const a = f(left), b = f(right);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a * b >= 0 || Math.min(Math.abs(a), Math.abs(b)) < 2) continue;
    // Find a zero of 1/f, rather than a zero of f, then confirm rapid growth on both sides.
    let leftSign = Math.sign(a);
    for (let j = 0; j < 42; j++) {
      const mid = (left + right) / 2, value = f(mid);
      if (!Number.isFinite(value)) { left = mid; right = mid; break; }
      if (Math.sign(value) === leftSign) { left = mid; leftSign = Math.sign(value); } else right = mid;
    }
    const pole = (left + right) / 2;
    const h = step / 16;
    const valid = [-1, 1].every(direction => {
      if (!branches.some(branch => inBranch(branch, pole + direction * h) && inBranch(branch, pole + direction * h / 100))) return false;
      const far = f(pole + direction * h), near = f(pole + direction * h / 100);
      return Number.isFinite(far) && Number.isFinite(near) && Math.abs(near) > 100 && Math.abs(near) > 20 * Math.abs(far);
    });
    if (valid && !result.some(value => Math.abs(value - pole) < step)) result.push(Number(pole.toPrecision(12)));
  }
  return result;
}

/** Repair a common model output shape only when asymptotes were explicitly requested. */
export function prepareAsymptotePlot(input: Plot, horizontalRequested = false): Plot {
  if (input.showIntersections || input.shadeBetween || input.points) return input;
  let diagram = input;
  const curves = input.curves ?? [];
  if (curves.length === 2) {
    const labeled = curves.findIndex(curve => 'expression' in curve && /\basymptote\b/i.test(curve.label ?? ''));
    const other = curves[1 - labeled];
    const candidate = curves[labeled];
    if (labeled >= 0 && candidate && 'expression' in candidate && other && 'expression' in other && candidate.from === undefined && candidate.to === undefined) {
      const line = compileExpression(candidate.expression);
      if (line) {
        const intercept = line.evaluate(0), slope = line.evaluate(1) - intercept;
        const linear = [ -10, -2, 2, 10 ].every(x => Number.isFinite(line.evaluate(x)) && Math.abs(line.evaluate(x) - (slope * x + intercept)) < 1e-8 * Math.max(1, Math.abs(line.evaluate(x))));
        const option: Line = { type: 'linear', slope, intercept };
        const single: Plot = { ...input, curves: [other], asymptotes: [option] };
        const [min, max] = input.xRange ?? [-5, 5];
        if (linear && Number.isFinite(slope) && Number.isFinite(intercept) && plotAnnotations(single, min, max, -1, 1).asymptotes.length) {
          const existing = input.asymptotes ?? [];
          const duplicate = existing.some(item => item.type === 'linear' && Math.abs(item.slope - slope) < 1e-8 && Math.abs(item.intercept - intercept) < 1e-8);
          diagram = { ...input, curves: [other], asymptotes: duplicate ? existing : [...existing, option].slice(0, 8) };
        }
      }
    }
  }
  if (!expressionBranches(diagram)) return diagram;
  const lines = [...(diagram.asymptotes ?? [])];
  for (const x of signChangingPoles(diagram)) {
    if (lines.length >= 8) break;
    if (!lines.some(line => line.type === 'vertical' && Math.abs(line.x - x) < 1e-6 * Math.max(1, Math.abs(x)))) lines.push({ type: 'vertical', x });
  }
  if (horizontalRequested && lines.length < 8 && !lines.some(line => line.type === 'linear' && line.slope === 0 && line.intercept === 0)) {
    const zero: Line = { type: 'linear', slope: 0, intercept: 0 };
    const [min, max] = diagram.xRange ?? [-5, 5];
    if (plotAnnotations({ ...diagram, asymptotes: [zero], showIntercepts: false, holes: [] }, min, max, -1, 1).asymptotes.length) lines.push(zero);
  }
  return { ...diagram, asymptotes: lines };
}
