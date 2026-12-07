import type { Drawing } from '../shared/drawing';

/**
 * Turns a diagram's numbers into figures the renderer can draw.
 *
 * Everything here is arithmetic the app does itself — no model-supplied coordinates. The point of
 * these helpers is that a 3-4-5 triangle genuinely has a 90-degree corner on screen, an 8-by-2
 * rectangle genuinely looks four times wider than it is tall, and a graph's tick marks land on round
 * numbers. Anything that cannot be drawn honestly returns undefined, and the caller falls back to a
 * schematic sketch with the labels the model gave.
 */

export type Side = number | string;

/** True when a side is a real measurement rather than a label for an unknown. */
export function isMeasurement(side: Side | undefined): side is number {
  return typeof side === 'number' && Number.isFinite(side);
}

/** The text to show on a side: the number in the diagram's unit, or the model's own label. */
export function sideText(side: Side | undefined, unit = ''): string {
  if (side === undefined) return '?';
  return isMeasurement(side) ? `${trim(side)}${unit}` : side;
}

/** Formats a number for display: no trailing zeros, and no scientific notation for ordinary sizes. */
export function trim(value: number, digits = 3): string {
  if (!Number.isFinite(value)) return '?';
  const rounded = Number(value.toPrecision(digits));
  return Math.abs(rounded) >= 1e6 || (rounded !== 0 && Math.abs(rounded) < 1e-4)
    ? rounded.toExponential(2)
    : String(rounded);
}

type Point = { x: number; y: number };

export type Mesh = {
  /**
   * Vertices by name. Side a is opposite vertex A, so it runs B→C; b runs A→C; c runs A→B. Naming
   * the vertices explicitly is what keeps each label on the side it belongs to — inferring the sides
   * from point order put the hypotenuse label on the wrong edge.
   */
  vertices: { A: Point; B: Point; C: Point };
  /** The resolved side lengths in diagram units, in `sides.a/b/c` order. */
  lengths: { a: number; b: number; c: number };
  /** Names for the sides opposite A, B and C, matching `sides.a/b/c`. */
  labels: { a: string; b: string; c: string };
  angles: { A: number; B: number; C: number };
  /** Which vertex carries the right angle, when one is claimed. */
  rightAt: 'A' | 'B' | 'C' | undefined;
  right: boolean;
  /** True when the drawn shape came from real measurements rather than a default sketch. */
  accurate: boolean;
  /**
   * Set when the figure's own statements contradict each other — e.g. sides 3, 4, 5 with `C` given
   * as 60° when it is really 90°. The figure is still drawn, but silently overriding one of the
   * reader's numbers and drawing a picture that claims to match them is worse than saying so.
   */
  conflict?: string;
};

const DEG = Math.PI / 180;

/** The angle opposite each side, by the law of cosines. */
function anglesFor(a: number, b: number, c: number): { A: number; B: number; C: number } {
  const cosA = Math.min(1, Math.max(-1, (b * b + c * c - a * a) / (2 * b * c)));
  const cosB = Math.min(1, Math.max(-1, (a * a + c * c - b * b) / (2 * a * c)));
  const A = Math.acos(cosA) / DEG;
  const B = Math.acos(cosB) / DEG;
  return { A, B, C: 180 - A - B };
}

/**
 * Resolves a triangle's sides from whatever the model knew, filling in the rest honestly.
 *
 * - Three measurements: used as given (if they satisfy the triangle inequality).
 * - Two measurements and the included angle: the third side by the law of cosines.
 * - Two or one measurement(s) and no usable angle: a right triangle is assumed only when `right` was
 *   requested; otherwise the shape is drawn with a default angle and reported as not accurate.
 */
