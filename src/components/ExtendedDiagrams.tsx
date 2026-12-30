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

type BarChartDiagram = Extract<Drawing, { type: 'bar-chart' }>;

function chartDomain(values: number[]): [number, number] {
  let low = Math.min(0, ...values), high = Math.max(0, ...values);
  if (high - low < 1e-9) high = low + 1;
  const span = high - low;
  if (low < 0) low -= span * 0.08;
  if (high > 0) high += span * 0.12;
  return [low, high];
}

/** Grouped, stacked, signed, vertical and horizontal bars all share one zero-based domain. */
export function BarChart({ diagram }: { diagram: BarChartDiagram }) {
  const horizontal = diagram.orientation === 'horizontal';
  const stacked = diagram.stacked === true;
  const totals = diagram.categories.map((_, index) => ({
    positive: diagram.series.reduce((sum, series) => sum + Math.max(0, series.values[index]), 0),
    negative: diagram.series.reduce((sum, series) => sum + Math.min(0, series.values[index]), 0),
  }));
  const values = stacked ? totals.flatMap(total => [total.positive, total.negative]) : diagram.series.flatMap(series => series.values);
  const [low, high] = chartDomain(values);
  const left = horizontal ? 112 : 65, right = 430, top = 28;
  const bottom = horizontal ? top + diagram.categories.length * 34 : 258;
  const value = (input: number) => horizontal ? left + (input - low) / (high - low) * (right - left) : bottom - (input - low) / (high - low) * (bottom - top);
  const zero = value(0);
  const categoryCount = diagram.categories.length, seriesCount = diagram.series.length;
  const group = horizontal ? 34 : (right - left) / categoryCount;
  const barWidth = horizontal ? Math.min(24, group * 0.68 / (stacked ? 1 : seriesCount)) : Math.min(stacked ? 42 : 28, (right - left) / categoryCount * 0.72 / (stacked ? 1 : seriesCount));
  const legendTop = horizontal ? bottom + 50 : 290;
  const grid = horizontal
    ? ticks(low, high, 5).map(tick => <g key={tick}><line className="plot-grid" x1={value(tick)} x2={value(tick)} y1={top} y2={bottom} /><text className="plot-tick" x={value(tick)} y={bottom + 17} textAnchor="middle">{trim(tick, 4)}</text></g>)
    : ticks(low, high, 5).map(tick => <g key={tick}><line className="plot-grid" x1={left} x2={right} y1={value(tick)} y2={value(tick)} /><text className="plot-tick" x={left - 8} y={value(tick) + 4} textAnchor="end">{trim(tick, 4)}</text></g>);
  return <>
    {grid}
    {horizontal ? <>
      <line className="plot-axis" x1={zero} x2={zero} y1={top} y2={bottom} />
      <line className="plot-axis" x1={left} x2={right} y1={bottom} y2={bottom} />
    </> : <>
      <line className="plot-axis" x1={left} x2={left} y1={top} y2={bottom} />
      <line className="plot-axis" x1={left} x2={right} y1={zero} y2={zero} />
    </>}
    {diagram.categories.map((category, index) => {
      let positiveBase = 0, negativeBase = 0;
      return <g key={index}>
        {diagram.series.map((series, seriesIndex) => {
          const input = series.values[index];
          let start = 0, end = input;
          if (stacked) {
            if (input >= 0) { start = positiveBase; end = positiveBase + input; positiveBase = end; }
            else { start = negativeBase; end = negativeBase + input; negativeBase = end; }
          }
          const a = value(start), b = value(end);
          const thickness = Math.max(1, barWidth - 2);
          const x = horizontal ? Math.min(a, b) : left + group * (index + 0.5) + (stacked ? 0 : (seriesIndex - (seriesCount - 1) / 2) * barWidth) - thickness / 2;
          const y = horizontal ? top + group * (index + 0.5) - thickness / 2 + (stacked ? 0 : (seriesIndex - (seriesCount - 1) / 2) * barWidth) : Math.min(a, b);
          const width = horizontal ? Math.abs(b - a) : thickness;
          const height = horizontal ? thickness : Math.abs(b - a);
          const labelX = horizontal ? (input >= 0 ? Math.max(a, b) + 5 : Math.min(a, b) - 5) : x + thickness / 2;
          const labelY = horizontal ? y + thickness / 2 + 3 : (input >= 0 ? Math.min(a, b) - 5 : Math.max(a, b) + 13);
          const showValue = !stacked || Math.abs(b - a) >= 12;
          return <g key={seriesIndex}>
            <rect className={`chart-bar chart-bar-${seriesIndex}`} x={x} y={y} width={width} height={height}><title>{`${series.label}, ${category}: ${input}`}</title></rect>
            {showValue && <text className="chart-value" x={labelX} y={labelY} textAnchor={horizontal ? (input >= 0 ? 'start' : 'end') : 'middle'}>{trim(input, 4)}</text>}
          </g>;
        })}
        <text className="plot-tick" {...fitLabel(category, 24, horizontal ? 94 : Math.max(24, group - 4))} x={horizontal ? left - 8 : left + group * (index + 0.5)} y={horizontal ? top + group * (index + 0.5) + 4 : bottom + 17} textAnchor={horizontal ? 'end' : 'middle'}>{category}</text>
      </g>;
    })}
    <text className="plot-tick" x={left} y="17">{diagram.yLabel || 'Value'}</text>
    {diagram.series.map((series, index) => <g key={index}>
      <rect className={`chart-bar chart-bar-${index}`} x="75" y={legendTop + index * 19} width="14" height="10" />
      <text className="plot-legend" {...fitLabel(series.label, 40, 320)} x="96" y={legendTop + 9 + index * 19}>{series.label}</text>
    </g>)}
  </>;
}

