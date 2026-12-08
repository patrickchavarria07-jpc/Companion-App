import type { Drawing } from '../../shared/drawing';
import { axisIntersections, type AxisPoint } from '../../shared/coordinate-circle';

type CoordinateCircleDiagram = Extract<Drawing, { type: 'coordinate-circle' }>;

/** Compute axis intersections from the actual numeric circle, never from model-supplied labels. */
export function circleAxisPoints(diagram: CoordinateCircleDiagram): AxisPoint[] {
  const x = diagram.showXAxisIntersections ? axisIntersections(diagram, 'x') : [];
  const y = diagram.showYAxisIntersections ? axisIntersections(diagram, 'y') : [];
  return [...x, ...y.filter(point => !x.some(other => other.x === point.x && other.y === point.y))];
}
