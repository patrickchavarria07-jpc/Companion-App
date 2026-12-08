import { Fragment, useId } from 'react';
import { autoYRange, compileExpression, sampleCurve, samplesYRange, type CurveSegment } from '../../shared/expression';
import type { Drawing } from '../../shared/drawing';
import { fitLabel } from '../diagram-labels';
import { ticks, trim } from '../diagram-geometry';
import { plotBox } from './drawing-layout';

/** The union of two windows, ignoring either that is missing. */
function mergeRanges(a: [number, number] | undefined, b: [number, number] | undefined): [number, number] | undefined {
  if (!a) return b;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
}

export function Plot({ diagram }: { diagram: Extract<Drawing, { type: 'plot' }> }) {
  const [xMin, xMax] = diagram.xRange ?? [-5, 5];
  // Curves are clipped to the frame: near an asymptote (`1/x`, `tan`) a sample can land far outside
  // the window, and an unclipped line would streak across the caption below the figure.
  const clip = `plot-clip-${useId().replace(/:/g, '')}`;
  /** One compiled evaluator per entry, aligned with `diagram.curves` (undefined for point samples). */
  const compiled = (diagram.curves ?? [])
    .map(curve => ('expression' in curve ? compileExpression(curve.expression) : undefined));
  const expressions = compiled.filter((value): value is NonNullable<typeof value> => Boolean(value));
  /** Every model-supplied sample, from the legacy top-level list and from `points` curves. */
  const samples: [number, number][] = [
    ...(diagram.points ?? []),
    ...(diagram.curves ?? []).flatMap(curve => ('expression' in curve ? [] : curve.points)),
  ];
  /*
   * The y-window has to cover the samples too. A point-only plot used to fall back to [-5, 5],
   * which put ordinary data off the top of the frame and drew the markers outside the viewBox.
   */
  const [yMin, yMax] = diagram.yRange
    ?? mergeRanges(autoYRange(expressions, xMin, xMax), samplesYRange(samples))
    ?? [-5, 5];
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
  if (diagram.points) segments.push({ points: diagram.points.map(([px, py]) => ({ x: px, y: py })), curve: 0 });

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
        {segments.map((segment, index) => (
          <polyline
            className={`plot-line plot-line-${segment.curve % 4}`}
            key={index}
            points={segment.points.map(p => `${x(p.x)},${y(p.y)}`).join(' ')}
          />
        ))}
      </g>
      {diagram.points && diagram.points.length <= 40 && diagram.points.map(([px, py], index) => (
        <circle className="diagram-dot" key={index} cx={x(px)} cy={y(py)} r="2.5" />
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

