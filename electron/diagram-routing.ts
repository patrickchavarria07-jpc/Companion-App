import type { DiagramKind } from '../shared/drawing';

/** Directional relationship patterns shared by the primary and multi-format selectors. */
export const triangleIncircleRelationships = [
  /\btriangles?\b[\s\S]{0,180}?\b(?:inscrib(?:e|ed|ing)\b[\s\S]{0,60}?\bcircle\b|circle\b[\s\S]{0,80}?\binscrib(?:e|ed|ing)\b|incircle\b)/i,
  /\bcircle\b[\s\S]{0,120}?\binscrib(?:e|ed|ing)\b[\s\S]{0,120}?\btriangles?\b/i,
  /\bincircle\b[\s\S]{0,120}?\btriangles?\b/i,
];

export const inscribedSquareRelationships = [
  /\bsquares?\b[\s\S]{0,80}?\binscribed\b[\s\S]{0,40}?\b(?:in|inside|within)\b[\s\S]{0,40}?\bcircle\b/i,
  /\bsquares?\b[\s\S]{0,60}?\b(?:inside|within)\b[\s\S]{0,50}?\bcircle\b/i,
  /\bcircle\b[\s\S]{0,80}?\b(?:with|containing|contains)\b[\s\S]{0,60}?\binscribed\s+squares?\b/i,
  /\bcircle\b[\s\S]{0,80}?\b(?:with|containing|contains)\b[\s\S]{0,60}?\bsquares?\b[\s\S]{0,50}?\binscribed\b/i,
  /\binscribed\s+squares?\b[\s\S]{0,50}?\b(?:in|inside|within)\b[\s\S]{0,40}?\bcircle\b/i,
  /\bcircle\b[\s\S]{0,80}?\b(?:with|containing|contains)\b[\s\S]{0,60}?\bsquares?\b[\s\S]{0,40}?\b(?:inside|within)\b[\s\S]{0,20}?\b(?:it|them)\b/i,
  /\bcircle\b[\s\S]{0,80}?\bsquares?\b[\s\S]{0,60}?\b(?:inscribed|inside|within)\b[\s\S]{0,20}?(?:(?:in|inside|within)\s+)?(?:it|them)\b/i,
];

/** Circle-inside-square is a shared Cartesian construction, not the reverse inscribed-square format. */
export const circleInSquareRelationships = [
  /\bcircle\b[\s\S]{0,70}?\binscribed\b[\s\S]{0,40}?\b(?:in|inside|within)\b[\s\S]{0,40}?\bsquares?\b/i,
  /\bcircle\b[\s\S]{0,60}?\b(?:inside|within)\b[\s\S]{0,50}?\bsquares?\b/i,
  /\bsquares?\b[\s\S]{0,80}?\bcircle\b[\s\S]{0,50}?\binscribed\b[\s\S]{0,30}?\b(?:in|inside|within)\b[\s\S]{0,20}?\b(?:it|them)\b/i,
  /\bsquares?\b[\s\S]{0,80}?\b(?:with|containing|contains)\b[\s\S]{0,60}?\binscribed\s+circle\b/i,
  /\bsquares?\b[\s\S]{0,80}?\bcircle\b[\s\S]{0,50}?\b(?:inside|within)\b[\s\S]{0,20}?\b(?:it|them)\b/i,
  /\bsquares?\b[\s\S]{0,80}?\bcircle\b[\s\S]{0,60}?\b(?:inscribed|inside|within)\b[\s\S]{0,20}?(?:(?:in|inside|within)\s+)?(?:it|them)\b/i,
];

export const polygonReflectionRelationships = [
  /\b(?:polygons?|triangles?|quadrilaterals?|vertices)\b[\s\S]{0,120}?\b(?:reflect(?:ion|ed|ing)?|mirror(?:ed|ing)?)\b/i,
  /\b(?:reflect(?:ion|ed|ing)?|mirror(?:ed|ing)?)\b[\s\S]{0,100}?\b(?:polygons?|triangles?|quadrilaterals?|vertices)\b/i,
];

export const rightTriangleSquaresRelationships = [
  /\b(?:right[\s-]+)?triangles?\b[\s\S]{0,180}?\bsquares?\b[\s\S]{0,100}?\b(?:on|attached|built|sides?|legs?)\b/i,
  /\bsquares?\b[\s\S]{0,100}?\b(?:on|attached|built)\b[\s\S]{0,80}?\b(?:sides?|legs?)\b[\s\S]{0,120}?\btriangles?\b/i,
  /\bpythagorean\s+(?:diagram|triangle)\b/i,
];