function resolveSides(
  sides: { a: Side; b: Side; c: Side } | undefined,
  angles: { A?: unknown; B?: unknown; C?: unknown } | undefined,
  right: boolean,
): { a: number; b: number; c: number; accurate: boolean; conflict?: string } | undefined {
  const known = {
    a: isMeasurement(sides?.a) ? sides!.a as number : undefined,
    b: isMeasurement(sides?.b) ? sides!.b as number : undefined,
    c: isMeasurement(sides?.c) ? sides!.c as number : undefined,
  };
  const degrees = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

  const { a, b, c } = known;
  /**
   * Three sides fix all three angles, so any stated angle has to agree with them. A model writing
   * "a 3-4-5 right triangle with angle C = 60°" has made a mistake; drawing the 3-4-5 and printing
   * the computed 36.9/53.1/90 while the reply says 60° is the figure quietly contradicting the text.
   */
  if (a && b && c) {
    const computed = anglesFor(a, b, c);
    for (const [name, stated] of [['A', degrees(angles?.A)], ['B', degrees(angles?.B)], ['C', degrees(angles?.C)]] as const) {
      if (stated === undefined) continue;
      // One degree of slack: a rounded "37°" next to a computed 36.87° is not a contradiction.
      if (Math.abs(computed[name as 'A' | 'B' | 'C'] - stated) > 1) {
        return {
          a, b, c, accurate: true,
          conflict: `angle ${name} given as ${trim(stated)}° but the sides make it ${trim(computed[name as 'A' | 'B' | 'C'], 4)}°`,
        };
      }
    }
    // `right: true` with sides that contain no right angle at all is a contradiction worth naming,
    // rather than a request to quietly drop.
    if (right && Math.abs(computed.A - 90) > 1e-6 && Math.abs(computed.B - 90) > 1e-6 && Math.abs(computed.C - 90) > 1e-6) {
      return { a, b, c, accurate: true, conflict: 'a right angle was requested but these sides do not contain one' };
    }
    return { a, b, c, accurate: true };
  }

  // Two sides and the angle between them (the side opposite that angle is the unknown one).
  const pairs: [number | undefined, number | undefined, number | undefined, 'a' | 'b' | 'c'][] = [
    [b, c, degrees(angles?.A), 'a'],
    [a, c, degrees(angles?.B), 'b'],
    [a, b, degrees(angles?.C), 'c'],
  ];
  for (const [first, second, included, missing] of pairs) {
    if (first && second && included && included > 0 && included < 180) {
      const opposite = Math.sqrt(Math.max(0, first ** 2 + second ** 2 - 2 * first * second * Math.cos(included * DEG)));
      if (opposite > 0) return { ...known, [missing]: opposite, accurate: true } as { a: number; b: number; c: number; accurate: boolean };
    }
  }

  // One side and one adjacent angle: use the sine rule when a right angle is involved.
  if (right) {
    // Treat the two known sides as the legs when both exist; otherwise complete a 3-4-5-free figure.
    if (a && b) return { a, b, c: Math.hypot(a, b), accurate: true };
    /*
     * `c` is the hypotenuse opposite the requested right angle at C, so it has to be the longest
     * side. A hypotenuse that is not longer than a leg is a contradiction in the input, not a
     * triangle to paper over: the old `|| 1` fallback invented a side and still claimed the figure
     * was measured, leaving a right-angle square on a corner that was not 90°.
     */
    if (a && c) {
      if (c <= a) return undefined;
      return { a, b: Math.sqrt(c * c - a * a), c, accurate: true };
    }
    if (b && c) {
      if (c <= b) return undefined;
      return { a: Math.sqrt(c * c - b * b), b, c, accurate: true };
    }
    if (a) return { a, b: a, c: a * Math.SQRT2, accurate: true };
    if (b) return { a: b, b, c: b * Math.SQRT2, accurate: true };
    if (c) return { a: c / Math.SQRT2, b: c / Math.SQRT2, c, accurate: true };
  }

  // Not enough to be exact: draw a proportional sketch and say so. A legacy, label-only figure lands
  // here too, and must still sketch rather than disappear.
  if (a && b) return { a, b, c: Math.sqrt(a * a + b * b - a * b), accurate: false };
  if (a && c) return { a, b: c * 0.8, c, accurate: false };
  if (b && c) return { a: b * 0.8, b, c, accurate: false };
  if (a) return { a, b: a, c: a, accurate: false };
  /*
   * A right angle was asked for but no side is a measurement (the legacy label-only form). Honour
   * the request with a right-triangle sketch: putting the square on the 60° corner of the default
   * equilateral sketch claimed a right angle the picture did not have.
   */
  if (right) return { a: 4, b: 4, c: 4 * Math.SQRT2, accurate: false };
  return { a: 4, b: 4, c: 4, accurate: false };
}

