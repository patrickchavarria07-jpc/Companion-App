import type { Drawing } from '../../shared/drawing';
import { trim, triangleMesh } from '../diagram-geometry';

type Geometry = Extract<Drawing, { type: 'geometry' }>;
type Triangle = Extract<Drawing, { type: 'triangle' }>;
type Point = [number, number];

const numberPattern = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const labelled = new RegExp(`\\b([A-Z])\\s*(?:=|is\\s+at|at)?\\s*\\(\\s*(${numberPattern})\\s*,\\s*(${numberPattern})\\s*\\)`, 'g');
const parenthesised = new RegExp(`(?:^|[^\\w(])\\(\\s*(${numberPattern})\\s*,\\s*(${numberPattern})\\s*\\)`, 'g');

const format = (point: Point) => `(${trim(point[0], 6)}, ${trim(point[1], 6)})`;
const same = (a: Point, b: Point) => {
  const scale = 1e-6 * Math.max(1, Math.abs(a[0]), Math.abs(b[0]), Math.abs(a[1]), Math.abs(b[1]));
  return Math.abs(a[0] - b[0]) <= scale && Math.abs(a[1] - b[1]) <= scale;
};

function drawablePoints(diagram: Geometry): Point[] {
  return [
    ...(diagram.polygons ?? []).flatMap(polygon => polygon.vertices),
    ...(diagram.segments ?? []).flatMap(segment => [segment.from, segment.to]),
    ...(diagram.circles ?? []).map(circle => circle.center),
    ...(diagram.points ?? []).map(point => [point.x, point.y] as Point),
    ...(diagram.angles ?? []).flatMap(angle => [angle.vertex, angle.from, angle.to]),
  ];
}

/** The angle, in degrees, that the drawn rays of an angle primitive actually make. */
function drawnDegrees(angle: { vertex: Point; from: Point; to: Point }): number {
  const va = [angle.from[0] - angle.vertex[0], angle.from[1] - angle.vertex[1]];
  const vb = [angle.to[0] - angle.vertex[0], angle.to[1] - angle.vertex[1]];
  return Math.atan2(Math.abs(va[0] * vb[1] - va[1] * vb[0]), va[0] * vb[0] + va[1] * vb[1]) * 180 / Math.PI;
}

/** Labels that identify a single drawn point; a repeated label maps to `undefined` (ambiguous). */
function labelledPoints(diagram: Geometry): Map<string, Point | undefined> {
  const found = new Map<string, Point | undefined>();
  for (const point of diagram.points ?? []) {
    const name = point.label?.trim().match(/^([A-Z])\b/)?.[1];
    if (!name) continue;
    // Two points with the same label are ambiguous; do not claim a mismatch for them.
    found.set(name, found.has(name) ? undefined : [point.x, point.y]);
  }
  return found;
}

/**
 * Check coordinates explicitly stated in the user's question against the drawn figure.
 *
 * This is deliberately narrow: it only reads labelled parenthesised points (`A(0, 0)`, `B = (4, 0)`)
 * and parenthesised coordinate pairs (`(3, 4)`), never free prose numbers like side lengths or
 * angles. A mismatch produces a visible warning instead of a confidently wrong figure.
 */
