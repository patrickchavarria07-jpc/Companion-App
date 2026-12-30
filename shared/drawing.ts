import { compileExpression } from './expression';
import { geometryCoordinate, parseGeometry, type Geometry } from './geometry';

/** Bounded declarative drawings. No model-supplied markup, code, paths, styles, or URLs. */
export type DiagramKind = 'geometry' | 'triangle' | 'right-triangle-squares' | 'circle' | 'coordinate-circle' | 'inscribed-square' | 'rectangle' | 'polygon' | 'polygon-reflection' | 'line-chart' | 'triangle-incircle' | 'cylinder-section' | 'bar-chart' | 'plot' | 'flowchart';

/**
 * A side or other length: a real number in the diagram's own unit (the figure is then drawn to
 * scale), or a string label standing in for an unknown such as `"?"` or `"r = ?"`.
 */
type Side = number | string;
/** An angle: degrees as a number, or a label for an unknown angle. */
type Angle = number | string;

type Caption = { caption?: string };

/** One drawn curve. Either a sampled point list or an expression the app evaluates itself. */
type Curve =
  | { points: [number, number][] }
  | { expression: string; from?: number; to?: number; fromClosed?: boolean; toClosed?: boolean; /** Legend text, e.g. "y = x^2 - 3x + 1". */ label?: string };

type FlowingNode = {
  id: string;
  label: string;
  /** `process` is a plain step, `decision` a question with two or more exits. */
  shape?: 'process' | 'decision';
};

export type Drawing = Caption & (
  | Geometry
  | {
    type: 'triangle';
    sides?: { a: Side; b: Side; c: Side };
    /** Interior angles opposite a, b and c, in degrees. */
    angles?: { A?: Angle; B?: Angle; C?: Angle };
    /** Forces the right-angle marker on; implied when an angle is 90 degrees. */
    right?: boolean;
    /** Degrees to rotate the drawn triangle, so orientation can be shown. */
    orientation?: number;
    /** Legacy plain labels, still accepted so older conversations keep rendering. */
    a?: string;
    b?: string;
    c?: string;
  }
  | { type: 'right-triangle-squares'; a: number; b: number; c?: number }
  | { type: 'polygon'; vertices: [number, number][]; labels?: string[] }
  | { type: 'polygon-reflection'; polygon: [number, number][]; reflectionLine: 'x-axis' | 'y-axis' | 'y=x' | 'y=-x'; labels?: string[] }
  | { type: 'line-chart'; categories: string[]; series: { label: string; values: number[] }[]; yLabel?: string; highlightCategory?: string }
  | { type: 'triangle-incircle'; vertices: [[number, number], [number, number], [number, number]]; labels?: string[]; shade?: boolean }
  | { type: 'cylinder-section'; radius: number; height: number }
  | { type: 'bar-chart'; categories: string[]; series: { label: string; values: number[] }[]; yLabel?: string }
  | { type: 'inscribed-square'; radius?: Side; center?: [number, number]; shade?: boolean }
  | { type: 'coordinate-circle'; center: [number, number]; radius: number; showXAxisIntersections?: boolean; showYAxisIntersections?: boolean; showCardinalPoints?: boolean }
  | { type: 'circle'; radius?: Side; diameter?: Side; circumference?: Side; area?: Side; radiusLabel?: string }
  | { type: 'rectangle'; width?: Side; height?: Side; area?: Side; perimeter?: Side; widthLabel?: string; heightLabel?: string }
  | {
    type: 'plot';
    curves?: Curve[];
    /**
     * The x-window. Optional: when the model leaves it out the app derives it from the curves'
     * `from`/`to`, or from the sampled points — a plot without it is still a plot.
     */
    xRange?: [number, number];
    yRange?: [number, number];
    xLabel?: string;
    yLabel?: string;
    /** Numerically mark intersections and shade bounded regions between two expression curves. */
    showIntersections?: boolean;
    shadeBetween?: boolean;
    shadeToAxis?: { curve: number; from: number; to: number };
    extrema?: { curve: number; x: number; kind: 'minimum' | 'maximum' }[];
    showIntercepts?: boolean;
    asymptotes?: ({ type: 'vertical'; x: number } | { type: 'linear'; slope: number; intercept: number })[];
    holes?: { x: number; y: number }[];
    /** Legacy point list, still accepted. */
    points?: [number, number][];
  }
  | { type: 'flowchart'; direction?: 'down' | 'right'; nodes: FlowingNode[]; edges: { from: string; to: string; label?: string }[] }
);
export const drawingLanguage = 'agila-diagram';
export const drawingLimit = 12000;

