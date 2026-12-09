import { fitLabel } from '../diagram-labels';
import { flowLabelLines, type flowchartLayout } from './drawing-layout';

type Layout = ReturnType<typeof flowchartLayout>;

/** Render precomputed graph layout without changing graph semantics. */
export function Flowchart({ layout }: { layout: Layout }) {
  return <>
    {layout.edges.map(({ edge, points, labelX, labelY }, index) => {
      if (points.length < 2) return null;
      const end = points[points.length - 1], prior = points[points.length - 2];
      const dx = end.x - prior.x, dy = end.y - prior.y, n = Math.hypot(dx, dy) || 1;
      const ux = dx / n, uy = dy / n;
      const arrow = `M ${end.x - 9 * ux - 4 * uy} ${end.y - 9 * uy + 4 * ux} L ${end.x} ${end.y} L ${end.x - 9 * ux + 4 * uy} ${end.y - 9 * uy - 4 * ux}`;
      return <g key={index}>
        <path d={points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ')} />
        <path className="diagram-arrow" d={arrow} />
        {edge.label && labelX !== undefined && labelY !== undefined && <text className="flow-edge-label" {...fitLabel(edge.label, 18, 130)} textAnchor="middle" x={labelX} y={labelY + 4}>{edge.label}</text>}
      </g>;
    })}
    {layout.nodes.map(({ node, x, y, width, height }) => {
      const lines = flowLabelLines(node);
      return <g key={node.id}>
        {node.shape === 'decision'
          ? <polygon className="flow-node flow-decision" points={`${x},${y - height / 2} ${x + width / 2},${y} ${x},${y + height / 2} ${x - width / 2},${y}`} />
          : <rect className="flow-node" x={x - width / 2} y={y - height / 2} width={width} height={height} rx="10" />}
        <text className="flow-node-label" textAnchor="middle">{lines.map((line, i) => <tspan key={i} x={x} y={y + (i - (lines.length - 1) / 2) * 16 + 4}>{line}</tspan>)}</text>
      </g>;
    })}
  </>;
}
