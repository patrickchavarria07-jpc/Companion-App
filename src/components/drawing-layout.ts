import dagre from '@dagrejs/dagre';
import type { Drawing } from '../../shared/drawing';
import { nodeLines } from '../diagram-labels';
import { curveGroups } from './plot-branches';

export const plotBox = { left: 62, right: 462, top: 26, bottom: 268 };
export const flowNode = { width: 236, height: 46, decisionHeight: 64 };

/** Includes room for axis labels and each legend entry. */
export function plotHeight(diagram: Extract<Drawing, { type: 'plot' }>): number {
  const legendLines = ((diagram.curves ?? []).length > 1 ? curveGroups(diagram).groups.length : 0) + (diagram.asymptotes?.length ?? 0);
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
  if (diagram.direction !== 'right' || diagram.nodes.length > 3 || diagram.edges.length > 10 || (diagram.lanes?.length ?? 0) > 0) return false;
  const boxWidth = Math.min(flowNode.width, 420 / diagram.nodes.length - 12);
  return diagram.nodes.every(node => {
    const lines = flowLabelLines(node);
    const usableWidth = boxWidth * (node.shape === 'decision' ? 0.55 : 0.85);
    return lines.length <= 2 && lines.every(line => Array.from(line).length * 7 <= usableWidth);
  });
}

export function flowchartHeight(diagram: Flow): number {
  return flowchartLayout(diagram).height;
}

/** Dagre computes positions and edge routes; the renderer only paints these primitives. */
export function flowchartLayout(diagram: Flow) {
  const graph = new dagre.graphlib.Graph({ multigraph: true, compound: true });
  const horizontal = horizontalFlowchart(diagram);
  graph.setGraph({ rankdir: horizontal ? 'LR' : 'TB', nodesep: 60, ranksep: 72, edgesep: 24, marginx: 40, marginy: 40 });
  graph.setDefaultEdgeLabel(() => ({}));
  const width = horizontal ? Math.min(flowNode.width, (400 - 72 * (diagram.nodes.length - 1)) / diagram.nodes.length) : flowNode.width;
  diagram.nodes.forEach(node => graph.setNode(node.id, { width, height: flowNodeHeight(node) }));
  const laneKeys = new Map((diagram.lanes ?? []).map(lane => [lane.id, `lane:${lane.id}`] as const));
  // Dagre leaves empty compound clusters without dimensions. Give every declared lane a real
  // minimum box so an empty swimlane still has finite, visible geometry and affects the canvas.
  for (const lane of diagram.lanes ?? []) graph.setNode(laneKeys.get(lane.id)!, {
    isCluster: true, width: flowNode.width + 48, height: flowNode.height + 48,
  });
  diagram.nodes.forEach(node => {
    if (node.lane) graph.setParent(node.id, laneKeys.get(node.lane)!);
  });
  diagram.edges.forEach((edge, i) => graph.setEdge(edge.from, edge.to, { width: edge.label ? Math.min(130, edge.label.length * 7 + 10) : 0, height: edge.label ? 18 : 0 }, String(i)));
  dagre.layout(graph);
  const metrics = graph.graph();
  const canvasWidth = Math.max(480, Math.ceil(metrics.width));
  const canvasHeight = Math.max(horizontal ? 320 : 220, Math.ceil(metrics.height));
  const offsetX = (canvasWidth - metrics.width) / 2;
  const offsetY = horizontal ? (canvasHeight - metrics.height) / 2 : 0;
  const nodes = diagram.nodes.map(node => {
    const box = graph.node(node.id);
    return { node, x: box.x + offsetX, y: box.y + offsetY, width: box.width, height: box.height };
  });
  const edges = diagram.edges.map((edge, i) => {
    const item = graph.edge({ v: edge.from, w: edge.to, name: String(i) });
    const points: { x: number; y: number }[] = item.points.map((p: { x: number; y: number }) => ({ x: p.x + offsetX, y: p.y + offsetY }));
    // Dagre routes to rectangular bounds; adjust endpoints onto decision diamonds.
    const adjust = (id: string, end: number, neighbor: number) => {
      const box = nodes.find(item => item.node.id === id);
      if (!box || box.node.shape !== 'decision' || !points[neighbor]) return;
      const dx = points[neighbor].x - box.x, dy = points[neighbor].y - box.y;
      const divisor = Math.abs(dx) / (box.width / 2) + Math.abs(dy) / (box.height / 2);
      if (divisor) points[end] = { x: box.x + dx / divisor, y: box.y + dy / divisor };
    };
    adjust(edge.from, 0, 1);
    adjust(edge.to, points.length - 1, points.length - 2);
    return { edge, points, labelX: item.x === undefined ? undefined : item.x + offsetX, labelY: item.y === undefined ? undefined : item.y + offsetY };
  });
  const lanes = (diagram.lanes ?? []).map((lane, index) => {
    const box = graph.node(laneKeys.get(lane.id)!);
    // Keep a defensive finite fallback for Dagre versions that omit empty-cluster metrics.
    const width = Number.isFinite(box?.width) && box.width > 0 ? box.width : flowNode.width + 48;
    const height = Number.isFinite(box?.height) && box.height > 0 ? box.height : flowNode.height + 48;
    const x = Number.isFinite(box?.x) ? box.x : 40 + width / 2 + index * (width + 24);
    const y = Number.isFinite(box?.y) ? box.y : 40 + height / 2;
    return { lane, x: x + offsetX, y: y + offsetY, width, height };
  });
  return { width: canvasWidth, height: canvasHeight, nodes, edges, lanes };
}