export const coordinateCircleRelationships = [
  /\bcoordinate[ -]?circles?\b/i,
  /\bcircle\b[\s\S]{0,100}?\b(?:origin|cent(?:er|re)(?:ed|red)?)\b/i,
  /\bcircle\b[\s\S]{0,60}?\(\s*[+-]?\d/i,
];

type Span = { kind: DiagramKind; start: number; end: number };
type Family = [DiagramKind, RegExp, RegExp?];

const genericShapes: [DiagramKind, RegExp][] = [
  ['circle', /\bcircles?\b/i],
  ['rectangle', /\b(?:rectangles?|squares?)\b/i],
  ['polygon', /\b(?:polygons?|quadrilaterals?)\b/i],
  ['triangle', /\btriangles?\b/i],
];

const figureAfterConjunction = String.raw`(?:coordinate[ -]?circles?|coordinate[ -]?geometry|circles?|triangles?|rectangles?|squares?|polygons?|quadrilaterals?|bar[ -]?(?:chart|graph)|line[ -]?(?:chart|graph)|pie[ -]?charts?|donut|flow[ -]?charts?|mind[ -]?maps?|concept maps?|state[ -]?(?:machines?|charts?)|statecharts?|sequence diagrams?|number[ -]?lines?|inequality[ -]?graphs?|prisms?|pyramids?|cones?|spheres?|solids?|graphs?|plots?)`;

function addSpans(text: string, kind: DiagramKind, patterns: RegExp[], spans: Span[]) {
  for (const pattern of patterns) {
    const flags = pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g';
    for (const match of text.matchAll(new RegExp(pattern.source, flags))) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      if (end > start) spans.push({ kind, start, end });
    }
  }
}

function overlaps(a: Span, b: Span): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Split only at a new figure request, not at every “and” inside a geometry relationship. */
function requestSegments(text: string): string[] {
  type Cut = { at: number; next: number };
  const cuts: Cut[] = [];
  const conjunction = new RegExp(`\\b(?:and|plus|also)\\s+(?:then\\s+)?(?=(?:(?:a|an|the|another|additional)\\s+)?${figureAfterConjunction}\\b)`, 'gi');
  for (const match of text.matchAll(conjunction)) {
    const at = match.index ?? 0;
    const before = text.slice(0, at);
    const after = text.slice(at + match[0].length, at + match[0].length + 180);
    // “triangle and a circle inscribed in it” is one relationship, not two requests. A later
    // independent “and a circle” has no such continuation and is split normally.
    const continuation = /\b(?:inscribed|inside|within)\b[\s\S]{0,60}\b(?:in|inside|within)\s+(?:it|them)\b/i.test(after)
      || (/\bincircle\b/i.test(after) && /\btriangle\b/i.test(before));
    if (!continuation) cuts.push({ at, next: at + match[0].length });
  }
  // A new sentence beginning with an explicit visual verb is also a new request. Do not split
  // before “Inscribe a circle…” because that often completes the preceding shape relationship.
  const sentence = /[.!?;]\s+(?=(?:draw|show|make|create|sketch|plot|graph|visualize|illustrate|build)\b)/gi;
  for (const match of text.matchAll(sentence)) {
    const at = (match.index ?? 0) + 1;
    cuts.push({ at, next: (match.index ?? 0) + match[0].length });
  }
  const thenSentence = /\bthen\s+(?=(?:draw|show|make|create|sketch|plot|graph|visualize|illustrate|build)\b)/gi;
  for (const match of text.matchAll(thenSentence)) {
    const at = match.index ?? 0;
    cuts.push({ at, next: at + match[0].length });
  }
  cuts.sort((a, b) => a.at - b.at);
  const segments: string[] = [];
  let cursor = 0;
  for (const cut of cuts) {
    if (cut.at < cursor || cut.at <= 0) continue;
    if (text.slice(cursor, cut.at).trim()) segments.push(text.slice(cursor, cut.at));
    cursor = cut.next;
  }
  if (text.slice(cursor).trim()) segments.push(text.slice(cursor));
  return segments.length ? segments : [text];
}

/**
 * Select all families explicitly present in this turn. `primary` is a compatibility fallback for
 * inherited/generic requests, not a reason to erase another explicitly detected family.
 */
