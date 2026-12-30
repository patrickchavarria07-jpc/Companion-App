import { useId } from 'react';
import { compileExpression } from '../../shared/expression';
import type { Drawing } from '../../shared/drawing';
import { fitLabel } from '../diagram-labels';
import { trim } from '../diagram-geometry';
import { MathAxes } from './MathAxes';
import { mathLayout } from './math-layout';
import { curvePlotWindow, implicitSegments, parameterPoint, sampleParameterCurve, type MathPoint } from './math-curves';

type CurvePlotDiagram = Extract<Drawing, { type: 'curve-plot' }>;

function curveName(diagram: CurvePlotDiagram, index: number): string {
  const curve = diagram.curves[index];
  if (curve.label) return curve.label;
  if (diagram.mode === 'parametric' && 'x' in curve && 'y' in curve) return `(${curve.x}, ${curve.y})`;
  if ('expression' in curve) return diagram.mode === 'polar' ? `r = ${curve.expression}` : `${curve.expression} = 0`;
  return `Curve ${index + 1}`;
}

/** Parametric, polar and implicit curves, all sampled or contoured by the app. */
export function CurvePlot({ diagram }: { diagram: CurvePlotDiagram }) {
  const window = curvePlotWindow(diagram), layout = mathLayout(window), { frame, x, y } = layout;
  const clip = `curve-plot-clip-${useId().replace(/:/g, '')}`;
  const legend = diagram.curves.length > 1 ? diagram.curves.map((_, index) => curveName(diagram, index)) : [];
  const parameterRange = diagram.mode === 'implicit' ? undefined : diagram.parameterRange ?? [0, Math.PI * 2] as [number, number];
  const endpoints: { point: MathPoint; closed: boolean; curve: number; value: number }[] = [];
  if (parameterRange) {
    diagram.curves.forEach((curve, curveIndex) => {
      const candidates = [
        { value: 'from' in curve ? curve.from : undefined, closed: 'fromClosed' in curve ? curve.fromClosed : undefined },
        { value: 'to' in curve ? curve.to : undefined, closed: 'toClosed' in curve ? curve.toClosed : undefined },
      ];
      for (const candidate of candidates) {
        if (candidate.value === undefined || candidate.closed === undefined || candidate.value < parameterRange[0] || candidate.value > parameterRange[1]) continue;
        const point = parameterPoint(diagram, curveIndex, candidate.value);
        if (!point || point.x < window.xMin || point.x > window.xMax || point.y < window.yMin || point.y > window.yMax) continue;
        endpoints.push({ point, closed: candidate.closed, curve: curveIndex, value: candidate.value });
      }
    });
  }
  const contours = diagram.mode === 'implicit' ? diagram.curves.map((curve, index) => {
    const expression = 'expression' in curve ? compileExpression(curve.expression) : undefined;
    return { index, expression, segments: expression ? implicitSegments(expression, window) : [] };
  }) : [];
  const contourWarning = diagram.mode === 'implicit' && contours.some(contour => contour.segments.length === 0)
    ? 'No implicit contour could be found for at least one curve; try a wider range.' : '';
  return <>
    <defs><clipPath id={clip}><rect x={frame.left} y={frame.top} width={frame.right - frame.left} height={frame.bottom - frame.top} /></clipPath></defs>
    <MathAxes window={window} layout={layout} xLabel={diagram.xLabel} yLabel={diagram.yLabel} />
    <g clipPath={`url(#${clip})`}>
      {diagram.mode === 'implicit' ? contours.map(({ index, expression, segments }) => {
        if (!expression) return null;
        const d = segments.map(([a, b]) => `M ${x(a.x)} ${y(a.y)} L ${x(b.x)} ${y(b.y)}`).join(' ');
        return d ? <path key={index} className={`plot-line plot-line-${index % 4} implicit-curve`} d={d}><title>{curveName(diagram, index)}</title></path> : null;
      }) : diagram.curves.map((_, curveIndex) => sampleParameterCurve(diagram, curveIndex, window).map((segment, segmentIndex) => (
        <polyline key={`${curveIndex}-${segmentIndex}`} className={`plot-line plot-line-${curveIndex % 4}`} points={segment.map(point => `${x(point.x)},${y(point.y)}`).join(' ')}><title>{curveName(diagram, curveIndex)}</title></polyline>
      )))}
      {endpoints.map((endpoint, index) => <circle key={index} className={endpoint.closed ? 'plot-endpoint-closed' : 'plot-endpoint-open'} cx={x(endpoint.point.x)} cy={y(endpoint.point.y)} r={endpoint.closed ? 3.5 : 6}><title>{`${endpoint.closed ? 'Closed' : 'Open'} endpoint at parameter ${trim(endpoint.value, 5)}`}</title></circle>)}
    </g>
    {legend.map((name, index) => <g key={index}>
      <line className={`plot-legend-swatch plot-line-${index % 4}`} x1={frame.left} y1={frame.bottom + 70 + index * 18} x2={frame.left + 18} y2={frame.bottom + 70 + index * 18} />
      <text className="plot-legend" {...fitLabel(name, 45, 350)} x={frame.left + 26} y={frame.bottom + 74 + index * 18}>{name}</text>
    </g>)}
    {contourWarning && <text className="diagram-derived" {...fitLabel(contourWarning, 55, 370)} x="240" y={frame.bottom + 94 + legend.length * 18} textAnchor="middle">{contourWarning}</text>}
  </>;
}
