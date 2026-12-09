import type { Drawing } from '../../shared/drawing';

type Plot = Extract<Drawing, { type: 'plot' }>;
export type ExpressionCurve = Extract<NonNullable<Plot['curves']>[number], { expression: string }>;

/** Only identical expression strings are grouped; no heuristic algebraic equivalence. */
export function expressionBranches(diagram: Plot): ExpressionCurve[] | undefined {
  const curves = diagram.curves;
  if (!curves?.length || curves.some(curve => !('expression' in curve))) return undefined;
  const branches = curves as ExpressionCurve[];
  return branches.every(curve => curve.expression.trim() === branches[0].expression.trim()) ? branches : undefined;
}

export function inBranch(curve: ExpressionCurve, x: number): boolean {
  if (curve.from !== undefined && (x < curve.from || (x === curve.from && curve.fromClosed === false))) return false;
  if (curve.to !== undefined && (x > curve.to || (x === curve.to && curve.toClosed === false))) return false;
  return true;
}

/** Multiple copies of one expression share a visual color and legend entry. */
export function curveGroups(diagram: Plot) {
  const groups: { name: string; index: number }[] = [], indices: number[] = [];
  const expressions = new Map<string, number>();
  (diagram.curves ?? []).forEach((curve, index) => {
    const key = 'expression' in curve ? JSON.stringify([curve.expression.trim(), curve.label?.trim() ?? '']) : undefined;
    let group = key === undefined ? undefined : expressions.get(key);
    if (group === undefined) {
      group = groups.length;
      if (key !== undefined) expressions.set(key, group);
      groups.push({ index, name: 'expression' in curve ? (curve.label || `y = ${curve.expression.trim()}`) : `${curve.points.length} sampled points` });
    }
    indices.push(group);
  });
  return { groups, indices };
}