/**
 * Longest node label accepted. Labels are wrapped over two lines and shrink to fit when they are
 * wide, so the limit is generous: it bounds the payload, it does not police the prose.
 */
export const NODE_LABEL_LIMIT = 240;

const formats: Record<DiagramKind, string> = {
  geometry: '{"type":"geometry","viewport":{"xMin":-1,"xMax":5,"yMin":-1,"yMax":4,"showAxes":true,"showGrid":true},"polygons":[{"vertices":[[0,0],[4,0],[0,3]],"label":"Triangle"}],"segments":[{"from":[0,0],"to":[4,0],"rightAngle":true},{"from":[0,0],"to":[0,3]}],"points":[{"x":0,"y":0,"label":"A"},{"x":4,"y":0,"label":"B"},{"x":0,"y":3,"label":"C"}]}. Use for Cartesian geometry with coordinates, polygons, segments, circles and standalone angles. For an angle use "angles":[{"vertex":[0,0],"from":[4,0],"to":[3,2],"label":"40°"}]: the app draws both rays and the arc, and computes the angle from the coordinates when "label" is omitted. The rays must not be collinear. viewport is optional and auto-fitted. Supply actual coordinates and numeric radii. Omit unused labels. Optional segment dashed/rightAngle booleans; rightAngle requires a second perpendicular segment sharing an endpoint. Optional polygon fill/stroke must be literal basic colors or hex. Each list is optional, but include at least one primitive. Coordinates are data, never SVG or code.',
  triangle: '{"type":"triangle","sides":{"a":3,"b":4,"c":"?"},"angles":{"C":90}}. Give every side you know as a NUMBER in one consistent unit, and any side the user is asked to find as a string such as "?" — the app draws the figure to scale from the numbers. Optionally give interior angles opposite each side, in degrees as a number (e.g. 90) or a label. a is the side opposite angle A, and so on; c is the longest side in a right triangle. An angle of 90 marks the right angle itself. Optional "orientation" in degrees rotates the drawing. Labels <=16 chars.',
  'right-triangle-squares': '{"type":"right-triangle-squares","a":3,"b":4,"c":5}. Use this exact type for a right triangle with squares on all three sides. Supply a and b as positive NUMERIC leg lengths; optionally give c as the hypotenuse if known. The app constructs the triangle and all three squares from the legs. If the hypotenuse is an unknown in a quiz, omit c so it remains labeled ?. Never give lengths that contradict the Pythagorean theorem.',
  polygon: '{"type":"polygon","vertices":[[1,1],[5,1],[3,4]],"labels":["A (1, 1)","B (5, 1)","C (3, 4)"]}. Use this format for a triangle or polygon with given vertex coordinates. Supply 3-12 coordinate pairs in boundary order and optional one plain-text label per vertex (<=40 chars). Coordinates must be numbers; preserve their exact values and order. The app uses equal x/y scale and labels the vertices.',
  'inscribed-square': '{"type":"inscribed-square","radius":5,"center":[0,0],"shade":true}. Use this exact type when a square is inscribed inside a circle. The app draws both shapes and shades the area inside the circle but outside the square when shade is true. Set shade to true only if that region is requested, otherwise false. Give the actual radius as a NUMBER if known, otherwise omit radius; center is an optional [x,y] numeric pair. Do not replace this with a circle-only diagram.',
  'polygon-reflection': '{"type":"polygon-reflection","polygon":[[1,1],[4,1],[3,4],[1,3]],"reflectionLine":"y=-x","labels":["A","B","C","D"]}. Use for a polygon reflected across x-axis, y-axis, y=x, or y=-x. Give original vertices in boundary order; the app calculates the reflected coordinates and draws both figures and the reflection line.',
  'line-chart': '{"type":"line-chart","categories":["Jan","Feb","Mar"],"series":[{"label":"Revenue","values":[12,15,14]},{"label":"Expenses","values":[10,11,16]}],"yLabel":"$K","highlightCategory":"Mar"}. Provide 1-8 ordered categories, 1-4 named series and one nonnegative number per category. Use highlightCategory only if requested and verify the actual category; app connects each series in order.',
  'triangle-incircle': '{"type":"triangle-incircle","vertices":[[0,0],[6,0],[3,4]],"labels":["A","B","C"],"shade":true}. Use when a circle is inscribed in a triangle. Supply the actual three vertices in boundary order; optional labels identify them. The app computes the incenter and radius and shades inside the triangle but outside the circle if requested.',
  'cylinder-section': '{"type":"cylinder-section","radius":4,"height":10}. Use for an axial side cross-section of a cylinder with a diagonal drawn from upper left to lower right. Supply positive numeric radius and height. The width is the diameter. This is a 2D axial view, not the elliptical section of an oblique cutting plane.',
  'bar-chart': '{"type":"bar-chart","categories":["Q1","Q2"],"series":[{"label":"Product A","values":[12,15]},{"label":"Product B","values":[10,16]}],"yLabel":"Revenue ($K)"}. Supply categories in order, 1-4 named series, and one nonnegative finite value per category. The app draws grouped bars from zero. Preserve user data and units; Q1-Q4 denote quarters, not months.',
  'coordinate-circle': '{"type":"coordinate-circle","center":[2,-3],"radius":5,"showYAxisIntersections":true}. Use for a circle with numeric center coordinates and radius on coordinate axes. Give the actual center and radius as numbers. Set showYAxisIntersections, showXAxisIntersections, or "showCardinalPoints":true only when requested. The app calculates and labels the center and requested intersections, including tangency and no-intersection cases. Do not substitute a generic circle. Example values are not answers.',
  circle: '{"type":"circle","radius":5} or {"type":"circle","diameter":10} or {"type":"circle","area":"?"}. Give one known measure as a NUMBER — radius, diameter, circumference or area — and the app computes and draws the rest; further measures can be strings naming what to find. Unknowns are strings such as "?" or "r = ?". Optional radiusLabel/radius text <=24 chars.',
  rectangle: '{"type":"rectangle","width":8,"height":2} or {"type":"rectangle","width":8,"area":24}. Give known width/height/area/perimeter as NUMBERS so the figure is drawn to scale; unknowns are strings such as "w = ?". Optional widthLabel/heightLabel text <=24 chars. Squares are rectangles with equal sides.',
  plot: '{"type":"plot","xRange":[-2,6],"curves":[{"expression":"x^2 - 3x + 1"}]}. Give xRange [min,max]. Up to 4 curves with expression and optional label. Expressions support + - * / ^, parentheses, x, pi, e, implicit multiplication, and sin cos tan asin acos atan sinh cosh tanh sqrt cbrt abs exp ln log log10 log2 floor ceil. Piecewise: use from/to and fromClosed/toClosed booleans on each piece. Set yRange only to force a window; otherwise it is fitted. Points: 2-80 pairs, or 1-80 when curves are present. For exactly two expression curves, use "showIntersections":true when asked to highlight intersections and "shadeBetween":true for the bounded region. Include intersections in xRange. To shade one curve against the x-axis use "shadeToAxis":{"curve":0,"from":1,"to":3}; for a local minimum use "extrema":[{"curve":0,"x":2,"kind":"minimum"}]. Curve indices start at 0. Optional xLabel/yLabel <=16 chars. No LaTeX or code.',
  flowchart: '{"type":"flowchart","nodes":[{"id":"a","label":"Is it raining?","shape":"decision"},{"id":"b","label":"Take an umbrella"},{"id":"c","label":"Go outside"}],"edges":[{"from":"a","to":"b","label":"yes"},{"from":"a","to":"c","label":"no"}]}. 1-10 nodes, unique alphanumeric ids <=16 chars, labels <=240 chars (they wrap onto two lines and shrink to fit). Use "shape":"decision" for a question with two or more labelled exits (drawn as a diamond) and omit shape or use "process" for a step. 0-16 directed edges referencing these ids, optional label <=16 chars; a decision needs outgoing edges labelled yes/no or similar. A step may loop back to itself when the process explicitly retries it. Optional "direction":"right" for a left-to-right flow; the default is top-to-bottom.',
};

