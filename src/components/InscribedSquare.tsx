import type { Drawing } from '../../shared/drawing';
import { sideText } from '../diagram-geometry';

/** The square corners are r / √2 from the centre in each direction. */
export function InscribedSquare({ diagram }: { diagram: Extract<Drawing, { type: 'inscribed-square' }> }) {
  const cx = 240, cy = 150, r = 110;
  const half = r / Math.SQRT2;
  const left = cx - half, top = cy - half, side = 2 * half;
  // An even-odd path cuts the square out of the circle, leaving exactly the four circular segments.
  const shadedRegion = `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0 Z `
    + `M ${left} ${top} h ${side} v ${side} h ${-side} Z`;
  return (
    <>
      {diagram.shade && <path className="inscribed-shade" d={shadedRegion} fillRule="evenodd" />}
      <circle cx={cx} cy={cy} r={r} />
      <rect x={left} y={top} width={side} height={side} />
      <line className="plot-axis" x1={cx} y1={cy} x2={cx + r} y2={cy} />
      <circle className="diagram-dot" cx={cx} cy={cy} r="3" />
      <text x={cx + r / 2} y={cy - 9} textAnchor="middle">{`r = ${diagram.radius === undefined ? '?' : sideText(diagram.radius)}`}</text>
      {diagram.center && <text x={cx} y={cy + r + 30} textAnchor="middle">{`Center (${diagram.center.join(', ')})`}</text>}
    </>
  );
}
