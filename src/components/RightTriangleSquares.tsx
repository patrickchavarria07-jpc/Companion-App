import type { Drawing } from '../../shared/drawing';
import { trim } from '../diagram-geometry';

type Point = { x: number; y: number };

/** Construct each external square using the perpendicular to its triangle side. */
export function RightTriangleSquares({ diagram }: { diagram: Extract<Drawing, { type: 'right-triangle-squares' }> }) {
  const { a, b, c } = diagram;
  // Normalize before laying out so even very small or very large measurements stay finite.
  const largest = Math.max(a, b);
  const xLeg = a / largest, yLeg = b / largest;
  const p = { x: 0, y: 0 }, q = { x: xLeg, y: 0 }, r = { x: 0, y: yLeg };
  const add = (point: Point, delta: Point) => ({ x: point.x + delta.x, y: point.y + delta.y });
  const squares = [
    [p, q, add(q, { x: 0, y: -xLeg }), add(p, { x: 0, y: -xLeg })],
    [q, r, add(r, { x: yLeg, y: xLeg }), add(q, { x: yLeg, y: xLeg })],
    [r, p, add(p, { x: -yLeg, y: 0 }), add(r, { x: -yLeg, y: 0 })],
  ];
  const all = squares.flat();
  const minX = Math.min(...all.map(point => point.x)), maxX = Math.max(...all.map(point => point.x));
  const minY = Math.min(...all.map(point => point.y)), maxY = Math.max(...all.map(point => point.y));
  const scale = Math.min(400 / (maxX - minX), 270 / (maxY - minY));
  const centreX = (minX + maxX) / 2, centreY = (minY + maxY) / 2;
  const map = (point: Point) => ({ x: 240 + (point.x - centreX) * scale, y: 165 - (point.y - centreY) * scale });
  const coords = (points: Point[]) => points.map(point => { const { x, y } = map(point); return `${x},${y}`; }).join(' ');
  const labels = ['a²', 'c²', 'b²'];
  const hypotenuse = c === undefined ? '?' : `${Math.abs(c - Math.hypot(a, b)) > 1e-6 * c ? '≈' : ''}${trim(c)}`;
  const marker = Math.min(12 / scale, xLeg / 4, yLeg / 4);
  const sideLabels = [
    { point: { x: xLeg / 2, y: 0 }, text: trim(a), dx: 0, dy: -5 },
    { point: { x: 0, y: yLeg / 2 }, text: trim(b), dx: 7, dy: 0 },
    { point: { x: xLeg / 2, y: yLeg / 2 }, text: hypotenuse, dx: -10 * yLeg / Math.hypot(xLeg, yLeg), dy: 10 * xLeg / Math.hypot(xLeg, yLeg) },
  ];
  return (
    <>
      {squares.map((square, index) => {
        const centre = map({ x: square.reduce((sum, point) => sum + point.x, 0) / 4, y: square.reduce((sum, point) => sum + point.y, 0) / 4 });
        return (
          <g key={index}>
            <polygon className="pythagorean-square" points={coords(square)} />
            {Math.hypot(square[0].x - square[1].x, square[0].y - square[1].y) * scale > 30 &&
              <text x={centre.x} y={centre.y + 5} textAnchor="middle">{labels[index]}</text>}
          </g>
        );
      })}
      <polygon className="triangle-outline" points={coords([p, q, r])} />
      <polyline className="triangle-angle" points={coords([{ x: marker, y: 0 }, { x: marker, y: marker }, { x: 0, y: marker }])} />
      {sideLabels.map(({ point, text, dx, dy }, index) => {
        const position = map(point);
        return <text key={index} className="diagram-derived" x={position.x + dx} y={position.y + dy} textAnchor="middle">{text}</text>;
      })}
    </>
  );
}