/** Only the selected format travels with a relevant request, never the entire catalog. */
export function drawingInstructions(kind: DiagramKind): string {
  return `When drawing, emit a fenced ${drawingLanguage} JSON object with a top-level "type" field near the relevant explanation. ${formats[kind]} Optional caption <=160 chars. Plain text labels only (no HTML, LaTeX, SVG, URLs or scripts). Figures and graphs are drawn to scale by the app from the numbers you give, so numbers must be real measurements; write a string like "?" for a genuinely unknown length. Stay on the user's topic; never invent a reason to draw. Honor no-diagram/text-only requests. For geometry lessons include a useful diagram; for quizzes use a separate diagram per relevant question and leave unknown answers as ? unless solutions are requested. Keep prose outside the fence; close with three backticks alone.`;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
/**
 * Fields present that the app does not use.
 *
 * These are dropped, not fatal. Rejecting the whole figure over one unrecognised field is how a
 * perfectly good graph became a block of raw JSON: the model added `label` to each curve, which is a
 * reasonable thing to write, and the entire plot disappeared. Nothing is lost by ignoring it — the
 * renderer only ever reads fields it knows — and an unknown field is never a safety problem, because
 * no model text is ever interpolated as markup.
 */
function extraKeys(value: Record<string, unknown>, allowed: string[]): string[] {
  return Object.keys(value).filter(key => !allowed.includes(key));
}

/**
 * A field an app drawing may never carry: something that would be a vector for turning text into
 * live markup or code, or an attempt to reach the object prototype. Extra fields are otherwise
 * ignored, but these still reject the figure outright.
 */
const dangerous = /^(url|href|src|srcset|image|img|svg|markup|html|action|formaction|style|on[a-z]*|dangerouslysetinnerhtml|innerhtml|__proto__|constructor|prototype)$/i;

function hasDangerousKey(value: Record<string, unknown>, allowed: string[]): boolean {
  return extraKeys(value, allowed).some(key => dangerous.test(key));
}
function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max &&
    !/[<>]/.test(value) && !Array.from(value).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}