/**
 * Builds drawable points for a triangle: a at the top-left going down, b along the bottom, c sloping
 * back up — the conventional textbook layout — then scaled to fill the view box.
 */
export function triangleMesh(drawing: Extract<Drawing, { type: 'triangle' }>): Mesh | undefined {
  const requestedRight = drawing.right === true || drawing.angles?.C === 90;
  const resolved = resolveSides(drawing.sides, drawing.angles, Boolean(requestedRight));
  if (!resolved) return undefined;

  const { accurate } = resolved;
  const { a, b, c } = resolved;
  // Reject impossible figures rather than drawing a bent line.
  if (!(a > 0) || !(b > 0) || !(c > 0)) return undefined;
  if (a + b <= c || a + c <= b || b + c <= a) return undefined;

  const angles = anglesFor(a, b, c);
  /**
   * Where the right angle actually is, from the resolved sides. A requested `right: true` (or
   * `angles.C === 90`) is a claim about the input, not licence to put a square on a corner that is
   * not 90°: the marker only ever goes where the geometry puts it.
   */
  const rightVertex: 'A' | 'B' | 'C' | undefined = Math.abs(angles.A - 90) < 1e-6
    ? 'A'
    : Math.abs(angles.B - 90) < 1e-6 ? 'B' : Math.abs(angles.C - 90) < 1e-6 ? 'C' : undefined;

  /*
   * Layout. Vertex C is where sides a and b meet, so it goes at the origin; vertex B is `a` away
   * along the vertical axis and vertex A is `b` away along the horizontal one. With A, B, C named,
   * the renderer can label side a on B→C, b on A→C and c on A→B without guessing.
   */
  let points: [Point, Point, Point];
  if (Math.abs(resolved.c - Math.hypot(a, b)) < 1e-6 * Math.max(1, a, b) || Math.abs(angles.C - 90) < 1e-6) {
    // Right angle at C: leg a up from C to B, leg b across from C to A, hypotenuse c from A to B.
    points = [{ x: b, y: 0 }, { x: 0, y: a }, { x: 0, y: 0 }];
  } else {
    const cAngle = angles.C * DEG;
    // C at the origin, A along the horizontal, B at angle C from C at distance a.
    points = [{ x: b, y: 0 }, { x: a * Math.cos(cAngle), y: -a * Math.sin(cAngle) }, { x: 0, y: 0 }];
  }

  // Rotate if asked, then normalise into a 0-based box.
  const spin = (drawing.orientation ?? 0) * DEG;
  if (spin) {
    const cos = Math.cos(spin), sin = Math.sin(spin);
    points = points.map(p => ({ x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos })) as [Point, Point, Point];
  }
  const minX = Math.min(...points.map(p => p.x));
  const minY = Math.min(...points.map(p => p.y));
  points = points.map(p => ({ x: p.x - minX, y: p.y - minY })) as [Point, Point, Point];

  return {
    vertices: { A: points[0], B: points[1], C: points[2] },
    lengths: { a, b, c },
    ...(resolved.conflict ? { conflict: resolved.conflict } : {}),
    labels: {
      a: sideText(drawing.sides?.a ?? drawing.a),
      b: sideText(drawing.sides?.b ?? drawing.b),
      c: sideText(drawing.sides?.c ?? drawing.c),
    },
    angles,
    rightAt: rightVertex,
    /*
     * The marker is drawn only where the resolved sides really make a 90° corner. An explicit
     * `right: true` on a label-only figure is honoured with a right-triangle sketch, so it counts
     * even though that sketch is not measured; an invented angle on an ordinary sketch does not.
     */
    right: rightVertex !== undefined && (accurate || requestedRight),
    accurate,
  };
}