export function geometryConsistency(diagram: Geometry, request: string): string | undefined {
  const drawn = drawablePoints(diagram);
  if (!drawn.length) return undefined;

  const named = labelledPoints(diagram);
  for (const match of request.matchAll(labelled)) {
    const [, name, x, y] = match;
    const stated: Point = [Number(x), Number(y)];
    const actual = named.get(name);
    if (named.has(name)) {
      // A single labelled point is exactly checkable; an ambiguous one is never accused.
      if (actual && !same(actual, stated)) {
        return `Check the diagram: your question places ${name} at ${format(stated)}, but the figure draws ${name} at ${format(actual)}.`;
      }
      continue;
    }
    if (!drawn.some(point => same(point, stated)) && drawn.length > 1) {
      return `Check the diagram: ${name} at ${format(stated)} from your question is not at that point in the figure.`;
    }
  }

  // A stated circle center is checked on its own: one claimed coordinate is enough evidence.
  const centers = [...request.matchAll(/\bcenter(?:ed)?\s+(?:at|on)\s*\(\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*,\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*\)/gi)]
    .map(match => [Number(match[1]), Number(match[2])] as Point);
  if (centers.length && diagram.circles?.length) {
    const drawnCenters = diagram.circles.map(circle => circle.center);
    const unmatched = centers.filter(center => !drawnCenters.some(drawnCenter => same(drawnCenter, center)));
    if (unmatched.length) {
      return `Check the diagram: your question centers the circle at ${format(unmatched[0])}, but the figure draws it at ${drawnCenters.map(center => format(center)).join(', ')}.`;
    }
  }

  const statedPoints = [...request.matchAll(parenthesised)].map(match => [Number(match[1]), Number(match[2])] as Point);
  if (statedPoints.length >= 2) {
    const missing = statedPoints.filter(point => !drawn.some(drawnPoint => same(drawnPoint, point)));
    const present = statedPoints.length - missing.length;
    if (missing.length && (present >= 2 || statedPoints.length >= 3 || missing.length === statedPoints.length)) {
      return `Check the diagram: ${format(missing[0])} from your question does not appear among the plotted points.`;
    }
  }

  // A stated angle measure is checked against the angle the drawn rays actually make.
  const angles = diagram.angles ?? [];
  const claimed = angles.map((angle, index) => {
    const match = /(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(?:°|degrees?)\s*$/i.exec(angle.label?.trim() ?? '');
    return match ? { index, degrees: Number(match[1]) } : undefined;
  }).filter(value => value !== undefined);
  for (const { index, degrees } of claimed) {
    const computed = drawnDegrees(angles[index]);
    if (Math.abs(computed - degrees) > 1) {
      return `Check the diagram: the figure labels the angle ${degrees}°, but the drawn rays make ${trim(computed, 4)}°.`;
    }
  }
  const stated = [...request.matchAll(/\b(\d+(?:\.\d+)?)\s*(?:°|degrees?)\b/gi)].map(match => Number(match[1]));
  if (angles.length && stated.length === 1 && !claimed.length && angles.every(angle => Math.abs(drawnDegrees(angle) - stated[0]) > 1)) {
    return `Check the diagram: your question asks for a ${trim(stated[0], 6)}° angle, but the drawn rays make ${trim(drawnDegrees(angles[0]), 4)}°.`;
  }
  return undefined;
}

/** Check a triangle figure against the right-triangle and leg numbers stated in the question. */
export function triangleConsistency(diagram: Triangle, request: string): string | undefined {
  const mesh = triangleMesh(diagram);
  if (!mesh) return undefined;
  if (/\bright[ -]+(?:angled?[ -]+)?triangle\b|\bhypotenuse\b/i.test(request) && !mesh.right) {
    return 'Check the diagram: the drawn sides do not make a right triangle.';
  }
  if (!mesh.accurate) return undefined;
  const legs = /\b(?:legs?|sides?)\s+(?:of\s+)?(\d+(?:\.\d+)?)\s+and\s+(\d+(?:\.\d+)?)/i.exec(request);
  if (!legs) return undefined;
  const stated = [Number(legs[1]), Number(legs[2])];
  const drawn = [mesh.lengths.a, mesh.lengths.b, mesh.lengths.c];
  const close = (value: number) => drawn.some(side => Math.abs(side - value) <= 1e-6 * Math.max(1, side, value));
  if (stated.some(value => !close(value))) {
    return `Check the diagram: your question gives legs ${trim(stated[0], 6)} and ${trim(stated[1], 6)}, but the figure draws sides ${drawn.map(value => trim(value, 6)).join(', ')}.`;
  }
  return undefined;
}