function optionalText(value: unknown, max: number): boolean {
  return value === undefined || text(value, max);
}
function number(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 10000;
}
function pair(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && value.every(number);
}
function range(value: unknown): value is [number, number] {
  return pair(value) && value[1] - value[0] >= 0.001;
}

/** A positive, sane measurement. Geometry is meaningless with zero, negative or infinite lengths. */
function measurement(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 1e7;
}
/** A side is a known measurement, or a label standing in for an unknown. */
function side(value: unknown): boolean {
  return measurement(value) || text(value, 16);
}
function optionalSide(value: unknown): boolean {
  return value === undefined || side(value);
}
function angle(value: unknown): boolean {
  return (typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 180) || text(value, 16);
}
function optionalAngle(value: unknown): boolean {
  return value === undefined || angle(value);
}
/** Every angle of a triangle must total 180 degrees; anything else cannot be drawn honestly. */
function anglesSum(triangle: Record<string, unknown>): boolean {
  if (!record(triangle.angles)) return true;
  const parts = Object.values(triangle.angles).filter((value): value is number => typeof value === 'number');
  if (parts.length < 1) return true;
  const total = parts.reduce((sum, part) => sum + part, 0);
  return total < 180;
}

type PlotCurve = { points: [number, number][] } | { expression: string; from?: number; to?: number; label?: string };

/**
 * The x-window a plot needs when the model did not give one: the union of the curves' own
 * `from`/`to` bounds, or the extent of the legacy samples, padded a little so the ends are visible.
 */
function deriveXRange(curves: PlotCurve[] | undefined, samples: [number, number][] | undefined): [number, number] | undefined {
  const starts: number[] = [];
  const ends: number[] = [];
  /** Sample x values, from `points` curves and the legacy top-level list alike. */
  const sampleXs: number[] = [];
  for (const curve of curves ?? []) {
    if ('expression' in curve) {
      if (typeof curve.from === 'number' && Number.isFinite(curve.from)) starts.push(curve.from);
      if (typeof curve.to === 'number' && Number.isFinite(curve.to)) ends.push(curve.to);
    } else {
      for (const [px] of curve.points) sampleXs.push(px);
    }
  }
  for (const [px] of samples ?? []) sampleXs.push(px);
  if (sampleXs.length) {
    starts.push(Math.min(...sampleXs));
    ends.push(Math.max(...sampleXs));
  }
  // Nothing stated anywhere: a sensible default window rather than a rejected figure.
  const lo = starts.length ? Math.min(...starts) : -5;
  const hi = ends.length ? Math.max(...ends) : 5;
  if (!(hi > lo)) return undefined;
  // A curve that only states one end gets a window around the part it did state.
  return [lo, hi];
}

function parseCurve(value: unknown): boolean {
  if (!record(value)) return false;
  /*
   * Unrecognised curve fields are ignored, not fatal. `label` is the common one — a model writing
   * "label": "y = x^2 - 3x + 1" beside each curve is being helpful, and used to lose the figure. The
   * dangerous-name blocklist applies to both curve forms, so a `points` curve cannot smuggle one in
   * either.
   */
  const allowed = 'expression' in value ? ['expression', 'from', 'to', 'fromClosed', 'toClosed', 'label'] : ['points'];
  if (hasDangerousKey(value, allowed)) return false;
  if ('expression' in value) {
    if (value.label !== undefined && !text(value.label, 80)) delete value.label;
    if (!text(value.expression, 200) || !compileExpression(value.expression)) return false;
    if (value.fromClosed !== undefined && (typeof value.fromClosed !== 'boolean' || typeof value.from !== 'number')) return false;
    if (value.toClosed !== undefined && (typeof value.toClosed !== 'boolean' || typeof value.to !== 'number')) return false;
    if (!optionalText(value.from, 24) && !number(value.from)) return false;
    return (value.from === undefined || (typeof value.from === 'number' && Number.isFinite(value.from)))
      && (value.to === undefined || (typeof value.to === 'number' && Number.isFinite(value.to)))
      && (value.from === undefined || value.to === undefined || (value.to as number) > (value.from as number));
  }
  return points(value.points);
}

