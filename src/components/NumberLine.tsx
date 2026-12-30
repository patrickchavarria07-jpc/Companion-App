import type { Drawing } from '../../shared/drawing';
import { ticks, trim } from '../diagram-geometry';
import { fitLabel } from '../diagram-labels';

type NumberLineDiagram = Extract<Drawing, { type: 'number-line' }>;

/** A one-dimensional solution set with explicit open and closed endpoints. */
export function NumberLine({ diagram }: { diagram: NumberLineDiagram }) {
  const [min, max] = diagram.range ?? [-10, 10], left = 55, right = 425, y = 130;
  const x = (value: number) => left + (value - min) / (max - min) * (right - left);
  const intervals = diagram.intervals ?? [], points = diagram.points ?? [];
  return <>
    <line className="number-line-track" x1={left - 12} x2={right + 12} y1={y} y2={y} />
    <path className="number-line-arrow" d={`M ${left - 12} ${y} l 10 -6 M ${left - 12} ${y} l 10 6 M ${right + 12} ${y} l -10 -6 M ${right + 12} ${y} l -10 6`} />
    {ticks(min, max, 6).map(value => <g key={value}>
      <line className="plot-tick-mark" x1={x(value)} x2={x(value)} y1={y - 7} y2={y + 7} />
      <text className="plot-tick" x={x(value)} y={y + 27} textAnchor="middle">{trim(value, 4)}</text>
    </g>)}
    {intervals.map((interval, index) => {
      const from = Math.max(min, interval.from ?? min), to = Math.min(max, interval.to ?? max);
      if (!(to >= from)) return null;
      const labelX = x((from + to) / 2), labelY = y - 25 - (index % 2) * 20;
      return <g key={index}>
        <line className="number-line-interval" x1={x(from)} x2={x(to)} y1={y} y2={y} />
        {interval.from !== undefined && interval.from >= min && interval.from <= max && <circle className={interval.fromClosed ? 'number-line-endpoint-closed' : 'number-line-endpoint-open'} cx={x(interval.from)} cy={y} r={interval.fromClosed ? 4 : 6}><title>{`${interval.fromClosed ? 'Included' : 'Excluded'} endpoint ${trim(interval.from, 5)}`}</title></circle>}
        {interval.to !== undefined && interval.to >= min && interval.to <= max && <circle className={interval.toClosed ? 'number-line-endpoint-closed' : 'number-line-endpoint-open'} cx={x(interval.to)} cy={y} r={interval.toClosed ? 4 : 6}><title>{`${interval.toClosed ? 'Included' : 'Excluded'} endpoint ${trim(interval.to, 5)}`}</title></circle>}
        {interval.label && <text className="number-line-label" {...fitLabel(interval.label, 24, 130)} x={labelX} y={labelY} textAnchor="middle">{interval.label}</text>}
      </g>;
    })}
    {points.map((point, index) => point >= min && point <= max && <g key={index}>
      <circle className="number-line-point" cx={x(point)} cy={y} r="5"><title>{`Solution point ${trim(point, 5)}`}</title></circle>
      <text className="number-line-label" x={x(point)} y={y + 49} textAnchor="middle">{trim(point, 4)}</text>
    </g>)}
    <text className="plot-tick" x={(left + right) / 2} y={y + 76} textAnchor="middle">{diagram.xLabel || 'x'}</text>
  </>;
}
