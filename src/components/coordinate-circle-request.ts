import { type Drawing } from '../../shared/drawing';
import { coordinateCircleSpec } from '../../shared/coordinate-circle';

type CoordinateCircle = Extract<Drawing, { type: 'coordinate-circle' }>;

/** Recover only an unambiguous numeric center and matching radius from the user's own request. */
export function coordinateCircleFromRequest(diagram: Drawing, request: string): CoordinateCircle | undefined {
  if (diagram.type !== 'circle' || typeof diagram.radius !== 'number') return undefined;
  const spec = coordinateCircleSpec(request);
  if (!spec || Math.abs(spec.radius - diagram.radius) > 1e-9 * Math.max(1, spec.radius)) return undefined;
  return { type: 'coordinate-circle', ...spec, caption: diagram.caption };
}
