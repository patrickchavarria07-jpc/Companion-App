import { useId } from 'react';
import type { Drawing } from '../../shared/drawing';
import { fitLabel } from '../diagram-labels';
import { MathAxes } from './MathAxes';
import { mathLayout } from './math-layout';
import { analyzeInequalities } from './inequality-geometry';
import { implicitSegments, type MathWindow } from './math-curves';

type InequalityGraphDiagram = Extract<Drawing, { type: 'inequality-graph' }>;

/** Linear feasible regions and conservative numerical boundaries for other expressions. */
export function InequalityGraph({ diagram }: { diagram: InequalityGraphDiagram }) {
  const window: MathWindow = {
    xMin: diagram.xRange?.[0] ?? -5, xMax: diagram.xRange?.[1] ?? 5,
    yMin: diagram.yRange?.[0] ?? -5, yMax: diagram.yRange?.[1] ?? 5,
  };
  const layout = mathLayout(window), { frame, x, y } = layout;
  const analysis = analyzeInequalities(diagram, window);
  const clip = `inequality-clip-${useId().replace(/:/g, '')}`;
  return <>
    <defs><clipPath id={clip}><rect x={frame.left} y={frame.top} width={frame.right - frame.left} height={frame.bottom - frame.top} /></clipPath></defs>
    <MathAxes window={window} layout={layout} xLabel={diagram.xLabel} yLabel={diagram.yLabel} />
    <g clipPath={`url(#${clip})`}>
      {analysis.polygon && <polygon className="plot-region inequality-region" points={analysis.polygon.map(point => `${x(point.x)},${y(point.y)}`).join(' ')} />}
      {analysis.boundaries.map((boundary, index) => {
        const name = boundary.item.label ?? `${boundary.item.left} ${boundary.item.op} ${boundary.item.right}`;
        if (boundary.line) {
          const [a, b] = boundary.line;
          return <line key={index} className={`inequality-boundary${boundary.item.op === '<' || boundary.item.op === '>' ? ' strict' : ''}`} x1={x(a.x)} y1={y(a.y)} x2={x(b.x)} y2={y(b.y)}><title>{name}</title></line>;
        }
        if (!boundary.expression) return null;
        const segments = implicitSegments(boundary.expression, window);
        const d = segments.map(([a, b]) => `M ${x(a.x)} ${y(a.y)} L ${x(b.x)} ${y(b.y)}`).join(' ');
        return d ? <path key={index} className="inequality-boundary nonlinear" d={d}><title>{name}</title></path> : null;
      })}
    </g>
    {diagram.inequalities.map((item, index) => {
      const name = item.label ?? `${item.left} ${item.op} ${item.right}`;
      return <g key={index}>
        <line className={`inequality-boundary${item.op === '<' || item.op === '>' ? ' strict' : ''}`} x1={frame.left} y1={frame.bottom + 70 + index * 18} x2={frame.left + 18} y2={frame.bottom + 70 + index * 18} />
        <text className="plot-legend" {...fitLabel(name, 45, 350)} x={frame.left + 26} y={frame.bottom + 74 + index * 18}>{name}</text>
      </g>;
    })}
    {analysis.warning && <text className="diagram-derived" {...fitLabel(analysis.warning, 55, 370)} x="240" y={frame.bottom + 94 + diagram.inequalities.length * 18} textAnchor="middle">{analysis.warning}</text>}
  </>;
}
