import type { Drawing } from '../../shared/drawing';

type CoordinateCircleDiagram = Extract<Drawing, { type: 'coordinate-circle' }>;
type Point = { x: number; y: number; axis: 'x' | 'y' };

/** Compute axis intersections from the actual numeric circle, never from model-supplied labels. */
export function circleAxisPoints(diagram: CoordinateCircleDiagram): Point[] {
  const [cx, cy] = diagram.center, radius = diagram.radius;
  const points: Point[] = [];
  const add = (axis: 'x' | 'y', offset: number, middle: number) => {
    if (Math.abs(offset) > radius) return;
    const delta = Math.sqrt(Math.max(0, (radius - Math.abs(offset)) * (radius + Math.abs(offset))));
    const values = delta === 0 ? [middle] : [middle + delta, middle - delta];
    for (const value of values) {
      const point = axis === 'x' ? { x: value, y: 0, axis } : { x: 0, y: value, axis };
      // The origin can be an intercept of both axes; draw it only once.
      if (!points.some(item => item.x === point.x && item.y === point.y)) points.push(point);
    }
  };
  if (diagram.showXAxisIntersections) add('x', cy, cx);
  if (diagram.showYAxisIntersections) add('y', cx, cy);
  return points;
}

