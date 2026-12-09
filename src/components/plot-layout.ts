import { scaleLinear } from 'd3-scale';
import { autoYRange, compileExpression, samplesYRange } from '../../shared/expression';
import type { Drawing } from '../../shared/drawing';
import { plotBox } from './drawing-layout';
import { plotAnnotations } from './plot-annotations';

type Plot = Extract<Drawing, { type: 'plot' }>;

/** Resolve the same data window for layout, axis labels and curve sampling. */
export function plotWindow(diagram: Plot) {
  const [xMin, xMax] = diagram.xRange ?? [-5, 5];
  const expressions = (diagram.curves ?? []).flatMap(curve => {
    if (!('expression' in curve)) return [];
    const compiled = compileExpression(curve.expression);
    return compiled ? [{ ...compiled, evaluate: (x: number) => x < (curve.from ?? -Infinity) || x > (curve.to ?? Infinity) ? NaN : compiled.evaluate(x) }] : [];
  });
  const samples = [
    ...(diagram.points ?? []),
    ...(diagram.curves ?? []).flatMap(curve => ('expression' in curve ? [] : curve.points)),
  ];
  // Only apply robust fitting when a vertical asymptote has passed numerical checks.
  // Otherwise retain the established full-extent behavior for ordinary curves and data.
  const hasVerticalAsymptote = !diagram.yRange && diagram.asymptotes?.some(item => item.type === 'vertical')
    && plotAnnotations({ ...diagram, showIntercepts: false }, xMin, xMax, -1, 1).asymptotes.some(item => item.type === 'vertical');
  const curvesRange = autoYRange(expressions, xMin, xMax, Boolean(hasVerticalAsymptote));
  const samplesRange = samplesYRange(samples);
  const combined: [number, number] | undefined = curvesRange && samplesRange
    ? [Math.min(curvesRange[0], samplesRange[0]), Math.max(curvesRange[1], samplesRange[1])]
    : curvesRange ?? samplesRange;
  const [yMin, yMax] = diagram.yRange ?? combined ?? [-5, 5];
  return { xMin, xMax, yMin, yMax };
}

/** Fit a frame without distorting coordinates when that leaves a readable plot area. */
export function plotFrame(window: ReturnType<typeof plotWindow>) {
  const width = plotBox.right - plotBox.left, height = plotBox.bottom - plotBox.top;
  const xScale = width / (window.xMax - window.xMin);
  const yScale = height / (window.yMax - window.yMin);
  const scale = Math.min(xScale, yScale);
  // For very different magnitudes (e.g. time vs. population), equal scales would collapse a
  // dimension. Preserve the data window and disclose independently scaled axes instead.
  if (scale / Math.max(xScale, yScale) < 0.25) return { ...plotBox, equalScale: false };
  const fittedWidth = (window.xMax - window.xMin) * scale;
  const fittedHeight = (window.yMax - window.yMin) * scale;
  const left = plotBox.left + (width - fittedWidth) / 2;
  const top = plotBox.top + (height - fittedHeight) / 2;
  return { left, right: left + fittedWidth, top, bottom: top + fittedHeight, equalScale: true };
}

/** Shared domain-to-SVG mapping: y increases upward in data space. */
export function plotScales(window: ReturnType<typeof plotWindow>, frame: ReturnType<typeof plotFrame>) {
  return {
    x: scaleLinear([window.xMin, window.xMax], [frame.left, frame.right]),
    y: scaleLinear([window.yMin, window.yMax], [frame.bottom, frame.top]),
  };
}
