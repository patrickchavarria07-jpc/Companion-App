/** Bounded declarative drawings. No model-supplied markup, code, paths, styles, or URLs. */
export type DiagramKind = 'triangle' | 'circle' | 'rectangle' | 'plot' | 'flowchart';
type Caption = { caption?: string };
export type Drawing = Caption & (
  | { type: 'triangle'; a: string; b: string; c: string; right?: boolean }
  | { type: 'circle'; radius: string }
  | { type: 'rectangle'; width: string; height: string }
  | { type: 'plot'; points: [number, number][]; xRange: [number, number]; yRange: [number, number]; xLabel?: string; yLabel?: string }
  | { type: 'flowchart'; nodes: { id: string; label: string }[]; edges: { from: string; to: string; label?: string }[] }
);
export const drawingLanguage = 'agila-diagram';
export const drawingLimit = 12000;

const formats: Record<DiagramKind, string> = {
  triangle: '{"type":"triangle","a":"3 cm","b":"4 cm","c":"?","right":true}. Labels a,b,c <=16 chars; a is left side, b bottom, c right/sloping side. Set right:true only for a right triangle (a,b meet at 90 degrees); otherwise omit it.',
  circle: '{"type":"circle","radius":"r = ?"}. radius is a plain label <=24 chars, not a geometric size.',
  rectangle: '{"type":"rectangle","width":"w = ?","height":"h = ?"}. width,height are plain labels <=24 chars, not geometric sizes. Also usable for squares with equal labels.',
  plot: '{"type":"plot","points":[[-1,-1],[0,0],[1,1]],"xRange":[-2,2],"yRange":[-2,2],"xLabel":"x","yLabel":"y"}. Supply 2-80 finite numeric [x,y] samples, in drawing order, within ascending axis ranges (absolute values <=10000, span >=0.001). Optional axis labels <=16 chars. Samples are connected by straight lines; sample curves sufficiently. No expressions/code.',
  flowchart: '{"type":"flowchart","nodes":[{"id":"a","label":"Start"},{"id":"b","label":"Finish"}],"edges":[{"from":"a","to":"b"}]}. 1-8 nodes in top-to-bottom display order, unique alphanumeric ids <=16 chars, labels <=32 chars. 0-12 directed edges referencing these ids, optional label <=16 chars; no self-edges. Best for simple processes, not complex networks.',
};

/** Only the selected format travels with a relevant request, never the entire catalog. */
export function drawingInstructions(kind: DiagramKind): string {
  return `Optional app drawing capability for this request: emit a fenced ${drawingLanguage} JSON block on its own lines near the relevant explanation. ${formats[kind]} Optional caption <=160 chars. Use only these fields and plain text labels (no HTML, LaTeX, line breaks, SVG, URLs, or scripts). Shapes are schematic, not to scale; plots use the given numeric axes. Stay on the user's topic; do not invent a reason to draw. Honor no-diagram/text-only requests. For geometry lessons include a useful diagram; for quizzes use a separate diagram per relevant question and leave unknown answers as ? unless solutions are requested. Keep prose outside the fence; close with three backticks alone.`;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function keys(value: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key));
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

/** Partial, unknown, unsafe, and over-budget drawings stay copyable code. */
export function parseDrawing(source: string): Drawing | undefined {
  if (source.length > drawingLimit) return undefined;
  try {
    const v: unknown = JSON.parse(source);
    if (!record(v) || !optionalText(v.caption, 160)) return undefined;
    const base = ['type', 'caption'];
    switch (v.type) {
      case 'triangle':
        if (!keys(v, [...base, 'a', 'b', 'c', 'right']) || !text(v.a, 16) || !text(v.b, 16) || !text(v.c, 16) ||
          (v.right !== undefined && typeof v.right !== 'boolean')) return undefined;
        break;
      case 'circle':
        if (!keys(v, [...base, 'radius']) || !text(v.radius, 24)) return undefined;
        break;
      case 'rectangle':
        if (!keys(v, [...base, 'width', 'height']) || !text(v.width, 24) || !text(v.height, 24)) return undefined;
        break;
      case 'plot': {
        if (!keys(v, [...base, 'points', 'xRange', 'yRange', 'xLabel', 'yLabel']) || !range(v.xRange) || !range(v.yRange) ||
          !optionalText(v.xLabel, 16) || !optionalText(v.yLabel, 16) || !Array.isArray(v.points) || v.points.length < 2 || v.points.length > 80) return undefined;
        const [xmin, xmax] = v.xRange, [ymin, ymax] = v.yRange;
        if (!v.points.every(p => pair(p) && p[0] >= xmin && p[0] <= xmax && p[1] >= ymin && p[1] <= ymax)) return undefined;
        break;
      }
      case 'flowchart': {
        if (!keys(v, [...base, 'nodes', 'edges']) || !Array.isArray(v.nodes) || !Array.isArray(v.edges) ||
          v.nodes.length < 1 || v.nodes.length > 8 || v.edges.length > 12) return undefined;
        const ids = new Set<string>();
        for (const n of v.nodes) {
          if (!record(n) || !keys(n, ['id', 'label']) || typeof n.id !== 'string' || !/^[a-zA-Z0-9_-]{1,16}$/.test(n.id) ||
            !text(n.label, 32) || ids.has(n.id)) return undefined;
          ids.add(n.id);
        }
        for (const e of v.edges) {
          if (!record(e) || !keys(e, ['from', 'to', 'label']) || typeof e.from !== 'string' || typeof e.to !== 'string' ||
            !ids.has(e.from) || !ids.has(e.to) || e.from === e.to || !optionalText(e.label, 16)) return undefined;
        }
        break;
      }
      default: return undefined;
    }
    // Every nested field has been validated; return data, never executable instructions.
    return v as Drawing;
  } catch {
    return undefined;
  }
}
