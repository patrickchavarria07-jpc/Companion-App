/** Bounded, declarative Cartesian geometry. No model-supplied markup or CSS. */
export type GeometryPoint = [number, number];
export type GeometryConstruction = {
  operation: 'regular-polygon' | 'median' | 'perpendicular-bisector' | 'circumcircle' | 'arc' | 'sector' | 'transform' | 'unit-circle';
  center?: GeometryPoint;
  radius?: number;
  sides?: number;
  rotation?: number;
  vertices?: GeometryPoint[];
  from?: number | GeometryPoint;
  to?: GeometryPoint;
  vertex?: number;
  length?: number;
  label?: string;
  transformedLabel?: string;
  centerLabel?: string;
  fill?: string;
  stroke?: string;
  dashed?: boolean;
  startAngle?: number;
  endAngle?: number;
  transform?: 'rotate' | 'translate' | 'dilate' | 'similarity';
  angle?: number;
  factor?: number;
  by?: GeometryPoint;
  showConnections?: boolean;
  showSpecialAngles?: boolean;
};
export type Geometry = {
  type: 'geometry';
  /** Declared construction inputs; parseGeometry compiles them to the primitive lists below. */
  constructions?: GeometryConstruction[];
  viewport?: { xMin: number; xMax: number; yMin: number; yMax: number; showGrid?: boolean; showAxes?: boolean };
  polygons?: { vertices: GeometryPoint[]; label?: string; fill?: string; stroke?: string }[];
  segments?: { from: GeometryPoint; to: GeometryPoint; label?: string; dashed?: boolean; rightAngle?: boolean }[];
  circles?: { center: GeometryPoint; radius: number; label?: string; dashed?: boolean }[];
  points?: { x: number; y: number; label?: string }[];
  angles?: { vertex: GeometryPoint; from: GeometryPoint; to: GeometryPoint; label?: string }[];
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
// Flatten line breaks and treat blank optional labels as absent. Keep rejecting
// other controls, markup, and oversized input, even when it would trim to blank.
const label = (value: unknown, max = 80): string | undefined => {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > max) return undefined;
  const text = value.replace(/\r\n|\r|\n/g, ' ');
  return !/[<>]/.test(text) && !Array.from(text).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ? text.trim() : undefined;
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

/** Construction input is data only; every generated coordinate remains inside the existing bounds. */
function safeConstructionPoint(point: GeometryPoint): GeometryPoint | undefined {
  return Number.isFinite(point[0]) && Number.isFinite(point[1]) && Math.abs(point[0]) <= 10000 && Math.abs(point[1]) <= 10000 ? point : undefined;
}

function constructionTriangle(value: unknown): GeometryPoint[] | undefined {
  if (!Array.isArray(value) || value.length !== 3) return undefined;
  const vertices = value.map(geometryCoordinate);
  if (vertices.some(point => !point)) return undefined;
  const triangle = vertices as GeometryPoint[];
  const area = triangle.reduce((sum, point, index) => {
    const next = triangle[(index + 1) % 3];
    return sum + point[0] * next[1] - next[0] * point[1];
  }, 0);
  return Math.abs(area) > 1e-8 && triangle.every(safeConstructionPoint) ? triangle : undefined;
}

function constructionPolygon(value: unknown): GeometryPoint[] | undefined {
  if (!Array.isArray(value) || value.length < 3 || value.length > 80) return undefined;
  const vertices = value.map(geometryCoordinate);
  if (vertices.some(point => !point)) return undefined;
  const polygon = vertices as GeometryPoint[];
  if (polygon.some((point, index) => !different(point, polygon[(index + 1) % polygon.length]))) return undefined;
  const area = polygon.reduce((sum, point, index) => {
    const next = polygon[(index + 1) % polygon.length];
    return sum + point[0] * next[1] - next[0] * point[1];
  }, 0);
  return Math.abs(area) > 1e-8 && polygon.every(safeConstructionPoint) ? polygon : undefined;
}

function constructionLabel(value: unknown): string | undefined {
  return label(value, 80);
}

function constructionColor(value: unknown): boolean {
  return value === undefined || geometryColor(value);
}

function arcPoints(center: GeometryPoint, radius: number, start: number, end: number): GeometryPoint[] | undefined {
  const span = end - start;
  if (!(span > 0) || span > 360 || radius <= 0) return undefined;
  const count = Math.max(2, Math.min(36, Math.ceil(span / 10)));
  const points = Array.from({ length: count + 1 }, (_, index) => {
    const angle = (start + span * index / count) * Math.PI / 180;
    return safeConstructionPoint([center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)]);
  });
  return points.every(point => point) ? points as GeometryPoint[] : undefined;
}

