import type { Drawing } from '../../shared/drawing';
import { nodeLines } from '../diagram-labels';

export const plotBox = { left: 62, right: 462, top: 26, bottom: 268 };
export const flowNode = { width: 236, height: 46, gap: 52, decisionHeight: 64 };

/** Includes room for axis labels and each legend entry. */
export function plotHeight(diagram: Extract<Drawing, { type: 'plot' }>): number {
  const legendLines = ((diagram.curves ?? []).length > 1 ? (diagram.curves ?? []).length : 0) + (diagram.asymptotes?.length ?? 0);
  return Math.max(340, plotBox.bottom + 92 + legendLines * 18 + (diagram.showIntersections || diagram.shadeBetween || diagram.shadeToAxis || diagram.extrema?.length || diagram.showIntercepts || diagram.asymptotes?.length || diagram.holes?.length ? 18 : 0));
}

type Flow = Extract<Drawing, { type: 'flowchart' }>;
type FlowNode = Flow['nodes'][number];

/** Wrap without compressing or discarding the text, including long unbroken words. */
export function flowLabelLines(node: FlowNode): string[] {
  const limit = node.shape === 'decision' ? 14 : 22;
  const lines: string[] = [];
  let remaining = node.label.trim();
  while (remaining) {
    const parts = nodeLines(remaining, limit);
    lines.push(parts[0]);
    remaining = parts[1] ?? '';
  }
  return lines.length ? lines : [''];
}

export function flowNodeHeight(node: FlowNode): number {
  const lines = flowLabelLines(node).length;
  if (node.shape === 'decision') return lines <= 2 ? flowNode.decisionHeight : Math.max(flowNode.decisionHeight, lines * 32 + 20);
  return Math.max(flowNode.height, lines * 16 + 14);
}

/** A horizontal row only fits if all labels and routing lanes remain readable. */
export function horizontalFlowchart(diagram: Flow): boolean {
  if (diagram.direction !== 'right' || diagram.nodes.length > 3 || diagram.edges.length > 10) return false;
  const boxWidth = Math.min(flowNode.width, 420 / diagram.nodes.length - 12);
  return diagram.nodes.every(node => {
    const lines = flowLabelLines(node);
    const usableWidth = boxWidth * (node.shape === 'decision' ? 0.55 : 0.85);
    return lines.length <= 2 && lines.every(line => Array.from(line).length * 7 <= usableWidth);
  });
}

export function flowchartHeight(diagram: Flow): number {
  if (horizontalFlowchart(diagram)) return 320;
  return Math.max(220, diagram.nodes.reduce((height, node) => height + Math.max(flowNode.height + flowNode.gap, flowNodeHeight(node) + 34), 80));
}
