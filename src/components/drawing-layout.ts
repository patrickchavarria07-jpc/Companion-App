import type { Drawing } from '../../shared/drawing';

export const plotBox = { left: 62, right: 462, top: 26, bottom: 268 };
export const flowNode = { width: 236, height: 46, gap: 52, decisionHeight: 64 };

/** Includes room for axis labels and each legend entry. */
export function plotHeight(diagram: Extract<Drawing, { type: 'plot' }>): number {
  const legendLines = ((diagram.curves ?? []).length > 1 ? (diagram.curves ?? []).length : 0) + (diagram.asymptotes?.length ?? 0);
  return Math.max(340, plotBox.bottom + 92 + legendLines * 18 + (diagram.showIntersections || diagram.shadeBetween || diagram.shadeToAxis || diagram.extrema?.length || diagram.showIntercepts || diagram.asymptotes?.length || diagram.holes?.length ? 18 : 0));
}

export function flowchartHeight(diagram: Extract<Drawing, { type: 'flowchart' }>): number {
  if (diagram.direction === 'right') return 320;
  return Math.max(220, diagram.nodes.length * (flowNode.height + flowNode.gap) + 80);
}
