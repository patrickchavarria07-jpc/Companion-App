import type { Drawing } from '../../shared/drawing';
import { ticks, trim } from '../diagram-geometry';
import { fitLabel } from '../diagram-labels';

/** Draw both original and mathematically reflected polygon with identical coordinate scales. */
export function PolygonReflection({ diagram }: { diagram: Extract<Drawing, { type: 'polygon-reflection' }> }) {
  const reflect = ([x, y]: [number, number]): [number, number] => {
    if (diagram.reflectionLine === 'x-axis') return [x, -y];
    if (diagram.reflectionLine === 'y-axis') return [-x, y];
    return diagram.reflectionLine === 'y=x' ? [y, x] : [-y, -x];
  };
  const reflected = diagram.polygon.map(reflect), all = [...diagram.polygon, ...reflected, [0, 0]];
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  const radius = Math.max(1, ...xs.map(Math.abs), ...ys.map(Math.abs)) * 1.15;
  const scale = 115 / radius, x = (v: number) => 240 + v * scale, y = (v: number) => 145 - v * scale;
  const path = (points: [number, number][]) => points.map(p => `${x(p[0])},${y(p[1])}`).join(' ');
  const ax = diagram.reflectionLine === 'y-axis';
  const ay = diagram.reflectionLine === 'x-axis';
  return <>
    <line className="plot-axis" x1={x(-radius)} y1={y(0)} x2={x(radius)} y2={y(0)} />
    <line className="plot-axis" x1={x(0)} y1={y(-radius)} x2={x(0)} y2={y(radius)} />
    {ticks(-radius, radius, 5).filter(value => value !== 0).map(value => <g key={value}>
      <text className="plot-tick" x={x(value)} y={y(0) + 14} textAnchor="middle">{trim(value, 4)}</text>
      <text className="plot-tick" x={x(0) - 5} y={y(value) + 4} textAnchor="end">{trim(value, 4)}</text>
    </g>)}
    <line className="plot-asymptote" x1={x(ax ? 0 : -radius)} y1={y(ay ? 0 : diagram.reflectionLine === 'y=x' ? -radius : radius)} x2={x(ax ? 0 : radius)} y2={y(ay ? 0 : diagram.reflectionLine === 'y=x' ? radius : -radius)} />
    <polygon className="reflection-original" points={path(diagram.polygon)} />
    <polygon className="reflection-copy" points={path(reflected)} />
    {[diagram.polygon, reflected].map((points, group) => points.map((point, index) => {
      const supplied = diagram.labels?.[index] ?? String.fromCharCode(65 + index);
      const name = supplied.replace(/\s*\([^)]*\)\s*$/, '');
      const label = `${name}${group ? "'" : ''} (${trim(point[0], 5)}, ${trim(point[1], 5)})`;
      const right = x(point[0]) > 240;
      return <g key={`${group}-${index}`}><circle className={group ? 'reflection-dot-copy' : 'diagram-dot'} cx={x(point[0])} cy={y(point[1])} r="3" /><text className="coordinate-circle-label" {...fitLabel(label, 22, 110)} x={x(point[0]) + (right ? 7 : -7)} y={y(point[1]) - 8} textAnchor={right ? 'start' : 'end'}>{label}</text></g>;
    }))}
    <text className="diagram-derived" x="240" y="294" textAnchor="middle">{`Dashed line: ${diagram.reflectionLine} · Original / reflected`}</text>
  </>;
}

export function LineChart({ diagram }: { diagram: Extract<Drawing, { type: 'line-chart' }> }) {
  const left = 65, right = 430, top = 28, bottom = 255;
  const values = diagram.series.flatMap(series => series.values);
  let low = Math.min(0, ...values), high = Math.max(0, ...values);
  if (high - low < 1e-9) high = low + 1;
  const span = high - low;
  if (low < 0) low -= span * 0.08;
  if (high > 0) high += span * 0.12;
  const x = (index: number) => diagram.categories.length === 1 ? (left + right) / 2 : left + index * (right - left) / (diagram.categories.length - 1);
  const y = (value: number) => bottom - (value - low) / (high - low) * (bottom - top);
  const highlight = diagram.highlightCategory === undefined ? -1 : diagram.categories.indexOf(diagram.highlightCategory);
  return <>
    {highlight >= 0 && <rect className="chart-highlight" x={Math.max(left, x(highlight) - 18)} y={top} width={Math.min(right, x(highlight) + 18) - Math.max(left, x(highlight) - 18)} height={bottom - top} />}
    {ticks(low, high, 5).map(value => <g key={value}><line className="plot-grid" x1={left} x2={right} y1={y(value)} y2={y(value)} /><text className="plot-tick" x={left - 8} y={y(value) + 4} textAnchor="end">{trim(value, 4)}</text></g>)}
    <line className="plot-axis" x1={left} y1={top} x2={left} y2={bottom} /><line className="plot-axis" x1={left} y1={y(0)} x2={right} y2={y(0)} />
    {diagram.series.map((series, i) => <g key={i}>
      <polyline className={`plot-line plot-line-${i}`} points={series.values.map((value, j) => `${x(j)},${y(value)}`).join(' ')} />
      {series.values.map((value, j) => <circle key={j} className={`line-chart-dot line-chart-dot-${i}`} cx={x(j)} cy={y(value)} r="4"><title>{`${series.label}, ${diagram.categories[j]}: ${value}`}</title></circle>)}
      <line className={`plot-legend-swatch plot-line-${i}`} x1="75" y1={291 + i * 19} x2="90" y2={291 + i * 19} /><text className="plot-legend" {...fitLabel(series.label, 40, 310)} x="98" y={295 + i * 19}>{series.label}</text>
    </g>)}
    {diagram.categories.map((category, i) => <text className="plot-tick" {...fitLabel(category, 24, Math.max(35, (right - left) / diagram.categories.length))} key={i} x={x(i)} y={bottom + 17} textAnchor="middle">{category}</text>)}
    <text className="plot-tick" x={left} y="17">{diagram.yLabel || 'Value'}</text>
  </>;
}
