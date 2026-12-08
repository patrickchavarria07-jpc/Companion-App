import type { Drawing } from '../../shared/drawing';
import { ticks, trim } from '../diagram-geometry';
import { fitLabel } from '../diagram-labels';

export function TriangleIncircle({ diagram }: { diagram: Extract<Drawing, { type: 'triangle-incircle' }> }) {
  const [a, b, c] = diagram.vertices;
  const length = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const la = length(b, c), lb = length(a, c), lc = length(a, b), perimeter = la + lb + lc;
  const center = [(la * a[0] + lb * b[0] + lc * c[0]) / perimeter, (la * a[1] + lb * b[1] + lc * c[1]) / perimeter];
  const twiceArea = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const radius = twiceArea / perimeter;
  const xs = diagram.vertices.map(p => p[0]), ys = diagram.vertices.map(p => p[1]);
  const minX = Math.min(...xs, 0), maxX = Math.max(...xs, 0), minY = Math.min(...ys, 0), maxY = Math.max(...ys, 0);
  const scale = Math.min(320 / (maxX - minX), 200 / (maxY - minY));
  const x = (v: number) => 240 + (v - (minX + maxX) / 2) * scale;
  const y = (v: number) => 150 - (v - (minY + maxY) / 2) * scale;
  const [cx, cy] = [x(center[0]), y(center[1])], r = radius * scale;
  const polygon = diagram.vertices.map(p => `${x(p[0])},${y(p[1])}`).join(' ');
  const path = `M ${x(a[0])} ${y(a[1])} L ${x(b[0])} ${y(b[1])} L ${x(c[0])} ${y(c[1])} Z M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0 Z`;
  return <>
    <line className="plot-axis" x1={x(minX) - 20} x2={x(maxX) + 20} y1={y(0)} y2={y(0)} />
    <line className="plot-axis" x1={x(0)} x2={x(0)} y1={y(maxY) - 20} y2={y(minY) + 20} />
    <text className="plot-tick" x={x(maxX) + 25} y={y(0) + 4}>x</text><text className="plot-tick" x={x(0) + 5} y={y(maxY) - 22}>y</text>
    {diagram.shade && <path className="inscribed-shade" fillRule="evenodd" d={path} />}
    <polygon className="triangle-outline" points={polygon} />
    <circle className="triangle-incircle" cx={cx} cy={cy} r={r} />
    {diagram.vertices.map((p, i) => <g key={i}><circle className="diagram-dot" cx={x(p[0])} cy={y(p[1])} r="3" /><text className="coordinate-circle-label" x={x(p[0]) + (x(p[0]) > 320 ? -8 : 8)} y={y(p[1]) + (y(p[1]) > 160 ? 17 : -8)} textAnchor={x(p[0]) > 320 ? 'end' : 'start'}>{`${(diagram.labels?.[i] ?? String.fromCharCode(65 + i)).replace(/\s*\([^)]*\)\s*$/, '') || String.fromCharCode(65 + i)} (${trim(p[0], 5)}, ${trim(p[1], 5)})`}</text></g>)}
    <text className="diagram-derived" x="240" y="312" textAnchor="middle">{`Inradius ≈ ${trim(radius, 5)} · incenter ≈ (${trim(center[0], 5)}, ${trim(center[1], 5)})`}</text>
  </>;
}

export function CylinderSection({ diagram }: { diagram: Extract<Drawing, { type: 'cylinder-section' }> }) {
  const width = 2 * diagram.radius, height = diagram.height;
  const scale = Math.min(280 / width, 205 / height);
  const w = width * scale, h = height * scale, left = 240 - w / 2, top = 145 - h / 2;
  return <>
    <line className="plot-axis" x1={left - 15} y1={top + h} x2={left + w + 22} y2={top + h} />
    <line className="plot-axis" x1={left} y1={top + h + 15} x2={left} y2={top - 22} />
    <text className="plot-tick" x={left + w + 25} y={top + h + 4}>x</text>
    <text className="plot-tick" x={left + 5} y={top - 25}>y</text>
    <rect className="triangle-outline" x={left} y={top} width={w} height={h} />
    <line className="cylinder-diagonal" x1={left} y1={top} x2={left + w} y2={top + h} />
    <text x="240" y={top + h + 25} textAnchor="middle">{`Diameter = ${trim(width, 6)}`}</text>
    <text className="diagram-derived" x="240" y="304" textAnchor="middle">{`Height = ${trim(height, 6)} · axial side view`}</text>
    <text className="plot-tick" x={left - 10} y={top - 8} textAnchor="end">{`(0, ${trim(height, 5)})`}</text>
    <text className="plot-tick" x={left + w + 8} y={top + h + 5}>{`(${trim(width, 5)}, 0)`}</text>
  </>;
}

export function BarChart({ diagram }: { diagram: Extract<Drawing, { type: 'bar-chart' }> }) {
  const max = Math.max(1, ...diagram.series.flatMap(series => series.values));
  const yMax = max * 1.15, left = 65, top = 28, bottom = 258, width = 365;
  const y = (value: number) => bottom - value / yMax * (bottom - top);
  const group = width / diagram.categories.length;
  const barWidth = Math.min(28, group * 0.72 / diagram.series.length);
  return <>
    {ticks(0, yMax, 5).map(value => <g key={value}><line className="plot-grid" x1={left} x2={left + width} y1={y(value)} y2={y(value)} /><text className="plot-tick" x={left - 8} y={y(value) + 4} textAnchor="end">{trim(value, 4)}</text></g>)}
    <line className="plot-axis" x1={left} y1={top} x2={left} y2={bottom} /><line className="plot-axis" x1={left} y1={bottom} x2={left + width} y2={bottom} />
    {diagram.categories.map((category, i) => <g key={i}>
      {diagram.series.map((series, j) => { const value = series.values[i], px = left + group * (i + 0.5) + (j - diagram.series.length / 2) * barWidth; return <g key={j}>
        <rect className={`chart-bar chart-bar-${j}`} x={px} y={y(value)} width={barWidth - 2} height={bottom - y(value)}><title>{`${series.label}, ${category}: ${value}`}</title></rect>
        <text className="chart-value" x={px + (barWidth - 2) / 2} y={y(value) - 5} textAnchor="middle">{trim(value, 4)}</text>
      </g>; })}
      <text className="plot-tick" {...fitLabel(category, 24, Math.max(24, group - 4))} x={left + group * (i + 0.5)} y={bottom + 17} textAnchor="middle">{category}</text>
    </g>)}
    <text className="plot-tick" x={left} y="17">{diagram.yLabel || 'Value'}</text>
    {diagram.series.map((series, i) => <g key={i}><rect className={`chart-bar chart-bar-${i}`} x="75" y={290 + i * 19} width="14" height="10" /><text className="plot-legend" {...fitLabel(series.label, 40, 320)} x="96" y={299 + i * 19}>{series.label}</text></g>)}
  </>;
}
