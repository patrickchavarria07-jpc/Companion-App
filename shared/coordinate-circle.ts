/** Numeric coordinate-circle facts, shared by prompt guidance and the renderer. */
export type CoordinateCircleSpec = { center: [number, number]; radius: number };
export type AxisPoint = { x: number; y: number; axis: 'x' | 'y' };

/** Only extract one explicit numeric center and radius, never guess ambiguous quantities. */
export function coordinateCircleSpec(request: string): CoordinateCircleSpec | undefined {
  if (!/\bcircle\b/i.test(request) || !/\b(?:(?:x|y)[ -]?axis|cardinal)\b/i.test(request)) return undefined;
  const text = request.replace(/\\[()]/g, '');
  const numeric = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
  const pairs = [...text.matchAll(new RegExp(`\\(\\s*${numeric}\\s*,\\s*${numeric}\\s*\\)`, 'g'))];
  const centers = [...text.matchAll(new RegExp(`\\bcent(?:er|re)(?:ed|d)?\\s+(?:at|of)\\s*\\(\\s*(${numeric})\\s*,\\s*(${numeric})\\s*\\)`, 'gi'))];
  const radii = [...text.matchAll(new RegExp(`\\bradius\\s*(?:of|is|=)\\s*(${numeric})(?![\\w.])`, 'gi'))];
  if (pairs.length !== 1 || centers.length !== 1 || radii.length !== 1) return undefined;
  const center: [number, number] = [Number(centers[0][1]), Number(centers[0][2])];
  const radius = Number(radii[0][1]);
  if (!center.every(value => Number.isFinite(value) && Math.abs(value) <= 10000) || !Number.isFinite(radius) || radius < 0.001 || radius > 10000) return undefined;
  return { center, radius };
}

export function axisIntersections(spec: CoordinateCircleSpec, axis: 'x' | 'y'): AxisPoint[] {
  const [cx, cy] = spec.center;
  const offset = axis === 'x' ? cy : cx, middle = axis === 'x' ? cx : cy;
  if (Math.abs(offset) > spec.radius) return [];
  const delta = Math.sqrt(Math.max(0, (spec.radius - Math.abs(offset)) * (spec.radius + Math.abs(offset))));
  return (delta === 0 ? [middle] : [middle + delta, middle - delta]).map(value =>
    axis === 'x' ? { x: value, y: 0, axis } : { x: 0, y: value, axis });
}

/** Conservative explicit axis request; do not infer a demand from a passing mention. */
export function requestedCircleAxes(text: string): ('x' | 'y')[] {
  if (!/\b(?:intersect(?:s|ions?|ing)?|intercepts?)\b/i.test(text)) return [];
  if (/\b(?:no|without|omit|exclude)\s+(?:any\s+)?(?:(?:x|y)[ -]?axis\s+)?(?:intersections?|intercepts?)\b/i.test(text) ||
    /\b(?:do not|don't|never)\s+(?:show|mark|label|include|draw)\b[^.!?;]{0,70}\b(?:intersections?|intercepts?)\b/i.test(text)) return [];
  return (['x', 'y'] as const).filter(axis => new RegExp(`\\b${axis}[ -]?axis\\b`, 'i').test(text));
}