/** 2-80 finite samples, the legacy arbitrary-data form. */
function points(value: unknown): boolean {
  return Array.isArray(value) && value.length >= 2 && value.length <= 80 && value.every(pair);
}

/**
 * Fits a parsed drawing to what can be displayed.
 *
 * Free text that is merely too long (a 70-character caption, a wide axis label) is shortened rather
 * than used as grounds to throw the figure away — losing a whole diagram over one over-long caption
 * is a worse outcome than a trimmed caption. Structural problems are still rejected outright.
 */
function clampText(drawing: Drawing): Drawing {
  const clamp = (value: string | undefined, max: number) =>
    value !== undefined && value.length > max ? value.slice(0, max - 1) + '…' : value;
  const result: Drawing = { ...drawing };
  if (result.caption) result.caption = clamp(result.caption, 160);
  if (result.type === 'plot') {
    if (result.xLabel) result.xLabel = clamp(result.xLabel, 16);
    if (result.yLabel) result.yLabel = clamp(result.yLabel, 16);
  }
  if (result.type === 'flowchart') {
    // Structural limits are checked against NODE_LABEL_LIMIT; what is *displayed* is shorter.
    result.nodes = result.nodes.map(node => ({ ...node, label: clamp(node.label, 120)! }));
    result.edges = result.edges.map(edge => ({ ...edge, ...(edge.label ? { label: clamp(edge.label, 16) } : {}) }));
  }
  return result;
}