/** Compile the bounded construction list into the same primitives accepted by Geometry. */
function appendConstructions(value: Record<string, unknown>, out: Geometry): string | undefined {
  if (value.constructions === undefined) return undefined;
  if (!Array.isArray(value.constructions) || value.constructions.length < 1 || value.constructions.length > 8) return 'Constructions must contain 1–8 operations.';
  const polygons = out.polygons ??= [], segments = out.segments ??= [], circles = out.circles ??= [], points = out.points ??= [];
  const addPolygon = (vertices: GeometryPoint[], item: Record<string, unknown>, transformed = false) => {
    if (vertices.length < 3 || !vertices.every(point => safeConstructionPoint(point))
      || vertices.some((point, index) => !different(point, vertices[(index + 1) % vertices.length]))) return false;
    const area = vertices.reduce((sum, point, index) => {
      const next = vertices[(index + 1) % vertices.length];
      return sum + point[0] * next[1] - next[0] * point[1];
    }, 0);
    if (!Number.isFinite(area) || Math.abs(area) < 1e-8) return false;
    const text = constructionLabel(transformed ? item.transformedLabel : item.label);
    if (text === undefined || !constructionColor(item.fill) || !constructionColor(item.stroke)) return false;
    polygons.push({ vertices, ...(text ? { label: text } : {}), ...(item.fill !== undefined ? { fill: item.fill as string } : {}), ...(item.stroke !== undefined ? { stroke: item.stroke as string } : {}) });
    return true;
  };
  const addSegment = (from: GeometryPoint, to: GeometryPoint, text?: string, dashed = false) => {
    if (!safeConstructionPoint(from) || !safeConstructionPoint(to) || !different(from, to)) return false;
    segments.push({ from, to, ...(text ? { label: text } : {}), ...(dashed ? { dashed: true } : {}) });
    return true;
  };
  const addPoint = (point: GeometryPoint, text?: string) => {
    if (!safeConstructionPoint(point)) return false;
    points.push({ x: point[0], y: point[1], ...(text ? { label: text } : {}) });
    return true;
  };

  for (const raw of value.constructions) {
    if (!object(raw) || !safeKeys(raw) || typeof raw.operation !== 'string') return 'Each construction needs a safe operation.';
    if (['dashed', 'showConnections', 'showSpecialAngles'].some(key => raw[key] !== undefined && typeof raw[key] !== 'boolean')) return 'Construction display options must be booleans.';
    const item = raw, operation = raw.operation.toLowerCase();
    if (operation === 'regular-polygon') {
      const center = geometryCoordinate(item.center ?? [0, 0]), radius = scalar(item.radius), sides = item.sides, rotation = scalar(item.rotation ?? 0);
      if (!center || radius === undefined || radius <= 0 || !Number.isInteger(sides) || (sides as number) < 3 || (sides as number) > 12 || rotation === undefined) return 'Regular polygon needs a center, positive radius, 3–12 sides, and optional rotation.';
      const text = constructionLabel(item.label);
      if (text === undefined || !constructionColor(item.fill) || !constructionColor(item.stroke)) return 'Regular polygon label or color is invalid.';
      const vertices = Array.from({ length: sides as number }, (_, index) => {
        const angle = (rotation + index * 360 / (sides as number)) * Math.PI / 180;
        return safeConstructionPoint([center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)]);
      });
      if (!vertices.every(point => point) || !addPolygon(vertices as GeometryPoint[], item)) return 'Regular polygon coordinates are outside the supported bounds.';
    } else if (operation === 'median') {
      const triangle = constructionTriangle(item.vertices), from = item.from ?? item.vertex;
      if (!triangle || (from !== undefined && (!Number.isInteger(from) || (from as number) < 0 || (from as number) > 2))) return 'Median needs three non-collinear vertices and an optional vertex index 0–2.';
      const indices = from === undefined ? [0, 1, 2] : [from as number];
      if (!addPolygon(triangle, item)) return 'Median triangle label or color is invalid.';
      for (const index of indices) {
        const vertex = triangle[index], a = triangle[(index + 1) % 3], b = triangle[(index + 2) % 3];
        const midpoint: GeometryPoint = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const text = indices.length === 1 ? constructionLabel(item.label) : undefined;
        if (text === undefined || !addSegment(vertex, midpoint, text) || !addPoint(midpoint, indices.length === 1 ? 'Midpoint' : undefined)) return 'Median geometry is invalid.';
      }
    } else if (operation === 'perpendicular-bisector') {
      const from = geometryCoordinate(item.from), to = geometryCoordinate(item.to);
      if (!from || !to || !different(from, to)) return 'Perpendicular bisector needs two distinct endpoints.';
      const length = scalar(item.length ?? Math.max(4, Math.hypot(to[0] - from[0], to[1] - from[1]) * 2));
      if (length === undefined || length <= 0) return 'Perpendicular bisector length must be positive.';
      const midpoint: GeometryPoint = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      const dx = to[0] - from[0], dy = to[1] - from[1], distance = Math.hypot(dx, dy), half = length / 2;
      const perpendicular: GeometryPoint = [-dy / distance * half, dx / distance * half];
      const a = safeConstructionPoint([midpoint[0] - perpendicular[0], midpoint[1] - perpendicular[1]]), b = safeConstructionPoint([midpoint[0] + perpendicular[0], midpoint[1] + perpendicular[1]]);
      const text = constructionLabel(item.label);
      if (!a || !b || text === undefined || !addSegment(from, to) || !addSegment(a, b, text, item.dashed !== false) || !addPoint(midpoint, 'Midpoint')) return 'Perpendicular bisector geometry is invalid.';
    } else if (operation === 'circumcircle') {
      const triangle = constructionTriangle(item.vertices);
      if (!triangle) return 'Circumcircle needs three non-collinear vertices.';
      const [a, b, c] = triangle, denominator = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
      if (Math.abs(denominator) < 1e-8) return 'Circumcircle is undefined for collinear vertices.';
      const a2 = a[0] ** 2 + a[1] ** 2, b2 = b[0] ** 2 + b[1] ** 2, c2 = c[0] ** 2 + c[1] ** 2;
      const center: GeometryPoint = [
        (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / denominator,
        (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / denominator,
      ];
      const safeCenter = safeConstructionPoint(center), radius = safeCenter ? Math.hypot(a[0] - center[0], a[1] - center[1]) : undefined;
      const text = constructionLabel(item.label), centerText = constructionLabel(item.centerLabel);
      if (!safeCenter || radius === undefined || !Number.isFinite(radius) || radius <= 0 || radius > 10000 || text === undefined || centerText === undefined) return 'Circumcircle geometry or label is invalid.';
      if (!addPolygon(triangle, item) || !addPoint(safeCenter, centerText || 'Circumcenter')) return 'Circumcircle could not be added.';
      circles.push({ center: safeCenter, radius, ...(text ? { label: text } : {}) });
    } else if (operation === 'arc' || operation === 'sector') {
      const center = geometryCoordinate(item.center ?? [0, 0]), radius = scalar(item.radius), start = scalar(item.startAngle), end = scalar(item.endAngle);
      if (!center || radius === undefined || radius <= 0 || start === undefined || end === undefined) return `${operation} needs a center, positive radius, and start/end angles.`;
      const arc = arcPoints(center, radius, start, end);
      if (!arc) return `${operation} needs an angle span greater than 0 and at most 360 degrees.`;
      const text = constructionLabel(item.label);
      if (text === undefined || !constructionColor(item.fill) || !constructionColor(item.stroke)) return `${operation} label or color is invalid.`;
      if (operation === 'sector') {
        if (end - start >= 360 || !addPolygon([center, ...arc], item)) return 'A sector needs an angle span smaller than 360 degrees.';
      } else {
        const dashed = item.dashed === true;
        for (let index = 1; index < arc.length; index++) if (!addSegment(arc[index - 1], arc[index], undefined, dashed)) return 'Arc geometry is invalid.';
        if (text) {
          const middle = arc[Math.floor(arc.length / 2)];
          if (!addPoint(middle, text)) return 'Arc label could not be placed.';
        }
      }
    } else if (operation === 'transform') {
      const vertices = constructionPolygon(item.vertices), center = geometryCoordinate(item.center ?? [0, 0]);
      const kind = typeof item.transform === 'string' ? item.transform.toLowerCase() : '';
      if (!vertices || !center || !['rotate', 'translate', 'dilate', 'similarity'].includes(kind)) return 'Transform needs vertices, a center, and rotate, translate, dilate, or similarity.';
      const angle = scalar(item.angle ?? 0), factor = scalar(item.factor ?? 1), by = item.by === undefined ? [0, 0] as GeometryPoint : geometryCoordinate(item.by);
      if (angle === undefined || factor === undefined || factor <= 0 || !by) return 'Transform angle, scale, or translation is invalid.';
      const radians = angle * Math.PI / 180, cosine = Math.cos(radians), sine = Math.sin(radians);
      const transformed = vertices.map(point => {
        let x = point[0] - center[0], y = point[1] - center[1];
        if (kind === 'dilate' || kind === 'similarity') { x *= factor; y *= factor; }
        if (kind === 'rotate' || kind === 'similarity') [x, y] = [x * cosine - y * sine, x * sine + y * cosine];
        const result: GeometryPoint = kind === 'translate' ? [point[0] + by[0], point[1] + by[1]] : [center[0] + x + (kind === 'similarity' ? by[0] : 0), center[1] + y + (kind === 'similarity' ? by[1] : 0)];
        return safeConstructionPoint(result);
      });
      if (!transformed.every(point => point) || !addPolygon(vertices, item) || !addPolygon(transformed as GeometryPoint[], item, true)) return 'Transformed coordinates are outside the supported bounds.';
      if (item.showConnections === true) for (let index = 0; index < vertices.length; index++) if (!addSegment(vertices[index], transformed[index] as GeometryPoint, undefined, true)) return 'Transform connectors are invalid.';
    } else if (operation === 'unit-circle') {
      const center = geometryCoordinate(item.center ?? [0, 0]), special = item.showSpecialAngles;
      if (!center || (special !== undefined && typeof special !== 'boolean')) return 'Unit circle center or special-angle option is invalid.';
      const text = constructionLabel(item.label);
      if (text === undefined) return 'Unit circle label is invalid.';
      circles.push({ center, radius: 1, ...(text ? { label: text } : {}) });
      if (!addSegment([center[0] - 2, center[1]], [center[0] + 2, center[1]]) || !addSegment([center[0], center[1] - 2], [center[0], center[1] + 2])) return 'Unit circle axes are invalid.';
      if (special !== false) {
        const cardinals: [GeometryPoint, string][] = [ [[1, 0], '0'], [[0, 1], 'π/2'], [[-1, 0], 'π'], [[0, -1], '3π/2'] ];
        for (const [point, name] of cardinals) if (!addPoint([center[0] + point[0], center[1] + point[1]], name)) return 'Unit circle points are invalid.';
      }
    } else return `Unknown construction operation: ${operation}.`;
  }
  if (polygons.length > 12 || segments.length > 80 || circles.length > 20 || points.length > 100) return 'Constructions exceed the geometry primitive limits.';
  return undefined;
}

export function parseGeometry(value: unknown): Result {
  if (!object(value) || value.type !== 'geometry' || !safeKeys(value)) return { error: 'Geometry contains an unsafe or invalid object.' };
  const out: Geometry = { type: 'geometry' };
  const caption = label(value.caption, 160);
  if (caption === undefined) return { error: 'Geometry caption must be plain text.' };
  if (caption) out.caption = caption;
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
      const text = label(p.label);
      if (text === undefined || (p.fill !== undefined && !geometryColor(p.fill)) || (p.stroke !== undefined && (!geometryColor(p.stroke) || typeof p.stroke === 'string' && p.stroke.trim().toLowerCase() === 'none'))) return { error: 'Polygon label or color is invalid.' };
      out.polygons.push({ vertices: coords, ...(text ? { label: text } : {}), ...(p.fill !== undefined ? { fill: p.fill as string } : {}), ...(p.stroke !== undefined ? { stroke: p.stroke as string } : {}) });
    }
  }
  if (value.segments !== undefined) {
    if (!Array.isArray(value.segments) || value.segments.length > 80) return { error: 'Segments must be a list of at most 80 items.' };
    out.segments = [];
    for (const s of value.segments) {
      if (!object(s) || !safeKeys(s)) return { error: 'Segment must be a safe object.' };
      const from = geometryCoordinate(s.from), to = geometryCoordinate(s.to);
      if (!from || !to || !different(from, to)) return { error: 'Each segment needs two distinct finite endpoints.' };
      const text = label(s.label);
      if (text === undefined || (s.dashed !== undefined && typeof s.dashed !== 'boolean') || (s.rightAngle !== undefined && typeof s.rightAngle !== 'boolean')) return { error: 'Segment label and options are invalid.' };
      out.segments.push({ from, to, ...(text ? { label: text } : {}), ...(s.dashed !== undefined ? { dashed: s.dashed as boolean } : {}), ...(s.rightAngle !== undefined ? { rightAngle: s.rightAngle as boolean } : {}) });
    }
  }
  if (value.circles !== undefined) {
    if (!Array.isArray(value.circles) || value.circles.length > 20) return { error: 'Circles must be a list of at most 20 items.' };
    out.circles = [];
    for (const c of value.circles) {
      if (!object(c) || !safeKeys(c)) return { error: 'Circle must be a safe object.' };
      const center = geometryCoordinate(c.center), radius = scalar(c.radius);
      if (!center || radius === undefined || radius < 0.001) return { error: 'Circle needs a finite center and positive radius.' };
      const text = label(c.label);
      if (text === undefined || (c.dashed !== undefined && typeof c.dashed !== 'boolean')) return { error: 'Circle label or options are invalid.' };
      out.circles.push({ center, radius, ...(text ? { label: text } : {}), ...(c.dashed !== undefined ? { dashed: c.dashed as boolean } : {}) });
    }
  }
  if (value.points !== undefined) {
    if (!Array.isArray(value.points) || value.points.length > 100) return { error: 'Points must be a list of at most 100 items.' };
    out.points = [];
    for (const p of value.points) {
      const coords = geometryCoordinate(p);
      const text = label(object(p) ? p.label : undefined);
      if (!coords || text === undefined) return { error: 'Point needs finite coordinates and an optional plain-text label.' };
      out.points.push({ x: coords[0], y: coords[1], ...(text ? { label: text } : {}) });
    }
  }
  if (value.angles !== undefined) {
    if (!Array.isArray(value.angles) || value.angles.length > 80) return { error: 'Angles must be a list of at most 80 items.' };
    out.angles = [];
    for (const a of value.angles) {
      if (!object(a) || !safeKeys(a)) return { error: 'Angle must be a safe object.' };
      const vertex = geometryCoordinate(a.vertex), from = geometryCoordinate(a.from), to = geometryCoordinate(a.to);
      if (!vertex || !from || !to || !different(vertex, from) || !different(vertex, to)) return { error: 'Each angle needs a vertex and two distinct ray endpoints.' };
      // Collinear rays make a degenerate 0°/180° arc; the angle must be strictly between them.
      const cross = (from[0] - vertex[0]) * (to[1] - vertex[1]) - (from[1] - vertex[1]) * (to[0] - vertex[0]);
      if (Math.abs(cross) <= 1e-7 * Math.hypot(from[0] - vertex[0], from[1] - vertex[1]) * Math.hypot(to[0] - vertex[0], to[1] - vertex[1])) return { error: 'Angle rays must not be collinear.' };
      const text = a.label === undefined ? '' : label(a.label);
      if (text === undefined) return { error: 'Angle label is invalid.' };
      out.angles.push({ vertex, from, to, ...(text ? { label: text } : {}) });
    }
  }
  const hasPrimitives = () => !!(out.polygons?.length || out.segments?.length || out.circles?.length || out.points?.length || out.angles?.length);
  if (!hasPrimitives()) {
    // Accept the common graph-style variant ("nodes" with ids plus "edges" referencing them)
    // only when it is fully specified; anything ambiguous keeps the strict error.
    const converted = nodeEdgePrimitives(value);
    if (converted) {
      if (converted.segments) out.segments = converted.segments;
      if (converted.points) out.points = converted.points;
    } else if (value.constructions === undefined) return { error: 'Geometry needs at least one drawable primitive.' };
  }
  // Compile after explicit primitives so mixing a base figure with constructions appends rather
  // than replacing either list. The construction compiler enforces the combined caps.
  const constructionError = appendConstructions(value, out);
  if (constructionError) return { error: constructionError };
  if (!hasPrimitives()) return { error: 'Geometry needs at least one drawable primitive.' };
  return { value: out };
}

