import { fitLabel } from '../diagram-labels';
import { flowLabelLines, type flowchartLayout } from './drawing-layout';

type Layout = ReturnType<typeof flowchartLayout>;
type Node = Layout['nodes'][number]['node'];

function NodeShape({ node, x, y, width, height }: { node: Node; x: number; y: number; width: number; height: number }) {
  const left = x - width / 2, right = x + width / 2, top = y - height / 2, bottom = y + height / 2;
  const shape = node.shape ?? 'process';
  if (shape === 'decision') return <polygon className="flow-node flow-decision" points={`${x},${top} ${right},${y} ${x},${bottom} ${left},${y}`} />;
  if (shape === 'terminator') return <rect className="flow-node flow-terminator" x={left} y={top} width={width} height={height} rx={height / 2} />;
  if (shape === 'input-output') return <polygon className="flow-node flow-input-output" points={`${left + 18},${top} ${right},${top} ${right - 18},${bottom} ${left},${bottom}`} />;
  if (shape === 'database') return <g className="flow-database">
    <path className="flow-node" d={`M ${left} ${top + 8} C ${left} ${top - 8}, ${right} ${top - 8}, ${right} ${top + 8} L ${right} ${bottom - 8} C ${right} ${bottom + 8}, ${left} ${bottom + 8}, ${left} ${bottom - 8} Z`} />
    <ellipse className="flow-node flow-database-top" cx={x} cy={top + 8} rx={width / 2} ry="8" />
  </g>;
  if (shape === 'subroutine') return <g className="flow-subroutine">
    <rect className="flow-node" x={left} y={top} width={width} height={height} rx="2" />
    <path className="flow-node-detail" d={`M ${left + 10} ${top} L ${left + 10} ${bottom} M ${right - 10} ${top} L ${right - 10} ${bottom}`} />
  </g>;
  if (shape === 'document') return <path className="flow-node flow-document" d={`M ${left} ${top} L ${right} ${top} L ${right} ${bottom - 8} Q ${x + width / 4} ${bottom + 5}, ${x} ${bottom - 8} Q ${left + width / 4} ${bottom - 21}, ${left} ${bottom - 8} Z`} />;
  return <rect className="flow-node" x={left} y={top} width={width} height={height} rx="10" />;
}

/** Render precomputed graph layout without changing graph semantics. */
export function Flowchart({ layout }: { layout: Layout }) {
  return <>
    {layout.lanes.map(({ lane, x, y, width, height }) => <g key={lane.id} className="flow-lane-group">
      <rect className="flow-lane" x={x - width / 2} y={y - height / 2} width={width} height={height} rx="8" />
      <text className="flow-lane-label" x={x - width / 2 + 12} y={y - height / 2 + 20}>{lane.label}</text>
    </g>)}
    {layout.edges.map(({ edge, points, labelX, labelY }, index) => {
      if (points.length < 2) return null;
      const end = points[points.length - 1], prior = points[points.length - 2];
      const dx = end.x - prior.x, dy = end.y - prior.y, n = Math.hypot(dx, dy) || 1;
      const ux = dx / n, uy = dy / n;
      const arrow = `M ${end.x - 9 * ux - 4 * uy} ${end.y - 9 * uy + 4 * ux} L ${end.x} ${end.y} L ${end.x - 9 * ux + 4 * uy} ${end.y - 9 * uy - 4 * ux}`;
      return <g key={index}>
        <path className="flow-edge" d={points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ')} />
        <path className="diagram-arrow" d={arrow} />
        {edge.label && labelX !== undefined && labelY !== undefined && <text className="flow-edge-label" {...fitLabel(edge.label, 18, 130)} textAnchor="middle" x={labelX} y={labelY + 4}>{edge.label}</text>}
      </g>;
    })}
    {layout.nodes.map(({ node, x, y, width, height }) => {
      const lines = flowLabelLines(node);
      return <g key={node.id}>
        <NodeShape node={node} x={x} y={y} width={width} height={height} />
        <text className="flow-node-label" textAnchor="middle">{lines.map((line, i) => <tspan key={i} x={x} y={y + (i - (lines.length - 1) / 2) * 16 + 4}>{line}</tspan>)}</text>
      </g>;
    })}
  </>;
}