/**
 * The drawing scale shared by geometry figures.
 *
 * Figures used to be scaled to fill their own box, so a 6-8-10 triangle came out exactly the same
 * size as a 3-4-5 — "drawn to scale" that only held within one picture and lied between pictures.
 * Every geometry figure now maps the diagram's own units through the same pixels-per-unit, so a
 * double-sized shape is drawn double-sized, and two figures in one reply can be compared by eye.
 */
export const GEOMETRY_SCALE = {
  /**
   * View-box pixels per diagram unit. Every figure shares it, so relative sizes stay honest. Sized so
   * an ordinary school figure fills its card: a 3-4-5 is about 200 px across the hypotenuse, and a
   * 6-8-10 about 400 px, rather than sitting small in the middle of a mostly empty frame.
   */
  pxPerUnit: 40,
  /**
   * Longest drawn side, in pixels. Chosen so the double-size versions of ordinary school figures still
   * get their full scale — a 6-8-10 triangle and an 8x2 rectangle both land inside it — while a much
   * larger figure shrinks uniformly instead of overflowing the 480-unit-wide box.
   */
  maxSpan: 400,
  /** Smallest drawn span, so a tiny figure (millimetres) is still visible. */
  minSpan: 36,
};

/**
 * The pixel length one diagram unit maps to, given this figure's longest span.
 *
 * Every figure uses the same pixels-per-unit, so a 6-8-10 is drawn twice the size of a 3-4-5. Past
 * the point where a figure would overflow its view box (about 11 units of longest side) the scale
 * shrinks, because a figure that doesn't fit is worse than one that isn't to scale with its
 * neighbour. Beyond that ceiling figures stop growing — the honest limit of a fixed-size picture.
 */
export function unitsScale(spans: number[]): number {
  const longest = Math.max(...spans.filter(span => Number.isFinite(span) && span > 0), 0);
  const natural = GEOMETRY_SCALE.pxPerUnit;
  if (!longest) return natural;
  /*
   * Shrinking is sub-linear (`maxSpan / sqrt(span)`), not an exact fit: an exact fit would make every
   * large figure the same size again — a 16-wide rectangle and an 8-wide one would both be drawn
   * across the whole box. A square-root falloff keeps a bigger figure drawn bigger, which is the
   * property that matters, and the hard ceiling below keeps it inside the view box besides.
   */
  const fitted = GEOMETRY_SCALE.maxSpan / Math.sqrt(longest);
  return Math.min(natural, fitted, GEOMETRY_SCALE.maxSpan / longest);
}

/**
 * Places a shape at a fixed pixels-per-unit scale, centred in the box.
 *
 * This is not normalised: passing the same scale for two figures makes their drawn sizes
 * comparable, which is the whole point of a scale drawing.
 */
export function placeWithScale(
  points: Point[],
  scale: number,
  box: { width: number; height: number },
) {
  const minX = Math.min(...points.map(p => p.x));
  const maxX = Math.max(...points.map(p => p.x));
  const minY = Math.min(...points.map(p => p.y));
  const maxY = Math.max(...points.map(p => p.y));
  const offsetX = (box.width - (maxX - minX) * scale) / 2;
  const offsetY = (box.height - (maxY - minY) * scale) / 2;
  return (p: Point): Point => ({
    x: offsetX + (p.x - minX) * scale,
    y: box.height - offsetY - (p.y - minY) * scale,
  });
}

/**
 * Chooses round tick values covering a range: 0, 1, 2, 3 … or 0, 0.5, 1 … rather than 0.37 steps.
 * Using a "nice" step is what makes a graph readable, and it is why the tick labels are trustworthy.
 */
export function ticks(from: number, to: number, target = 6): number[] {
  const span = to - from;
  if (!(span > 0)) return [];
  const rough = span / target;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const normalised = rough / magnitude;
  const step = (normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 5 ? 5 : 10) * magnitude;
  const first = Math.ceil(from / step) * step;
  const values: number[] = [];
  for (let value = first; value <= to + step * 1e-6 && values.length < 40; value += step) {
    // Kill floating-point drift such as 0.30000000000000004.
    values.push(Number(value.toPrecision(12)) + 0);
  }
  return values;
}
