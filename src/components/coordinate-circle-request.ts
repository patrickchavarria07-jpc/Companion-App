import { parseDrawing, type Drawing } from '../../shared/drawing';

type CoordinateCircle = Extract<Drawing, { type: 'coordinate-circle' }>;

/** Recover only an unambiguous numeric center and matching radius from the user's own request. */
export function coordinateCircleFromRequest(diagram: Drawing, request: string): CoordinateCircle | undefined {
  if (diagram.type !== 'circle' || typeof diagram.radius !== 'number') return undefined;
  if (!/\bcircle\b/i.test(request) || !/\b(?:x|y)[ -]?axis\b/i.test(request)) return undefined;
  const text = request.replace(/\\[()]/g, '');
  const numeric = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
  const pairs = [...text.matchAll(new RegExp(`\\(\\s*${numeric}\\s*,\\s*${numeric}\\s*\\)`, 'g'))];
  const center = [...text.matchAll(new RegExp(`\\bcent(?:er|re)(?:ed|d)?\\s+(?:at|of)\\s*\\(\\s*(${numeric})\\s*,\\s*(${numeric})\\s*\\)`, 'gi'))];
  const radius = [...text.matchAll(new RegExp(`\\bradius\\s*(?:of|is|=)\\s*(${numeric})(?![\\w.])`, 'gi'))];
  if (center.length !== 1 || pairs.length !== 1 || radius.length !== 1) return undefined;
  const r = Number(radius[0][1]);
  if (!Number.isFinite(r) || Math.abs(r - diagram.radius) > 1e-9 * Math.max(1, r)) return undefined;
  const result = parseDrawing(JSON.stringify({ type: 'coordinate-circle', center: [Number(center[0][1]), Number(center[0][2])], radius: r, caption: diagram.caption }));
  return result?.type === 'coordinate-circle' ? result : undefined;
}