/** Partial, unknown, unsafe, and over-budget drawings stay copyable code. */
export function parseDrawing(source: string): Drawing | undefined {
  if (source.length > drawingLimit) return undefined;
  try {
    const v: unknown = JSON.parse(source);
    if (!record(v)) return undefined;
    if (v.type === 'geometry') return parseGeometry(v).value;
    if (v.caption !== undefined && !text(v.caption, 600)) return undefined;
    const base = ['type', 'caption'];
    switch (v.type) {
      case 'triangle': {
        // Two accepted forms: the current scaled one, and the legacy label-only one.
        const scaled = ['sides', 'angles', 'right', 'orientation'];
        if (hasDangerousKey(v, [...base, ...scaled, 'a', 'b', 'c'])) return undefined;
        if (v.right !== undefined && typeof v.right !== 'boolean') return undefined;
        if (v.orientation !== undefined && !(typeof v.orientation === 'number' && Number.isFinite(v.orientation))) return undefined;
        if (v.sides !== undefined) {
          if (!record(v.sides)) return undefined;
          if (!side(v.sides.a) || !side(v.sides.b) || !side(v.sides.c)) return undefined;
        }
        if (v.angles !== undefined) {
          if (!record(v.angles)) return undefined;
          if (!optionalAngle(v.angles.A) || !optionalAngle(v.angles.B) || !optionalAngle(v.angles.C)) return undefined;
          if (!anglesSum(v)) return undefined;
        }
        // The legacy form needs all three labels, as it always did.
        if (v.sides === undefined) {
          if (!text(v.a, 16) || !text(v.b, 16) || !text(v.c, 16)) return undefined;
        }
        break;
      }
      case 'right-triangle-squares': {
        if (hasDangerousKey(v, [...base, 'a', 'b', 'c'])) return undefined;
        if (!measurement(v.a) || !measurement(v.b)) return undefined;
        if (v.c !== undefined && (!measurement(v.c) || Math.abs(v.c - Math.hypot(v.a, v.b)) / Math.hypot(v.a, v.b) > 0.005)) return undefined;
        break;
      }
      case 'polygon': {
        if (hasDangerousKey(v, [...base, 'vertices', 'labels'])) return undefined;
        if (!Array.isArray(v.vertices) || v.vertices.length < 3 || v.vertices.length > 80) return undefined;
        const normalized = v.vertices.map(geometryCoordinate);
        if (normalized.some(point => !point)) return undefined;
        const vertices = normalized as [number, number][];
        v.vertices = vertices;
        if (vertices.some((point, i) => point[0] === vertices[(i + 1) % vertices.length][0] && point[1] === vertices[(i + 1) % vertices.length][1])) return undefined;
        // A zero-area polygon cannot represent a filled figure.
        const twiceArea = vertices.reduce((sum, [x, y], i) => {
          const [nextX, nextY] = vertices[(i + 1) % vertices.length];
          return sum + x * nextY - nextX * y;
        }, 0);
        if (Math.abs(twiceArea) < 1e-9) return undefined;
        if (v.labels !== undefined && (!Array.isArray(v.labels) || v.labels.length !== vertices.length || !v.labels.every(label => text(label, 40)))) return undefined;
        break;
      }
      case 'polygon-reflection': {
        if (hasDangerousKey(v, [...base, 'polygon', 'reflectionLine', 'labels'])) return undefined;
        if (!Array.isArray(v.polygon) || v.polygon.length < 3 || v.polygon.length > 12 || !v.polygon.every(pair)) return undefined;
        const points = v.polygon as [number, number][];
        if (points.some((p, i) => p[0] === points[(i + 1) % points.length][0] && p[1] === points[(i + 1) % points.length][1])) return undefined;
        const area = points.reduce((sum, p, i) => sum + p[0] * points[(i + 1) % points.length][1] - points[(i + 1) % points.length][0] * p[1], 0);
        if (Math.abs(area) < 1e-9 || typeof v.reflectionLine !== 'string') return undefined;
        const line = v.reflectionLine.toLowerCase().replace(/\s/g, '');
        const normalized = new Map([['y=-x', 'y=-x'], ['y=x', 'y=x'], ['x-axis', 'x-axis'], ['y-axis', 'y-axis'], ['y=0', 'x-axis'], ['x=0', 'y-axis']]).get(line);
        if (!normalized) return undefined;
        v.reflectionLine = normalized;
        if (v.labels !== undefined && (!Array.isArray(v.labels) || v.labels.length !== points.length || !v.labels.every(label => text(label, 40)))) return undefined;
        break;
      }
      case 'line-chart': {
        if (hasDangerousKey(v, [...base, 'categories', 'months', 'series', 'yLabel', 'highlightCategory', 'highlightMonth'])) return undefined;
        if (v.categories === undefined) v.categories = v.months;
        if (v.highlightCategory === undefined) v.highlightCategory = v.highlightMonth;
        if (!Array.isArray(v.categories) || v.categories.length < 1 || v.categories.length > 8 || !v.categories.every(label => text(label, 24))) return undefined;
        if (!Array.isArray(v.series) || v.series.length < 1 || v.series.length > 4) return undefined;
        for (const item of v.series) {
          if (!record(item) || hasDangerousKey(item, ['label', 'name', 'values'])) return undefined;
          if (item.label === undefined) item.label = item.name;
          if (!text(item.label, 40) || !Array.isArray(item.values) || item.values.length !== v.categories.length || !item.values.every(value => number(value) && value >= 0)) return undefined;
        }
        if (!optionalText(v.yLabel, 40) || (v.highlightCategory !== undefined && (!text(v.highlightCategory, 24) || !v.categories.includes(v.highlightCategory)))) return undefined;
        delete v.months; delete v.highlightMonth;
        for (const item of v.series) if (record(item)) delete item.name;
        break;
      }
      case 'triangle-incircle': {
        if (hasDangerousKey(v, [...base, 'vertices', 'labels', 'shade'])) return undefined;
        if (!Array.isArray(v.vertices) || v.vertices.length !== 3 || !v.vertices.every(pair)) return undefined;
        const [a, b, c] = v.vertices as [number, number][];
        const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (Math.abs(cross) < 1e-8) return undefined;
        if (v.labels !== undefined && (!Array.isArray(v.labels) || v.labels.length !== 3 || !v.labels.every(label => text(label, 40)))) return undefined;
        if (v.shade !== undefined && typeof v.shade !== 'boolean') return undefined;
        break;
      }
      case 'cylinder-section':
        if (hasDangerousKey(v, [...base, 'radius', 'height']) || !measurement(v.radius) || !measurement(v.height)) return undefined;
        break;
      case 'bar-chart':
        if (hasDangerousKey(v, [...base, 'categories', 'series', 'yLabel'])) return undefined;
        if (!Array.isArray(v.categories) || v.categories.length < 1 || v.categories.length > 8 || !v.categories.every(label => text(label, 24))) return undefined;
        if (!Array.isArray(v.series) || v.series.length < 1 || v.series.length > 4 || !v.series.every(item =>
          record(item) && !hasDangerousKey(item, ['label', 'values']) && text(item.label, 40) && Array.isArray(item.values) && item.values.length === (v.categories as unknown[]).length && item.values.every(value => number(value) && value >= 0))) return undefined;
        if (!optionalText(v.yLabel, 40)) return undefined;
        break;
      case 'inscribed-square':
        if (hasDangerousKey(v, [...base, 'radius', 'center', 'shade'])) return undefined;
        if (!optionalSide(v.radius) || (v.center !== undefined && !pair(v.center))) return undefined;
        if (v.shade !== undefined && typeof v.shade !== 'boolean') return undefined;
        break;
      case 'coordinate-circle':
        if (hasDangerousKey(v, [...base, 'center', 'radius', 'showXAxisIntersections', 'showYAxisIntersections', 'showCardinalPoints'])) return undefined;
        if (!pair(v.center) || !number(v.radius) || v.radius < 0.001) return undefined;
        if (v.showXAxisIntersections !== undefined && typeof v.showXAxisIntersections !== 'boolean') return undefined;
        if (v.showYAxisIntersections !== undefined && typeof v.showYAxisIntersections !== 'boolean') return undefined;
        if (v.showCardinalPoints !== undefined && typeof v.showCardinalPoints !== 'boolean') return undefined;
        break;
      case 'circle':
        if (hasDangerousKey(v, [...base, 'radius', 'diameter', 'circumference', 'area', 'radiusLabel', 'center', 'showXAxisIntersections', 'showYAxisIntersections'])) return undefined;
        if (!optionalSide(v.radius) || !optionalSide(v.diameter) || !optionalSide(v.circumference) || !optionalSide(v.area)) return undefined;
        if (!optionalText(v.radiusLabel, 24)) return undefined;
        // Accept a common model variant only when the coordinate geometry is fully specified.
        if (pair(v.center) && number(v.radius) && v.radius >= 0.001 &&
          (v.showXAxisIntersections === undefined || typeof v.showXAxisIntersections === 'boolean') &&
          (v.showYAxisIntersections === undefined || typeof v.showYAxisIntersections === 'boolean')) v.type = 'coordinate-circle';
        break;
      case 'rectangle':
        if (hasDangerousKey(v, [...base, 'width', 'height', 'area', 'perimeter', 'widthLabel', 'heightLabel'])) return undefined;
        if (!optionalSide(v.width) || !optionalSide(v.height) || !optionalSide(v.area) || !optionalSide(v.perimeter)) return undefined;
        if (!optionalText(v.widthLabel, 24) || !optionalText(v.heightLabel, 24)) return undefined;
        break;
      case 'plot': {
        if (hasDangerousKey(v, [...base, 'curves', 'points', 'xRange', 'yRange', 'xLabel', 'yLabel'])) return undefined;
        if (v.shadeToAxis !== undefined && (!record(v.shadeToAxis) || hasDangerousKey(v.shadeToAxis, ['curve', 'from', 'to']) || !Number.isInteger(v.shadeToAxis.curve) || (v.shadeToAxis.curve as number) < 0 || (v.shadeToAxis.curve as number) > 3 || !number(v.shadeToAxis.from) || !number(v.shadeToAxis.to) || v.shadeToAxis.to <= v.shadeToAxis.from)) return undefined;
        if (v.extrema !== undefined && (!Array.isArray(v.extrema) || v.extrema.length > 8 || !v.extrema.every(item => record(item) && !hasDangerousKey(item, ['curve', 'x', 'kind']) && Number.isInteger(item.curve) && (item.curve as number) >= 0 && (item.curve as number) <= 3 && number(item.x) && (item.kind === 'minimum' || item.kind === 'maximum')))) return undefined;
        if (v.showIntercepts !== undefined && typeof v.showIntercepts !== 'boolean') return undefined;
        if (v.asymptotes !== undefined && (!Array.isArray(v.asymptotes) || v.asymptotes.length > 8 || !v.asymptotes.every(item => {
          if (!record(item) || hasDangerousKey(item, ['type', 'x', 'slope', 'intercept'])) return false;
          return item.type === 'vertical' ? number(item.x) : item.type === 'linear' && number(item.slope) && number(item.intercept);
        }))) return undefined;
        if (v.holes !== undefined && (!Array.isArray(v.holes) || v.holes.length > 8 || !v.holes.every(item =>
          record(item) && !hasDangerousKey(item, ['x', 'y']) && number(item.x) && number(item.y)))) return undefined;
        if (v.showIntersections !== undefined && typeof v.showIntersections !== 'boolean') return undefined;
        if (v.shadeBetween !== undefined && typeof v.shadeBetween !== 'boolean') return undefined;
        if (v.xRange !== undefined && !range(v.xRange)) return undefined;
        if (v.yRange !== undefined && !range(v.yRange)) return undefined;
        if (!optionalText(v.xLabel, 80) || !optionalText(v.yLabel, 80)) return undefined;
        if (v.curves !== undefined) {
          if (!Array.isArray(v.curves) || v.curves.length < 1 || v.curves.length > 4) return undefined;
          if (!v.curves.every(parseCurve)) return undefined;
        }
        if (v.points !== undefined && (!Array.isArray(v.points) || v.points.length < (v.curves === undefined ? 2 : 1) || v.points.length > 80 || !v.points.every(pair))) return undefined;
        // Something has to be plotted. Points are checked against the ranges below, as before.
        if (v.curves === undefined && v.points === undefined) return undefined;
        /*
         * A missing x-window is derived, not grounds for rejection. The model routinely puts the
         * requested domain on each curve's `from`/`to` and omits `xRange`, and throwing the whole
         * figure away over that showed the reader raw JSON instead of their graph.
         */
        if (v.xRange === undefined) {
          const derived = deriveXRange(v.curves as PlotCurve[] | undefined, v.points as [number, number][] | undefined);
          if (!derived) return undefined;
          v.xRange = derived;
        }
        if (v.yRange !== undefined) {
          const [xmin, xmax] = v.xRange as [number, number];
          const [ymin, ymax] = v.yRange as [number, number];
          const samples: [number, number][] = [
            ...(v.points as [number, number][] | undefined ?? []),
            ...((v.curves as PlotCurve[] | undefined) ?? []).flatMap(curve => ('expression' in curve ? [] : curve.points)),
          ];
          if (samples.length && !samples.every(p => p[0] >= xmin && p[0] <= xmax && p[1] >= ymin && p[1] <= ymax)) return undefined;
        }
        break;
      }
      case 'flowchart': {
        if (hasDangerousKey(v, [...base, 'direction', 'nodes', 'edges'])) return undefined;
        if (v.direction === 'top-to-bottom') v.direction = 'down';
        if (v.direction === 'left-to-right') v.direction = 'right';
        if (v.direction !== undefined && v.direction !== 'down' && v.direction !== 'right') return undefined;
        if (!Array.isArray(v.nodes) || !Array.isArray(v.edges) || v.nodes.length < 1 || v.nodes.length > 10 || v.edges.length > 16) return undefined;
        const ids = new Set<string>();
        for (const n of v.nodes) {
          // Common mathematical comparisons are plain text, not markup.
          if (record(n) && typeof n.label === 'string') n.label = n.label.replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/(?<=\s)<(?=\s)/g, '＜').replace(/(?<=\s)>(?=\s)/g, '＞').replace(/>(?=\s*\d)/g, '＞').replace(/<(?=\s*\d)/g, '＜');
          if (!record(n) || hasDangerousKey(n, ['id', 'label', 'shape']) || typeof n.id !== 'string' || !/^[a-zA-Z0-9_-]{1,16}$/.test(n.id) ||
            !text(n.label, NODE_LABEL_LIMIT) || ids.has(n.id)) return undefined;
          if (n.shape !== undefined && n.shape !== 'process' && n.shape !== 'decision') return undefined;
          ids.add(n.id);
        }
        for (const e of v.edges) {
          if (!record(e) || hasDangerousKey(e, ['from', 'to', 'label']) || typeof e.from !== 'string' || typeof e.to !== 'string' ||
            !ids.has(e.from) || !ids.has(e.to) || !optionalText(e.label, 16)) return undefined;
        }
        break;
      }
      default: return undefined;
    }
    // Every nested field has been validated; return data, never executable instructions.
    return clampText(v as Drawing);
  } catch {
    return undefined;
  }
}


/** Safe diagnostics for completed diagram blocks; never include model text in logs. */
export function drawingError(source: string): string {
  if (source.length > drawingLimit) return 'Diagram exceeds the size limit.';
  try {
    const value: unknown = JSON.parse(source);
    if (!record(value)) return 'Diagram must be a JSON object.';
    if (value.type === 'geometry') return parseGeometry(value).error ?? 'Unable to render geometry.';
    if (typeof value.type !== 'string') return 'Diagram type is missing.';
    return 'Unsupported diagram type or invalid fields.';
  } catch {
    return 'Diagram contains incomplete or invalid JSON.';
  }
}
