import type { Drawing } from '../../shared/drawing';
import { plotFrame, plotScales } from './plot-layout';
import type { MathWindow } from './math-curves';

export function mathLayout(window: MathWindow) {
  const frame = plotFrame(window);
  return { frame, ...plotScales(window, frame) };
}
export type MathLayout = ReturnType<typeof mathLayout>;

export function curvePlotHeight(diagram: Extract<Drawing, { type: 'curve-plot' }>): number {
  const legendLines = diagram.curves.length > 1 ? diagram.curves.length : 0;
  return Math.max(340, 268 + 128 + legendLines * 18);
}

export function inequalityGraphHeight(diagram: Extract<Drawing, { type: 'inequality-graph' }>): number {
  return Math.max(340, 268 + 128 + diagram.inequalities.length * 18);
}

export function barChartHeight(diagram: Extract<Drawing, { type: 'bar-chart' }>): number {
  if (diagram.orientation !== 'horizontal') return Math.max(340, 320 + diagram.series.length * 19);
  return Math.max(340, 108 + diagram.categories.length * 34 + diagram.series.length * 19);
}

export function pieChartHeight(diagram: Extract<Drawing, { type: 'pie-chart' }>): number {
  return Math.max(340, 70 + diagram.slices.length * 22);
}

export const numberLineHeight = 280;
