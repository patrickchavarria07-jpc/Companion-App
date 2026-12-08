import { Fragment, useId } from 'react';
import { compileExpression, plottable, sampleCurve, type CurveSegment } from '../../shared/expression';
import type { Drawing } from '../../shared/drawing';
import { fitLabel } from '../diagram-labels';
import { ticks, trim } from '../diagram-geometry';
import { plotFrame, plotWindow } from './plot-layout';
import { plotRegions } from './plot-regions';
import { plotAnnotations } from './plot-annotations';

export function Plot({ diagram }: { diagram: Extract<Drawing, { type: 'plot' }> }) {
  const { xMin, xMax, yMin, yMax } = plotWindow(diagram);
  const plotBox = plotFrame({ xMin, xMax, yMin, yMax });
  const regions = diagram.showIntersections || diagram.shadeBetween ? plotRegions(diagram, xMin, xMax, yMin, yMax) : undefined;
  const annotations = diagram.showIntercepts || diagram.asymptotes?.length || diagram.holes?.length ? plotAnnotations(diagram, xMin, xMax, yMin, yMax) : undefined;
  const warning = [regions?.warning, annotations?.warning].filter(Boolean).join(' ');
  // Curves are clipped to the frame: near an asymptote (`1/x`, `tan`) a sample can land far outside
  // the window, and an unclipped line would streak across the caption below the figure.
  const clip = `plot-clip-${useId().replace(/:/g, '')}`;
  /** One compiled evaluator per entry, aligned with `diagram.curves` (undefined for point samples). */
  const compiled = (diagram.curves ?? [])
    .map(curve => ('expression' in curve ? compileExpression(curve.expression) : undefined));
  const x = (v: number) => plotBox.left + ((v - xMin) / (xMax - xMin)) * (plotBox.right - plotBox.left);
  const y = (v: number) => plotBox.bottom - ((v - yMin) / (yMax - yMin)) * (plotBox.bottom - plotBox.top);

  /** Each sampled run, tagged with the curve it belongs to so it can be drawn in that curve's colour. */
  const segments: { points: CurveSegment; curve: number }[] = [];
  (diagram.curves ?? []).forEach((curve, index) => {
    if ('expression' in curve) {
      const expression = compiled[index];
      if (!expression) return;
      const from = typeof curve.from === 'number' ? Math.max(xMin, curve.from) : xMin;
      const to = typeof curve.to === 'number' ? Math.min(xMax, curve.to) : xMax;
      if (to > from) segments.push(...sampleCurve(expression, from, to, [yMin, yMax]).map(points => ({ points, curve: index })));
    } else {
      segments.push({ points: curve.points.map(([px, py]) => ({ x: px, y: py })), curve: index });
    }
  });
  // The legacy top-level list is data in its own right, not a fallback for when curves drew nothing.
  if (diagram.points && diagram.points.length > 1) segments.push({ points: diagram.points.map(([px, py]) => ({ x: px, y: py })), curve: 0 });

  // Requested interval shading is sampled only within the curve's declared domain and viewport.
  const shading = diagram.shadeToAxis;
  const shadeCurve = shading && diagram.curves?.[shading.curve];
  const shadeFn = shading && compiled[shading.curve];
  let area: { x: number; y: number }[] = [];
  let annotationWarning = '';
  if (shading) {
    if (!shadeCurve || !('expression' in shadeCurve) || !shadeFn || shading.from < xMin || shading.to > xMax || shading.from < (shadeCurve.from ?? -Infinity) || shading.to > (shadeCurve.to ?? Infinity)) annotationWarning = 'Could not shade the requested interval.';
    else {
      const samples = Array.from({ length: 257 }, (_, i) => { const px = shading.from + (shading.to - shading.from) * i / 256; return { x: px, y: shadeFn.evaluate(px) }; });
      if (samples.some((p, i) => !plottable(p.y) || (i > 0 && Math.abs(p.y - samples[i - 1].y) > (yMax - yMin) * 0.6))) annotationWarning = 'Could not safely shade the requested interval.';
      else area = [{ x: shading.from, y: 0 }, ...samples, { x: shading.to, y: 0 }];
    }
  }
  const extrema = (diagram.extrema ?? []).flatMap(item => {
    const curve = diagram.curves?.[item.curve], fn = compiled[item.curve];
    if (!curve || !('expression' in curve) || !fn || item.x <= Math.max(xMin, curve.from ?? xMin) || item.x >= Math.min(xMax, curve.to ?? xMax)) { annotationWarning = 'Some extrema could not be verified.'; return []; }
    const h = (xMax - xMin) / 1000, value = fn.evaluate(item.x), before = fn.evaluate(item.x - h), after = fn.evaluate(item.x + h);
    const valid = [value, before, after].every(plottable) && (item.kind === 'minimum' ? before > value && after > value : before < value && after < value);
    if (!valid || value < yMin || value > yMax) { annotationWarning = 'Some extrema could not be verified.'; return []; }
    return [{ ...item, y: value }];
  });
  const endpoints = (diagram.curves ?? []).flatMap((curve, index) => {
    if (!('expression' in curve) || !compiled[index]) return [];
    return ([{ value: curve.from, closed: curve.fromClosed }, { value: curve.to, closed: curve.toClosed }]).flatMap(endpoint => {
      if (endpoint.value === undefined || endpoint.closed === undefined || endpoint.value < xMin || endpoint.value > xMax) return [];
      const value = compiled[index]!.evaluate(endpoint.value);
      return plottable(value) && value >= yMin && value <= yMax ? [{ x: endpoint.value, y: value, closed: endpoint.closed, curve: index }] : [];
    });
  });
  const xTicks = ticks(xMin, xMax);
  const yTicks = ticks(yMin, yMax);
  // Only label the origin when the axes actually cross inside the frame; otherwise x(0) is off-canvas.
  const showOrigin = xMin < 0 && xMax > 0 && yMin < 0 && yMax > 0;
  return (
    <>
      <defs>
        <clipPath id={clip}>
          <rect x={plotBox.left} y={plotBox.top} width={plotBox.right - plotBox.left} height={plotBox.bottom - plotBox.top} />
        </clipPath>
      </defs>
      <rect className="plot-frame" x={plotBox.left} y={plotBox.top} width={plotBox.right - plotBox.left} height={plotBox.bottom - plotBox.top} />
      {xTicks.map(value => (
        <line className="plot-grid" key={`gx${value}`} x1={x(value)} y1={plotBox.top} x2={x(value)} y2={plotBox.bottom} />
      ))}
      {yTicks.map(value => (
        <line className="plot-grid" key={`gy${value}`} x1={plotBox.left} y1={y(value)} x2={plotBox.right} y2={y(value)} />
      ))}
      {yMin <= 0 && yMax >= 0 && <line className="plot-axis" x1={plotBox.left} y1={y(0)} x2={plotBox.right} y2={y(0)} />}
      {xMin <= 0 && xMax >= 0 && <line className="plot-axis" x1={x(0)} y1={plotBox.top} x2={x(0)} y2={plotBox.bottom} />}
      {xTicks.map(value => (
        <Fragment key={`tx${value}`}>
          <line className="plot-tick-mark" x1={x(value)} y1={plotBox.bottom} x2={x(value)} y2={plotBox.bottom + 4} />
          <text className="plot-tick" x={x(value)} y={plotBox.bottom + 18} textAnchor="middle">{trim(value, 4)}</text>
        </Fragment>
      ))}
      {yTicks.map(value => (
        <Fragment key={`ty${value}`}>
          <line className="plot-tick-mark" x1={plotBox.left - 4} y1={y(value)} x2={plotBox.left} y2={y(value)} />
          <text className="plot-tick" x={plotBox.left - 8} y={y(value) + 4} textAnchor="end">{trim(value, 4)}</text>
        </Fragment>
      ))}
      <g clipPath={`url(#${clip})`}>
        {area.length > 0 && <polygon className="plot-region" points={area.map(point => `${x(point.x)},${y(point.y)}`).join(' ')} />}
        {diagram.shadeBetween && regions?.regions.map((points, index) => (
          <polygon className="plot-region" key={index} points={points.map(point => `${x(point.x)},${y(point.y)}`).join(' ')} />
        ))}
        {annotations?.asymptotes.map((line, index) => line.type === 'vertical' ? (
          <line key={index} className="plot-asymptote" x1={x(line.x)} x2={x(line.x)} y1={plotBox.top} y2={plotBox.bottom}>
            <title>{`Vertical asymptote x = ${trim(line.x, 5)}`}</title>
          </line>
        ) : (
          <line key={index} className="plot-asymptote" x1={x(xMin)} y1={y(line.slope * xMin + line.intercept)} x2={x(xMax)} y2={y(line.slope * xMax + line.intercept)}>
            <title>{`Linear asymptote y = ${trim(line.slope, 5)}x ${line.intercept < 0 ? '−' : '+'} ${trim(Math.abs(line.intercept), 5)}`}</title>
          </line>
        ))}
        {segments.map((segment, index) => (
          <polyline
            className={`plot-line plot-line-${segment.curve % 4}`}
            key={index}
            points={segment.points.map(p => `${x(p.x)},${y(p.y)}`).join(' ')}
          />
        ))}
        {[...endpoints].sort((a, b) => Number(a.closed) - Number(b.closed)).map((point, index) => <circle key={`endpoint-${index}`} className={point.closed ? 'plot-endpoint-closed' : 'plot-endpoint-open'} cx={x(point.x)} cy={y(point.y)} r={point.closed ? 3.5 : 6}><title>{`${point.closed ? 'Closed' : 'Open'} endpoint (${trim(point.x, 5)}, ${trim(point.y, 5)})`}</title></circle>)}
        {extrema.map((point, index) => <circle key={`extreme-${index}`} className="plot-intersection" cx={x(point.x)} cy={y(point.y)} r="4"><title>{`Local ${point.kind} ≈ (${trim(point.x, 5)}, ${trim(point.y, 5)})`}</title></circle>)}
        {annotations?.intercepts.map((point, index) => (
          <circle key={`intercept-${index}`} className="plot-intercept" cx={x(point.x)} cy={y(point.y)} r="4">
            <title>{`Intercept ≈ (${trim(point.x, 5)}, ${trim(point.y, 5)})`}</title>
          </circle>
        ))}
        {annotations?.holes.map((point, index) => (
          <circle key={`hole-${index}`} className="plot-hole" cx={x(point.x)} cy={y(point.y)} r="5">
            <title>{`Hole ≈ (${trim(point.x, 5)}, ${trim(point.y, 5)})`}</title>
          </circle>
        ))}
        {diagram.showIntersections && regions?.points.map((point, index) => (
          <circle key={index} className="plot-intersection" cx={x(point.x)} cy={y(point.y)} r="4">
            <title>{`Intersection ≈ (${trim(point.x, 5)}, ${trim(point.y, 5)})`}</title>
          </circle>
        ))}
      </g>
      {extrema.map((point, index) => <text key={`extreme-label-${index}`} className="plot-intersection-label" x={x(point.x) + 7} y={Math.max(plotBox.top + 14, y(point.y) - 9)}>{`${point.kind} ≈ (${trim(point.x, 4)}, ${trim(point.y, 4)})`}</text>)}
      {diagram.showIntersections && regions?.points.map((point, index) => {
        const nearRight = x(point.x) > plotBox.right - 100;
        return (
          <text key={index} className="plot-intersection-label" x={x(point.x) + (nearRight ? -7 : 7)} y={Math.max(plotBox.top + 14, y(point.y) - 8)} textAnchor={nearRight ? 'end' : 'start'}>
            {`≈ (${trim(point.x, 4)}, ${trim(point.y, 4)})`}
          </text>
        );
      })}
      {[...(annotations?.intercepts ?? []).map(point => ({ ...point, hole: false })), ...(annotations?.holes ?? []).map(point => ({ ...point, hole: true }))].map((point, index) => {
        const right = x(point.x) > plotBox.right - 90;
        const label = `${point.hole ? 'Hole ' : ''}≈ (${trim(point.x, 4)}, ${trim(point.y, 4)})`;
        const offsetY = [-9, 18, -25, 32][index % 4];
        return <text key={index} className="plot-intersection-label" {...fitLabel(label, 19, 95)} x={x(point.x) + (right ? -7 : 7)} y={Math.min(plotBox.bottom - 3, Math.max(plotBox.top + 12, y(point.y) + offsetY))} textAnchor={right ? 'end' : 'start'}>{label}</text>;
      })}
      {diagram.points && diagram.points.length <= 40 && diagram.points.map(([px, py], index) => (
        <circle className={diagram.points!.length === 1 ? 'plot-endpoint-closed' : 'diagram-dot'} key={index} cx={x(px)} cy={y(py)} r={diagram.points!.length === 1 ? 4 : 2.5}><title>{`Point (${trim(px, 5)}, ${trim(py, 5)})`}</title></circle>
      ))}
      <text {...fitLabel(diagram.xLabel || 'x', 12, 160)} x={(plotBox.left + plotBox.right) / 2} y={plotBox.bottom + 44} textAnchor="middle">{diagram.xLabel || 'x'}</text>
      <text {...fitLabel(diagram.yLabel || 'y', 12, 160)} x={plotBox.left - 44} y={plotBox.top - 8}>{diagram.yLabel || 'y'}</text>
      {showOrigin && <text className="plot-tick" x={x(0) - 6} y={y(0) + 16} textAnchor="end">0</text>}
      {/*
        With two or more curves on one set of axes, a line with no name is not much use: they share a
        stroke colour, so the legend is the only thing telling them apart. Labels come from the
        model's `label`; curves without one are named by their expression.
      */}
      {(diagram.curves ?? []).length > 1 && listCurves(diagram).map((entry, index) => (
        <g key={entry}>
          <line
            className={`plot-legend-swatch plot-line-${index}`}
            x1={plotBox.left}
            y1={plotBox.bottom + 74 + index * 18 - 4}
            x2={plotBox.left + 18}
            y2={plotBox.bottom + 74 + index * 18 - 4}
          />
          <text className="plot-legend" x={plotBox.left + 26} y={plotBox.bottom + 74 + index * 18}>{entry}</text>
        </g>
      ))}
      {annotations?.asymptotes.map((line, index) => {
        const yPosition = plotBox.bottom + 74 + (((diagram.curves ?? []).length > 1 ? (diagram.curves ?? []).length : 0) + index) * 18;
        const name = line.type === 'vertical' ? `x = ${trim(line.x, 5)}` : `y = ${trim(line.slope, 5)}x ${line.intercept < 0 ? '−' : '+'} ${trim(Math.abs(line.intercept), 5)}`;
        return (
          <g key={`asymptote-${index}`}>
            <line className="plot-asymptote" x1={plotBox.left} y1={yPosition - 4} x2={plotBox.left + 18} y2={yPosition - 4} />
            <text className="plot-legend" x={plotBox.left + 26} y={yPosition}>{`Asymptote: ${name}`}</text>
          </g>
        );
      })}
      {(warning || annotationWarning) && <text className="diagram-derived" {...fitLabel([warning, annotationWarning].filter(Boolean).join(' '), 50, 360)} x="240" y={plotBox.bottom + 88 + (((diagram.curves ?? []).length > 1 ? (diagram.curves ?? []).length * 18 : 0) + (annotations?.asymptotes.length ?? 0) * 18)} textAnchor="middle">{[warning, annotationWarning].filter(Boolean).join(' ')}</text>}
    </>
  );
}

/** One readable name per curve, for the legend under the axes. */
function listCurves(diagram: Extract<Drawing, { type: 'plot' }>): string[] {
  return (diagram.curves ?? []).map(curve => {
    if (!('expression' in curve)) return `${curve.points.length} sampled points`;
    if (curve.label) return curve.label;
    // Written the way a reader expects to see it, not as raw input.
    return `y = ${curve.expression.trim()}`;
  });
}

