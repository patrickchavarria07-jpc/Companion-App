/** Bounded, declarative Cartesian geometry. No model-supplied markup or CSS. */
export type GeometryPoint = [number, number];
export type Geometry = {
  type: 'geometry';
  viewport?: { xMin: number; xMax: number; yMin: number; yMax: number; showGrid?: boolean; showAxes?: boolean };
  polygons?: { vertices: GeometryPoint[]; label?: string; fill?: string; stroke?: string }[];
  segments?: { from: GeometryPoint; to: GeometryPoint; label?: string; dashed?: boolean; rightAngle?: boolean }[];
  circles?: { center: GeometryPoint; radius: number; label?: string; dashed?: boolean }[];
  points?: { x: number; y: number; label?: string }[];
  caption?: string;
};
type Result = { value: Geometry; error?: never } | { value?: never; error: string };
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const dangerous = /^(url|href|src|srcset|image|img|svg|markup|html|action|formaction|style|on[a-z]*|dangerouslysetinnerhtml|innerhtml|__proto__|constructor|prototype)$/i;
const safeKeys = (value: Record<string, unknown>) => Object.keys(value).every(key => !dangerous.test(key));
const scalar = (value: unknown): number | undefined => {
  if (typeof value === 'string') {
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return undefined;
    value = Number(value);
  }
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 10000 ? value : undefined;
};
export const geometryCoordinate = (value: unknown): GeometryPoint | undefined => {
  let a: unknown, b: unknown;
  if (Array.isArray(value) && value.length === 2) [a, b] = value;
  else if (object(value) && safeKeys(value)) { a = value.x; b = value.y; }
  else return undefined;
  const x = scalar(a), y = scalar(b);
  return x === undefined || y === undefined ? undefined : [x, y];
};
// Line breaks are common in generated labels. Flatten them before validation and
// rendering; do not admit other controls, markup, or oversized input.
const label = (value: unknown, max = 80): string | undefined => {
  if (typeof value !== 'string' || value.length > max) return undefined;
  const text = value.replace(/\r\n|\r|\n/g, ' ');
  return text.trim() && !/[<>]/.test(text) && !Array.from(text).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ? text.trim() : undefined;
};
// Accept literal colors only, never SVG paint servers, CSS variables or arbitrary CSS.
export const geometryColor = (value: unknown): boolean => {
  if (typeof value !== 'string' || value.length > 80) return false;
  const text = value.trim();
  if (/^(?:#[0-9a-f]{3}|#[0-9a-f]{4}|#[0-9a-f]{6}|#[0-9a-f]{8}|black|white|red|blue|green|yellow|orange|purple|gray|grey|none|transparent)$/i.test(text)) return true;
  const match = text.match(/^(rgb|rgba)\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*((?:0(?:\.\d+)?|1(?:\.0+)?|\.\d+))\s*)?\)$/i);
  if (!match || (match[1].toLowerCase() === 'rgba') !== (match[5] !== undefined)) return false;
  return match.slice(2, 5).every(channel => Number(channel) <= 255);
};
const different = (a: GeometryPoint, b: GeometryPoint) => a[0] !== b[0] || a[1] !== b[1];

