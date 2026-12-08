import { Fragment } from 'react';
import type { Drawing } from '../../shared/drawing';
import { ticks, trim } from '../diagram-geometry';

type CoordinateCircleDiagram = Extract<Drawing, { type: 'coordinate-circle' }>;
import { circleAxisPoints } from './coordinate-circle-geometry';

/** Coordinate axes and circle share exactly the same scale, including when the axes are far away. */
export function CoordinateCircle({ diagram }: { diagram: CoordinateCircleDiagram }) {
  const [cx, cy] = diagram.center, r = diagram.radius;
  const minX = Math.min(cx - r, 0), maxX = Math.max(cx + r, 0);
  const minY = Math.min(cy - r, 0), maxY = Math.max(cy + r, 0);
  const width = maxX - minX, height = maxY - minY;
  const scale = Math.min(320 / width, 200 / height);
  const midX = (minX + maxX) / 2, midY = (minY + maxY) / 2;
  const x = (value: number) => 240 + (value - midX) * scale;
  const y = (value: number) => 152 - (value - midY) * scale;
  const left = x(minX) - 15, right = x(maxX) + 15, top = y(maxY) - 15, bottom = y(minY) + 15;
  const points = circleAxisPoints(diagram);
  const missingX = diagram.showXAxisIntersections && Math.abs(cy) > r;
  const missingY = diagram.showYAxisIntersections && Math.abs(cx) > r;
  return (
    <>
      <line className="plot-axis" x1={left} y1={y(0)} x2={right} y2={y(0)} />
      <line className="plot-axis" x1={x(0)} y1={top} x2={x(0)} y2={bottom} />
      {ticks(minX, maxX, 5).filter(value => value !== 0).map(value => (
        <Fragment key={`x${value}`}>
          <line className="plot-tick-mark" x1={x(value)} y1={y(0) - 3} x2={x(value)} y2={y(0) + 3} />
          <text className="plot-tick" x={x(value)} y={Math.min(bottom + 12, y(0) + 15)} textAnchor="middle">{trim(value, 4)}</text>
        </Fragment>
      ))}
      {ticks(minY, maxY, 5).filter(value => value !== 0).map(value => (
        <Fragment key={`y${value}`}>
          <line className="plot-tick-mark" x1={x(0) - 3} y1={y(value)} x2={x(0) + 3} y2={y(value)} />
          <text className="plot-tick" x={x(0) - 7} y={y(value) + 4} textAnchor="end">{trim(value, 4)}</text>
        </Fragment>
      ))}
      <text className="plot-tick" x={right + 5} y={y(0) + 4}>x</text>
      <text className="plot-tick" x={x(0) + 5} y={top - 5}>y</text>
      <circle className="coordinate-circle" cx={x(cx)} cy={y(cy)} r={r * scale} />
      <circle className="diagram-dot" cx={x(cx)} cy={y(cy)} r="3.5"><title>{`Center (${trim(cx, 6)}, ${trim(cy, 6)})`}</title></circle>
      <text className="coordinate-circle-label" x={x(cx) + (x(cx) > 340 ? -7 : 7)} y={y(cy) - 8} textAnchor={x(cx) > 340 ? 'end' : 'start'}>{`C (${trim(cx, 6)}, ${trim(cy, 6)})`}</text>
      {points.map((point, index) => (
        <g key={`${point.x},${point.y}`}>
          <circle className="plot-intersection" cx={x(point.x)} cy={y(point.y)} r="4"><title>{`Axis intersection approximately (${trim(point.x, 6)}, ${trim(point.y, 6)})`}</title></circle>
          <text className="coordinate-circle-label" x={x(point.x) + (x(point.x) > 340 ? -7 : 7)} y={Math.min(280, Math.max(16, y(point.y) + (index % 2 ? 15 : -9)))} textAnchor={x(point.x) > 340 ? 'end' : 'start'}>{`≈ (${trim(point.x, 4)}, ${trim(point.y, 4)})`}</text>
        </g>
      ))}
      {diagram.showCardinalPoints && ([
        { px: cx - r, py: cy, side: 'left' }, { px: cx + r, py: cy, side: 'right' },
        { px: cx, py: cy + r, side: 'top' }, { px: cx, py: cy - r, side: 'bottom' },
      ]).map(point => {
        const leftSide = point.side === 'left';
        const label = `(${trim(point.px, 6)}, ${trim(point.py, 6)})`;
        return <g key={point.side}><circle className="cardinal-point" cx={x(point.px)} cy={y(point.py)} r="4"><title>{`Cardinal point ${label}`}</title></circle>
          <text className="coordinate-circle-label" x={x(point.px) + (leftSide ? -7 : 7)} y={Math.min(280, Math.max(16, y(point.py) + (point.side === 'bottom' ? 16 : -8)))} textAnchor={leftSide ? 'end' : 'start'}>{label}</text></g>;
      })}
      <text className="diagram-derived" x="240" y="316" textAnchor="middle">{`Radius = ${trim(r, 6)}`}</text>
      {(missingX || missingY) && <text className="diagram-derived" x="240" y="292" textAnchor="middle">{`No intersection with the ${missingX && missingY ? 'x- or y-axis' : missingX ? 'x-axis' : 'y-axis'}.`}</text>}
    </>
  );
}