export function selectDrawingKinds(text: string, primary: DiagramKind, explicitVisual: boolean): DiagramKind[] {
  const explicitGeometry = /\b(?:cartesian|coordinate[ -]?geometry)\b/i;
  const explicitCoordinateCircle = /\bcoordinate[ -]?circles?\b/i;
  const coordinateShape = /\b(?:triangles?|polygons?|quadrilaterals?)\b/i;
  const sharedCoordinates = /\b(?:coordinates|vertices|vertex)\b/i;
  const geometryPattern = /\b(?:cartesian|coordinate[ -]?geometry|perpendicular bisectors?|circumcircles?|unit circles?|medians?|rotation|translation|dilation|constructions?)\b/i;
  const mentioned = new Set<DiagramKind>();

  const families: Family[] = [
    ['cylinder-section', /\bcylinder\b[\s\S]{0,50}\b(?:cross[ -]?section|section|slice|sliced)\b/i],
    ['curve-plot', /\b(?:parametric|polar|implicit)\b[\s\S]{0,60}\b(?:curve|curves|plot|graph|equation)\b/i],
    ['inequality-graph', /\b(?:inequalit(?:y|ies)|feasible[ -]?regions?|systems? of inequalities)\b/i],
    ['number-line', /\bnumber[ -]?lines?\b/i],
    ['plot', /\b(?:plot|graph)\b[\s\S]{0,60}\b(?:function|functions|curves?|points?|equations?)\b|\by\s*=\s*[^;\n]+/i, /\b(?:parametric|polar|implicit|inequalit(?:y|ies)|feasible[ -]?region)\b/i],
    ['bar-chart', /\bbar[ -]?(?:chart|graph)\b/i],
    ['line-chart', /\bline[ -]?(?:chart|graph)\b/i],
    ['pie-chart', /\b(?:pie|donut)(?:[ -]?charts?)?\b/i],
    ['flowchart', /\bflow[ -]?charts?\b/i],
    ['mind-map', /\b(?:mind[ -]?maps?|concept maps?|org[ -]?charts?|hierarchical trees?|family trees?)\b/i],
    ['state-machine', /\b(?:state[ -]?(?:machines?|charts?)|statecharts?)\b/i],
    ['sequence-diagram', /\b(?:UML[ -]?)?sequence diagrams?\b/i],
    ['solid', /\b(?:3D|three[ -]dimensional)\b[\s\S]{0,80}\b(?:solid|prism|pyramid|cone|sphere)\b|\bsolid\b[\s\S]{0,40}\b(?:prism|pyramid|cone|sphere)\b|\b(?:prism|pyramid|cone|sphere)\b[\s\S]{0,40}\b(?:solid|net)\b/i],
  ];
  for (const [kind, pattern, exclude] of families) {
    if (pattern.test(text) && (!exclude || !exclude.test(text))) mentioned.add(kind);
  }
  // A bare prism/pyramid/cone/sphere is an explicit solid request when the turn asks to draw it.
  if ((explicitVisual || primary === 'solid') && /\b(?:prism|pyramid|cone|sphere)\b/i.test(text)) mentioned.add('solid');

  for (const segment of requestSegments(text)) {
    const spans: Span[] = [];
    addSpans(segment, 'triangle-incircle', triangleIncircleRelationships, spans);
    addSpans(segment, 'inscribed-square', inscribedSquareRelationships, spans);
    addSpans(segment, 'polygon-reflection', polygonReflectionRelationships, spans);
    addSpans(segment, 'right-triangle-squares', rightTriangleSquaresRelationships, spans);
    const circleInSquare = circleInSquareRelationships.some(pattern => pattern.test(segment));
    if (circleInSquare) addSpans(segment, 'geometry', circleInSquareRelationships, spans);
    addSpans(segment, 'geometry', [/\bregular\s+polygons?\b/i], spans);
    if (explicitVisual || primary === 'coordinate-circle' || explicitCoordinateCircle.test(segment)) {
      addSpans(segment, 'coordinate-circle', coordinateCircleRelationships, spans);
    }

    // A circle centered inside an incircle/inscribed-square relationship is not a second
    // coordinate-circle request. Overlapping specialized spans win; separately segmented
    // coordinate-circle requests are untouched.
    const otherSpans = spans.filter(span => span.kind !== 'coordinate-circle');
    for (let index = spans.length - 1; index >= 0; index--) {
      const span = spans[index];
      if (span.kind === 'coordinate-circle' && otherSpans.some(other => overlaps(span, other))) spans.splice(index, 1);
    }
    for (const span of spans) mentioned.add(span.kind);

    const coordinateGeometry = explicitGeometry.test(segment)
      || (sharedCoordinates.test(segment) && (!/\bcircle\b/i.test(segment) || coordinateShape.test(segment)))
      || (/\(\s*[+-]?\d/.test(segment) && coordinateShape.test(segment));
    const geometryHere = coordinateGeometry || geometryPattern.test(segment) || spans.some(span => span.kind === 'geometry');
    const specializedGeometryShape = circleInSquare || spans.some(span => ['triangle-incircle', 'polygon-reflection', 'right-triangle-squares', 'inscribed-square'].includes(span.kind));
    if (geometryHere && !(specializedGeometryShape && !explicitGeometry.test(segment))) mentioned.add('geometry');

    const specializedHere = circleInSquare || spans.some(span => span.kind !== 'geometry');
    if (!specializedHere && !geometryHere) {
      for (const [kind, pattern] of genericShapes) {
        if (pattern.test(segment)) mentioned.add(kind);
      }
    }
  }

  if (!mentioned.size) return [primary];
  // Do not re-add a primary generic/geometry format merely because it won the old single-kind
  // priority ordering. Dedicated primary formats remain a useful fallback if detection missed them.
  const fallbackPrimary = !['circle', 'rectangle', 'polygon', 'triangle', 'geometry', 'coordinate-circle'].includes(primary);
  if (fallbackPrimary && !mentioned.has(primary)) mentioned.add(primary);
  if (mentioned.has(primary)) return [primary, ...[...mentioned].filter(kind => kind !== primary)];
  return [...mentioned];
}
