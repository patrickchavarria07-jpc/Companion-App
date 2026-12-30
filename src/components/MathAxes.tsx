import { Fragment } from 'react';
import { ticks, trim } from '../diagram-geometry';
import { fitLabel } from '../diagram-labels';
import type { MathLayout } from './math-layout';
import type { MathWindow } from './math-curves';

/** The same axes, ticks, grid and labels used by the original function plot. */
export function MathAxes({ window, layout, xLabel = 'x', yLabel = 'y' }: { window: MathWindow; layout: MathLayout; xLabel?: string; yLabel?: string }) {
  const { frame, x, y } = layout;
  const xTicks = ticks(window.xMin, window.xMax), yTicks = ticks(window.yMin, window.yMax);
  const showOrigin = window.xMin < 0 && window.xMax > 0 && window.yMin < 0 && window.yMax > 0;
  return <>
    <rect className="plot-frame" x={frame.left} y={frame.top} width={frame.right - frame.left} height={frame.bottom - frame.top} />
    {xTicks.map(value => <line className="plot-grid" key={`gx${value}`} x1={x(value)} y1={frame.top} x2={x(value)} y2={frame.bottom} />)}
    {yTicks.map(value => <line className="plot-grid" key={`gy${value}`} x1={frame.left} y1={y(value)} x2={frame.right} y2={y(value)} />)}
    {window.yMin <= 0 && window.yMax >= 0 && <line className="plot-axis" x1={frame.left} y1={y(0)} x2={frame.right} y2={y(0)} />}
    {window.xMin <= 0 && window.xMax >= 0 && <line className="plot-axis" x1={x(0)} y1={frame.top} x2={x(0)} y2={frame.bottom} />}
    {xTicks.map(value => <Fragment key={`tx${value}`}>
      <line className="plot-tick-mark" x1={x(value)} y1={frame.bottom} x2={x(value)} y2={frame.bottom + 4} />
      <text className="plot-tick" x={x(value)} y={frame.bottom + 18} textAnchor="middle">{trim(value, 4)}</text>
    </Fragment>)}
    {yTicks.map(value => <Fragment key={`ty${value}`}>
      <line className="plot-tick-mark" x1={frame.left - 4} y1={y(value)} x2={frame.left} y2={y(value)} />
      <text className="plot-tick" x={frame.left - 8} y={y(value) + 4} textAnchor="end">{trim(value, 4)}</text>
    </Fragment>)}
    <text {...fitLabel(xLabel, 12, 160)} x={(frame.left + frame.right) / 2} y={frame.bottom + 44} textAnchor="middle">{xLabel}</text>
    <text {...fitLabel(yLabel, 12, 160)} x={frame.left - 44} y={frame.top - 8}>{yLabel}</text>
    {showOrigin && <text className="plot-tick" x={x(0) - 6} y={y(0) + 16} textAnchor="end">0</text>}
  </>;
}