export function parseGeometry(value: unknown): Result {
  if (!object(value) || value.type !== 'geometry' || !safeKeys(value)) return { error: 'Geometry contains an unsafe or invalid object.' };
  const out: Geometry = { type: 'geometry' };
  if (value.caption !== undefined) {
    if (!label(value.caption, 160)) return { error: 'Geometry caption must be plain text.' };
    out.caption = label(value.caption, 160);
  }
  if (value.viewport !== undefined) {
    if (!object(value.viewport) || !safeKeys(value.viewport)) return { error: 'Viewport must be a safe object.' };
    const v = value.viewport, xMin = scalar(v.xMin), xMax = scalar(v.xMax), yMin = scalar(v.yMin), yMax = scalar(v.yMax);
    if (xMin === undefined || xMax === undefined || yMin === undefined || yMax === undefined || xMax - xMin < 0.001 || yMax - yMin < 0.001) return { error: 'Viewport must contain finite ascending x and y bounds.' };
    if ((v.showGrid !== undefined && typeof v.showGrid !== 'boolean') || (v.showAxes !== undefined && typeof v.showAxes !== 'boolean')) return { error: 'Viewport grid and axes options must be booleans.' };
    out.viewport = { xMin, xMax, yMin, yMax, ...(v.showGrid !== undefined ? { showGrid: v.showGrid as boolean } : {}), ...(v.showAxes !== undefined ? { showAxes: v.showAxes as boolean } : {}) };
  }
  if (value.polygons !== undefined) {
    if (!Array.isArray(value.polygons) || value.polygons.length > 12) return { error: 'Polygons must be a list of at most 12 items.' };
    out.polygons = [];
    for (const p of value.polygons) {
      if (!object(p) || !safeKeys(p) || !Array.isArray(p.vertices) || p.vertices.length < 3 || p.vertices.length > 80) return { error: 'Each polygon needs 3–80 vertices.' };
      const vertices = p.vertices.map(geometryCoordinate);
      if (vertices.some(v => !v)) return { error: 'Polygon vertices must contain finite coordinate pairs.' };
      const coords = vertices as GeometryPoint[];
      if (coords.some((v, i) => !different(v, coords[(i + 1) % coords.length]))) return { error: 'A polygon cannot have consecutive identical vertices.' };
      const area = coords.reduce((sum, v, i) => sum + v[0] * coords[(i + 1) % coords.length][1] - coords[(i + 1) % coords.length][0] * v[1], 0);
      if (Math.abs(area) < 1e-9) return { error: 'A polygon must have nonzero area.' };
      if ((p.label !== undefined && !label(p.label)) || (p.fill !== undefined && !geometryColor(p.fill)) || (p.stroke !== undefined && (!geometryColor(p.stroke) || typeof p.stroke === 'string' && p.stroke.trim().toLowerCase() === 'none'))) return { error: 'Polygon label or color is invalid.' };
      out.polygons.push({ vertices: coords, ...(p.label !== undefined ? { label: label(p.label)! } : {}), ...(p.fill !== undefined ? { fill: p.fill as string } : {}), ...(p.stroke !== undefined ? { stroke: p.stroke as string } : {}) });
    }
  }
  if (value.segments !== undefined) {
    if (!Array.isArray(value.segments) || value.segments.length > 80) return { error: 'Segments must be a list of at most 80 items.' };
    out.segments = [];
    for (const s of value.segments) {
      if (!object(s) || !safeKeys(s)) return { error: 'Segment must be a safe object.' };
      const from = geometryCoordinate(s.from), to = geometryCoordinate(s.to);
      if (!from || !to || !different(from, to)) return { error: 'Each segment needs two distinct finite endpoints.' };
      if ((s.label !== undefined && !label(s.label)) || (s.dashed !== undefined && typeof s.dashed !== 'boolean') || (s.rightAngle !== undefined && typeof s.rightAngle !== 'boolean')) return { error: 'Segment label and options are invalid.' };
      out.segments.push({ from, to, ...(s.label !== undefined ? { label: label(s.label)! } : {}), ...(s.dashed !== undefined ? { dashed: s.dashed as boolean } : {}), ...(s.rightAngle !== undefined ? { rightAngle: s.rightAngle as boolean } : {}) });
    }
  }
  if (value.circles !== undefined) {
    if (!Array.isArray(value.circles) || value.circles.length > 20) return { error: 'Circles must be a list of at most 20 items.' };
    out.circles = [];
    for (const c of value.circles) {
      if (!object(c) || !safeKeys(c)) return { error: 'Circle must be a safe object.' };
      const center = geometryCoordinate(c.center), radius = scalar(c.radius);
      if (!center || radius === undefined || radius < 0.001) return { error: 'Circle needs a finite center and positive radius.' };
      if ((c.label !== undefined && !label(c.label)) || (c.dashed !== undefined && typeof c.dashed !== 'boolean')) return { error: 'Circle label or options are invalid.' };
      out.circles.push({ center, radius, ...(c.label !== undefined ? { label: label(c.label)! } : {}), ...(c.dashed !== undefined ? { dashed: c.dashed as boolean } : {}) });
    }
  }
  if (value.points !== undefined) {
    if (!Array.isArray(value.points) || value.points.length > 100) return { error: 'Points must be a list of at most 100 items.' };
    out.points = [];
    for (const p of value.points) {
      const coords = geometryCoordinate(p);
      if (!coords || (object(p) && p.label !== undefined && !label(p.label))) return { error: 'Point needs finite coordinates and an optional plain-text label.' };
      out.points.push({ x: coords[0], y: coords[1], ...(object(p) && p.label !== undefined ? { label: label(p.label)! } : {}) });
    }
  }
  if (!(out.polygons?.length || out.segments?.length || out.circles?.length || out.points?.length)) return { error: 'Geometry needs at least one drawable primitive.' };
  return { value: out };
}
