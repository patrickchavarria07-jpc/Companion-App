import { jsonrepair } from 'jsonrepair';
import { z } from 'zod';
import { drawingLimit, parseDrawing, type Drawing } from '../shared/drawing';
import { geometryColor } from '../shared/geometry';

const optionalPaint = z.string().refine(geometryColor);
const polygonStyles = z.object({ fill: optionalPaint.optional(), stroke: optionalPaint.refine(value => value.trim().toLowerCase() !== 'none').optional() }).passthrough();
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const geometryFields = new Set(['viewport', 'polygons', 'segments', 'circles', 'points', 'angles', 'caption']);

function hasGeometryFields(value: Record<string, unknown>): boolean {
  // Points alone can also describe a sampled plot. Require a geometry-specific field.
  return Object.keys(value).every(key => geometryFields.has(key)) && (
    record(value.viewport) || [value.polygons, value.segments, value.circles, value.angles].some(items => Array.isArray(items) && items.length > 0)
  );
}

/**
 * The graph-style node/edge geometry variant parses only after conversion to points and segments;
 * when it was used, say so instead of silently redrawing the model's data.
 */
function nodeEdgeNotice(source: string, drawing: Drawing): string[] {
  if (drawing.type !== 'geometry' || !(source.includes('"nodes"') || source.includes('"edges"'))) return [];
  let value: unknown;
  try { value = JSON.parse(source); } catch { return []; }
  return record(value) && value.type === 'geometry' && (Array.isArray(value.nodes) || Array.isArray(value.edges))
    ? ['Node-and-edge diagram data was converted to points and segments; check the drawn labels.']
    : [];
}

/** Reject truncated object/array/string structures; recovery may fix syntax, not invent contents. */
function structurallyComplete(source: string): boolean {
  const text = source.trim();
  if (!text.startsWith('{') || !text.endsWith('}')) return false;
  const stack: string[] = [];
  let inString = false, escaped = false;
  for (const char of text) {
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{' || char === '[') stack.push(char);
    else if (char === '}' || char === ']') {
      if (stack.pop() !== (char === '}' ? '{' : '[')) return false;
    }
  }
  return !inString && stack.length === 0;
}

/** Strict parse first. Recover only a completed fence, then validate the result as usual. */
export function recoverDrawing(source: string): { drawing?: Drawing; notices: string[] } {
  const strict = parseDrawing(source);
  if (strict) return { drawing: strict, notices: nodeEdgeNotice(source, strict) };
  if (source.length > drawingLimit || !structurallyComplete(source)) return { notices: [] };
  let value: unknown, repaired = false;
  try { value = JSON.parse(source); }
  catch {
    try {
      const fixed = jsonrepair(source);
      if (fixed.length > drawingLimit) return { notices: [] };
      value = JSON.parse(fixed);
      repaired = true;
    } catch { return { notices: [] }; }
  }
  if (!record(value)) return { notices: [] };
  const inferredType = !Object.hasOwn(value, 'type') && hasGeometryFields(value);
  if (inferredType) value.type = 'geometry';
  let ignoredStyle = false;
  if (value.type === 'geometry' && Array.isArray(value.polygons)) {
    value.polygons = value.polygons.map(polygon => {
      if (!record(polygon) || polygonStyles.safeParse(polygon).success) return polygon;
      const copy = { ...polygon };
      if (copy.fill !== undefined && !optionalPaint.safeParse(copy.fill).success) { delete copy.fill; ignoredStyle = true; }
      if (copy.stroke !== undefined && (!optionalPaint.safeParse(copy.stroke).success || (typeof copy.stroke === 'string' && copy.stroke.trim().toLowerCase() === 'none'))) { delete copy.stroke; ignoredStyle = true; }
      return copy;
    });
  }
  const drawing = parseDrawing(JSON.stringify(value));
  if (!drawing) return { notices: [] };
  const notices: string[] = [];
  if (repaired) notices.push('Diagram JSON was repaired; check its details.');
  if (inferredType) notices.push('Diagram type was inferred from its geometry fields.');
  if (ignoredStyle) notices.push('Unsupported diagram color was replaced with the theme default.');
  return { drawing, notices };
}
