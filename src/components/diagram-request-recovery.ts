import { parseDrawing, type Drawing } from '../../shared/drawing';
import { compileExpression } from '../../shared/expression';

type Geometry = Extract<Drawing, { type: 'geometry' }>;

/** Ordinary JSON stays code unless a user actually asked for a visual, not code/JSON. */
export function requestedVisual(text: string): boolean {
  if (!/\b(?:plot|graph|draw|sketch|diagram|illustrate|visualiz(?:e|ation))\b/i.test(text)) return false;
  if (/\b(?:json|code|program(?:ming)?|schema|api|example payload)\b/i.test(text)) return false;
  if (/\b(?:no|without|omit|hide)\s+(?:any\s+|the\s+|a\s+)?(?:diagrams?|drawings?|graphs?|plots?|pictures?|visuals?)\b|\btext[ -]only\b|\b(?:do not|don't|never)\s+(?:draw|show|include|create|plot|graph)\b/i.test(text)) return false;
  return true;
}

/**
 * Recover a curve only from one explicit, safely compilable y= expression in the user's request.
 * Model-supplied points are used only to identify a verified local extremum, never as a curve.
 */
export function plotFromPointGeometry(geometry: Geometry, request: string): Extract<Drawing, { type:'plot' }> | undefined {
  if (!/\b(?:plot|graph)\b/i.test(request) || !requestedVisual(request) || geometry.polygons?.length || geometry.segments?.length || geometry.circles?.length || !geometry.points?.length) return undefined;
  const matches = [...request.matchAll(/\by\s*=\s*([^\n,;!?]+?)(?=\s+\b(?:from|for|over|on|and|with|where)\b|[!?;]|$)/gi)];
  if (matches.length !== 1) return undefined;
  const remainder = request.slice((matches[0].index ?? 0) + matches[0][0].length);
  if (/^\s+and\s+(?!(?:mark|show|label|draw|calculate|find|include|identify|highlight)\b)/i.test(remainder)) return undefined;
  const expression = matches[0][1].trim().replace(/\.$/, '');
  const fn = compileExpression(expression);
  if (!fn || !fn.variables.includes('x')) return undefined;
  const range = request.match(/\bfrom\s+(?:x\s*=\s*)?([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s+to\s+(?:x\s*=\s*)?([+-]?(?:\d+(?:\.\d*)?|\.\d+))/i);
  if (/\bfrom\s+(?:x\s*=\s*)?[+\-\d.]/i.test(request) && !range) return undefined;
  const rangeValues = range ? [Number(range[1]), Number(range[2])] : undefined;
  if (rangeValues && !(rangeValues[0] < rangeValues[1] && rangeValues.every(n => Number.isFinite(n) && Math.abs(n) <= 10000))) return undefined;
  const xRange = rangeValues;
  const span = xRange ? xRange[1] - xRange[0] : 10;
  const extrema = /\b(?:vertex|vertices|extrem(?:a|um)|minimum|maximum)\b/i.test(request) && !/\b(?:no|without|omit|hide)\s+(?:the\s+)?(?:vertex|vertices|extrem(?:a|um)|minimum|maximum)\b/i.test(request) ? geometry.points.flatMap(point => {
    if (!/\b(?:vertex|minimum|maximum|extremum)\b/i.test(point.label ?? '')) return [];
    const h = span / 1000, value = fn.evaluate(point.x), before = fn.evaluate(point.x - h), after = fn.evaluate(point.x + h);
    if (![value, before, after].every(Number.isFinite) || Math.abs(value - point.y) > 1e-6 * Math.max(1, Math.abs(value))) return [];
    const kind = before > value && after > value ? 'minimum' : before < value && after < value ? 'maximum' : undefined;
    return kind ? [{ curve:0, x:point.x, kind }] : [];
  }) : [];
  const candidate = { type:'plot', curves:[{expression}], ...(xRange ? {xRange} : {}), ...(extrema.length ? {extrema} : {}), ...(geometry.caption ? {caption:geometry.caption} : {}) };
  const validated = parseDrawing(JSON.stringify(candidate));
  return validated?.type === 'plot' ? validated : undefined;
}

/** Only solve the missing hypotenuse when the user explicitly asks for the answer. */
export function solvedTriangle(diagram: Extract<Drawing, { type:'triangle' }>, request: string): Extract<Drawing, { type:'triangle' }> {
  if (!/\b(?:calculate|compute|solve|find)\b[^.!?;]{0,80}\bhypotenuse\b/i.test(request) || /\b(?:quiz|practice|exercise|without answers|no answers|do not reveal|don't reveal)\b/i.test(request)) return diagram;
  const sides = diagram.sides;
  if ((!diagram.right && diagram.angles?.C !== 90) || typeof sides?.a !== 'number' || typeof sides.b !== 'number' || sides.c !== '?' || sides.a <= 0 || sides.b <= 0) return diagram;
  const meshSide = Number(Math.hypot(sides.a, sides.b).toPrecision(10));
  const parsed = parseDrawing(JSON.stringify({ ...diagram, sides:{...sides,c:meshSide} }));
  return parsed?.type === 'triangle' ? parsed : diagram;
}