/**
 * Converts graph-style geometry — `nodes` with id/x/y and `edges` referencing those ids — into
 * the supported `points` and `segments`. Every coordinate and label is validated with the same
 * helpers as the primary format, and an unresolvable or oversized variant is rejected whole
 * rather than partially drawn.
 */
function nodeEdgePrimitives(value: Record<string, unknown>): Pick<Geometry, 'segments' | 'points'> | undefined {
  if (value.nodes === undefined && value.edges === undefined) return undefined;
  if (value.nodes !== undefined && (!Array.isArray(value.nodes) || value.nodes.length > 100)) return undefined;
  if (value.edges !== undefined && (!Array.isArray(value.edges) || value.edges.length > 80)) return undefined;
  const points: NonNullable<Geometry['points']> = [];
  const ids = new Map<string, GeometryPoint>();
  for (const node of (value.nodes as unknown[]) ?? []) {
    if (!object(node) || !safeKeys(node)) return undefined;
    const coords = geometryCoordinate(node);
    if (!coords) return undefined;
    const id = node.id === undefined ? '' : typeof node.id === 'string' && node.id.length <= 80 ? node.id.trim() : '';
    if (node.id !== undefined && !id) return undefined;
    // An invalid label fails strict; only a genuinely absent label falls back to the id.
    const raw = node.label === undefined ? '' : label(node.label);
    if (raw === undefined) return undefined;
    const text = raw || (id ? label(id) : '');
    if (text === undefined) return undefined;
    if (id) {
      if (ids.has(id)) return undefined;
      ids.set(id, coords);
    }
    points.push({ x: coords[0], y: coords[1], ...(text ? { label: text } : {}) });
  }
  const segments: NonNullable<Geometry['segments']> = [];
  for (const edge of (value.edges as unknown[]) ?? []) {
    if (!object(edge) || !safeKeys(edge)) return undefined;
    const from = typeof edge.from === 'string' ? ids.get(edge.from.trim()) : geometryCoordinate(edge.from);
    const to = typeof edge.to === 'string' ? ids.get(edge.to.trim()) : geometryCoordinate(edge.to);
    if (!from || !to || !different(from, to)) return undefined;
    const text = edge.label === undefined ? '' : label(edge.label);
    if (text === undefined) return undefined;
    if (edge.dashed !== undefined && typeof edge.dashed !== 'boolean') return undefined;
    if (edge.rightAngle !== undefined && typeof edge.rightAngle !== 'boolean') return undefined;
    segments.push({
      from, to, ...(text ? { label: text } : {}), ...(edge.dashed !== undefined ? { dashed: edge.dashed as boolean } : {}),
      ...(edge.rightAngle !== undefined ? { rightAngle: edge.rightAngle as boolean } : {}),
    });
  }
  if (!points.length && !segments.length) return undefined;
  return { ...(segments.length ? { segments } : {}), ...(points.length ? { points } : {}) };
}
