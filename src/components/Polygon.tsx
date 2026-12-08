import type { Drawing } from '../../shared/drawing';
import { fitLabel } from '../diagram-labels';

/** Draw coordinate pairs with the same scale on both axes and mathematical y increasing upward. */
export function Polygon({ diagram }: { diagram: Extract<Drawing, { type: 'polygon' }> }) {
  const xs = diagram.vertices.map(([x]) => x);
  const ys = diagram.vertices.map(([, y]) => y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min(320 / (maxX - minX), 200 / (maxY - minY));
  const centreX = (minX + maxX) / 2, centreY = (minY + maxY) / 2;
  const projected = diagram.vertices.map(([x, y]) => ({ x: 240 + (x - centreX) * scale, y: 165 - (y - centreY) * scale }));
  return (
    <>
      <polygon className="triangle-outline" points={projected.map(({ x, y }) => `${x},${y}`).join(' ')} />
      {projected.map(({ x, y }, i) => {
        const label = diagram.labels?.[i] ?? `(${diagram.vertices[i].join(', ')})`;
        const above = y <= 165;
        return (
          <g key={i}>
            <circle cx={x} cy={y} r={3} />
            <text {...fitLabel(label, 12, 140)} x={x} y={y + (above ? -12 : 20)} textAnchor="middle">{label}</text>
          </g>
        );
      })}
    </>
  );
}