type Structured = Extract<Drawing, { type: 'mind-map' | 'state-machine' }>;

/** Reserve enough vertical room for every wrapped line, including long unbroken labels. */
export function structuredNodeHeight(label: string, final = false): number {
  const lines = flowLabelLines({ id: 'label', label }).length;
  return Math.max(final ? 62 : 52, lines * 16 + 14);
}

/** App-owned hierarchical layout for mind maps/trees and state machines. */
export function structuredLayout(diagram: Structured) {
  const graph = new dagre.graphlib.Graph({ multigraph: true });
  const horizontal = diagram.type === 'mind-map' && diagram.direction !== 'down';
  const state = diagram.type === 'state-machine';
  const root = diagram.type === 'mind-map' ? diagram.root ?? diagram.nodes[0].id : diagram.initial;
  graph.setGraph({ rankdir: horizontal ? 'LR' : 'TB', nodesep: 54, ranksep: 76, edgesep: 20, marginx: state ? 76 : 36, marginy: 36 });
  graph.setDefaultEdgeLabel(() => ({}));
  const edges = state ? diagram.transitions : diagram.edges;
  const nodes = 'nodes' in diagram ? diagram.nodes : diagram.states;
  nodes.forEach(node => {
    const final = 'kind' in node && (node.kind === 'final' || (diagram.type === 'state-machine' && node.id === diagram.final));
    graph.setNode(node.id, { width: state ? 190 : 176, height: structuredNodeHeight(node.label, final) });
  });
  edges.forEach((edge, index) => graph.setEdge(edge.from, edge.to, { width: edge.label ? Math.min(150, edge.label.length * 7 + 12) : 0, height: 18 }, String(index)));
  // A root node is useful even when the supplied edge list is incomplete; do not invent an edge.
  if (!graph.node(root)) graph.setNode(root, { width: state ? 190 : 176, height: 52 });
  dagre.layout(graph);
  const metrics = graph.graph();
  const width = Math.max(480, Math.ceil(metrics.width));
  const height = Math.max(horizontal ? 300 : 220, Math.ceil(metrics.height));
  const offsetX = (width - metrics.width) / 2, offsetY = (height - metrics.height) / 2;
  const positioned = nodes.map(node => {
    const box = graph.node(node.id);
    return { node, x: box.x + offsetX, y: box.y + offsetY, width: box.width, height: box.height };
  });
  const positionedEdges = edges.map((edge, index) => {
    const item = graph.edge({ v: edge.from, w: edge.to, name: String(index) });
    const points = item.points.map((point: { x: number; y: number }) => ({ x: point.x + offsetX, y: point.y + offsetY }));
    return { edge, points, labelX: item.x === undefined ? undefined : item.x + offsetX, labelY: item.y === undefined ? undefined : item.y + offsetY };
  });
  return { width, height, nodes: positioned, edges: positionedEdges, root, horizontal };
}