type PieChartDiagram = Extract<Drawing, { type: 'pie-chart' }>;

/** App-computed wedge geometry; model data never becomes an SVG path. */
export function PieChart({ diagram }: { diagram: PieChartDiagram }) {
  const total = diagram.slices.reduce((sum, slice) => sum + slice.value, 0);
  const cx = 155, cy = 145, radius = 105, inner = diagram.donut ? 58 : 0;
  const point = (angle: number, r: number) => ({ x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) });
  const percent = (value: number) => value / total * 100;
  let angle = -Math.PI / 2;
  const wedges = diagram.slices.map((slice, index) => {
    const start = angle, sweep = slice.value / total * Math.PI * 2;
    angle += sweep;
    if (slice.value <= 0) return null;
    const end = start + sweep, large = sweep > Math.PI ? 1 : 0;
    const outerStart = point(start, radius), outerEnd = point(end, radius);
    let d: string;
    if (sweep >= Math.PI * 2 - 1e-8) {
      d = `M ${cx - radius} ${cy} a ${radius} ${radius} 0 1 0 ${radius * 2} 0 a ${radius} ${radius} 0 1 0 ${-radius * 2} 0 Z`;
      if (inner) d += ` M ${cx - inner} ${cy} a ${inner} ${inner} 0 1 0 ${inner * 2} 0 a ${inner} ${inner} 0 1 0 ${-inner * 2} 0 Z`;
    } else if (inner) {
      const innerStart = point(start, inner), innerEnd = point(end, inner);
      d = `M ${outerStart.x} ${outerStart.y} A ${radius} ${radius} 0 ${large} 1 ${outerEnd.x} ${outerEnd.y} L ${innerEnd.x} ${innerEnd.y} A ${inner} ${inner} 0 ${large} 0 ${innerStart.x} ${innerStart.y} Z`;
    } else {
      d = `M ${cx} ${cy} L ${outerStart.x} ${outerStart.y} A ${radius} ${radius} 0 ${large} 1 ${outerEnd.x} ${outerEnd.y} Z`;
    }
    const middle = start + sweep / 2, labelRadius = inner ? (radius + inner) / 2 : radius * 0.62;
    const label = point(middle, labelRadius);
    return <g key={index}>
      <path className={`chart-slice chart-slice-${index % 4}`} fillRule={inner ? 'evenodd' : undefined} d={d}><title>{`${slice.label}: ${slice.value} (${percent(slice.value).toFixed(1)}%)`}</title></path>
      {percent(slice.value) >= 5 && <text className="chart-value chart-slice-value" x={label.x} y={label.y + 4} textAnchor="middle">{`${percent(slice.value).toFixed(percent(slice.value) < 10 ? 1 : 0)}%`}</text>}
    </g>;
  });
  return <>
    {wedges}
    {diagram.slices.map((slice, index) => {
      const y = 42 + index * 22;
      return <g key={`legend-${index}`}>
        <rect className={`chart-slice chart-slice-${index % 4}`} x="300" y={y} width="14" height="12" />
        <text className="plot-legend" {...fitLabel(`${slice.label} (${percent(slice.value).toFixed(1)}%)`, 24, 155)} x="322" y={y + 11}>{`${slice.label} (${percent(slice.value).toFixed(1)}%)`}</text>
      </g>;
    })}
  </>;
}
