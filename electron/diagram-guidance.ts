import { defaultDiagramMode, defaultPrompt, type DiagramMode, type Message } from '../shared/protocol';
import { drawingInstructions, drawingLanguage, type DiagramKind } from '../shared/drawing';
import { axisIntersections, coordinateCircleSpec, requestedCircleAxes } from '../shared/coordinate-circle';

const triangleTopic = /\b(?:pythagorean|pythagoras(?:['’]s)?\s+theorem|hypotenuse|right[ -]+(?:angled?[ -]+)?triangle)s?\b|a[²2]\s*\+\s*b[²2]\s*=\s*c[²2]|a\^2\s*\+\s*b\^2\s*=\s*c\^2/i;
const textOnly = /\b(?:no|without)\s+(?:any\s+)?(?:diagrams?|drawings?|circles?|rectangles?|triangles?|graphs?|plots?|flowcharts?|pictures?|images?|visuals?)\b|\btext[ -]only\b|\b(?:don't|do not)\s+(?:draw|include|show|add|make|create)\s+(?:(?:any|a|the)\s+)?(?:diagrams?|drawings?|circles?|rectangles?|triangles?|graphs?|plots?|flowcharts?|pictures?|images?|visuals?)\b|\b(?:huwag|walang)\s+(?:diagram|larawan|drawing)/i;
const wordMeaning = /\b(?:meaning|define|definition|translate|translation|vocabulary|synonym|antonym|kahulugan)\b|\bwhat\s+(?:does|do)\b[\s\S]*\bmean\b|\bwhat\s+is\b[\s\S]*\bword\b|\b(?:ibig\s+sabihin|ano\s+ang\s+ibig)/i;
const creativeTask = /\b(?:poem|poetry|song|lyrics|fiction|biography|short story|novel)\b/i;
const explicitDrawing = /\b(?:draw|show|include|add|make|create|sketch|graph|visuali[sz]e|illustrate)\b[\s\S]*\b(?:diagram|triangle|polygon|circle|rectangle|square|graph|plot|flowchart)\b|\b(?:with|using)\s+(?:a\s+|the\s+)?(?:diagram|drawing|figure|illustration|picture)\b/i;
/**
 * Explicit visual intent in the latest user turn. Topic words alone ("geometry", "area", "quiz")
 * are not a request to draw, so on-request mode never injects a schema for plain math prose.
 */
const visualRequest = /\b(?:draw|sketch|plot|graph|visuali[sz]e|illustrate|build)\b|\bmap\s+out\b|\b(?:show|include|add|make|create|give me)\b[\s\S]{0,80}\b(?:diagram|drawing|figure|picture|visual|graph|plot|chart|flowchart|triangle|circle|rectangle|square|polygon|axes|axis|angles?)\b|\bwith (?:a |the )?(?:diagram|drawing|graph|plot|figure|illustration)\b|\b(?:diagram|flowchart|graph|plot)\s+of\b/i;
/** Figure-tweaking continuations ("make it bigger") extend an explicit request instead of re-asking. */
const drawingContinuation = /\b(?:it|that|this|another|one|more)\b|^next$/i;

/** Short, recognizable continuations may inherit a topic from prior USER turns only. */
function isFollowUp(text: string): boolean {
  if (text.length > 240) return false;
  const core = text.trim()
    .replace(/^(?:(?:please|okay|ok|yes|now|can you|could you)\s*[,.:!?]?\s*)+/i, '')
    .replace(/[.!?]+$/, '').replace(/,?\s+please$/i, '')
    .replace(/\s+(?:without answers|with answers|don't show answers|do not show answers|without the answers)$/i, '')
    .trim();
  // Match the entire continuation, not just its prefix: "quiz questions about history"
  // must not inherit a geometry topic just because it starts with "quiz questions".
  const patterns = [
    /^(?:(?:give|make|create|show)\s+(?:me\s+)?)?(?:(?:a|some|another|more|one|two|three|\d+)\s+)*(?:practice\s+|quiz\s+)?(?:questions?|quiz(?:zes)?|examples?|problems?|exercises?)(?:\s+(?:about|on|from)\s+(?:it|this|that|this topic|the lesson|the topic))?$/i,
    /^(?:quiz|test)\s+me(?:\s+again)?$/i,
    /^(?:another|one more)(?:\s+(?:example|question|problem|quiz))?$|^(?:next|continue)$/i,
    /^explain\s+(?:it|that|this|again)(?:\s+(?:again|more|more simply))?$/i,
    /^make\s+(?:it|that|this)\s+(?:easier|simpler|harder|bigger|larger|smaller)$/i,
    /^(?:show|draw)\s+(?:me\s+)?(?:a\s+|the\s+)?(?:diagram|triangle|polygon|circle|rectangle|square|graph|plot|flowchart)$/i,
    /^(?:draw|show|make|create)\s+(?:it|that|this|another(?:\s+one)?|one more|some more)(?:\s+(?:again|bigger|smaller|larger|simpler|easier|harder))?$/i,
    /^(?:explain|describe|show)\s+(?:it|that|this|the)?\s*[\w'’-]*(?:\s+[\w'’-]+){0,4}\s+with\s+(?:a|the)\s+(?:diagram|drawing|figure|illustration|picture)$/i,
    /^why\s+(?:do we|should I|must we)\s+(?:take|use)\s+(?:the\s+|a\s+)?square root(?:\s+(?:at the end|here))?$/i,
    /^(?:find|solve for|what about)\s+[abc]$/i,
  ];
  return patterns.some(pattern => pattern.test(core));
}

/** Select a small format from user context only; never from model output or sources. */
export function drawingKind(messages: Message[], mode: DiagramMode = defaultDiagramMode): DiagramKind | undefined {
  if (mode === 'off') return undefined;
  const turns = messages.filter(message => message.role === 'user');
  const latestUser = turns.at(-1)?.content.trim() ?? '';
  // On-request mode only guides figures the user actually asked to see. Short continuations of an
  // explicit request ("make it bigger") extend it; other follow-ups and prior lessons cannot create one.
  if (mode === 'request' && !visualRequest.test(latestUser)) {
    const priorRequest = turns.slice(0, -1).some(turn => visualRequest.test(turn.content));
    if (!priorRequest || !isFollowUp(latestUser) || !drawingContinuation.test(latestUser)) return undefined;
  }
  let fallbackFlowchart = false;
  for (let index = turns.length - 1, depth = 0; index >= 0 && depth < 8; index--, depth++) {
    const text = turns[index].content.trim();
    if (textOnly.test(text)) return undefined;
    if (creativeTask.test(text) && !explicitDrawing.test(text) && !/\bflow[ -]?chart\b/i.test(text)) return undefined;
    if (wordMeaning.test(text) && !explicitDrawing.test(text)) return undefined;
    if (/\b(?:pie|donut)\b/i.test(text) && (/\b(?:chart|graph|data|values?|slices?)\b/i.test(text) || /\b(?:draw|show|make|create|plot|graph)\b/i.test(text))) return 'pie-chart';
    if (/\bnumber[ -]?lines?\b/i.test(text) || (/\bintervals?\b/i.test(text) && /\b(?:solution|inequal|number|draw|plot|graph)\b/i.test(text))) return 'number-line';
    const inequalityWords = /\b(?:inequalit(?:y|ies)|feasible[ -]?regions?|systems? of inequalities)\b/i.test(text);
    const comparisonRequest = /\b(?:draw|show|plot|graph|sketch|visualize|illustrate)\b/i.test(text)
      && /(?:<=|>=|(?<=\s)[<>](?=\s))/i.test(text)
      && !/\bpiecewise\b|\bf\s*\(\s*x\s*\)\s*=|\bbranches?\b/i.test(text);
    if (inequalityWords || comparisonRequest) return 'inequality-graph';
    const visualMath = /\b(?:draw|show|plot|graph|sketch|visualize|illustrate|make|create)\b/i.test(text);
    const parametric = /\bparametric\b/i.test(text) || (visualMath && /\b[xy]\s*=\s*[^;\n]*\bt\b/i.test(text));
    const polar = /\bpolar\b/i.test(text) || (visualMath && /\br\s*=\s*[^;\n]*(?:theta|\bt\b)/i.test(text));
    const equationLeft = text.split('=')[0];
    const implicitEquation = /=/.test(text) && /(?:x[^=;\n]*[+\-*/][^=;\n]*y|y[^=;\n]*[+\-*/][^=;\n]*x)/i.test(equationLeft);
    const implicit = /\bimplicit\b/i.test(text) || (visualMath && implicitEquation);
    if ((parametric || polar || implicit) && /\b(?:curve|curves|equation|graph|plot|draw|show|sketch|visualize|illustrate|parametri[sz]e)\b/i.test(text)) return 'curve-plot';
    if (/\b(?:line[ -]chart|line[ -]graph)\b/i.test(text)) return 'line-chart';
    if (/\b(?:reflect(?:ion|ed)?|mirror)\b/i.test(text) && /\b(?:polygon|quadrilateral|triangle|vertices)\b/i.test(text)) return 'polygon-reflection';
    if (/\b(?:bar[ -]chart|bar[ -]graph)\b/i.test(text)) return 'bar-chart';
    if (/\bcylinder\b/i.test(text) && /\b(?:cross[ -]?section|section|slice|sliced)\b/i.test(text)) return 'cylinder-section';
    if (/\btriangle\b/i.test(text) && /\bcircle\b/i.test(text) && /\b(?:inscrib(?:e|ed)|incircle)\b/i.test(text)) return 'triangle-incircle';
    if (/\b(?:mind[ -]?maps?|concept maps?|org[ -]?charts?|hierarchical trees?|family trees?)\b/i.test(text)) return 'mind-map';
    if (/\b(?:UML[ -]?)?sequence diagrams?\b/i.test(text)) return 'sequence-diagram';
    if (/\b(?:3D|three[ -]dimensional)\b/i.test(text) && /\b(?:solid|prism|pyramid|cone|sphere)\b/i.test(text)
      || /\b(?:prism|pyramid|cone|sphere)\b/i.test(text) && /\b(?:draw|show|make|create|sketch|solid|net)\b/i.test(text)) return 'solid';
    if (/\b(?:regular polygons?|perpendicular bisectors?|circumcircles?|unit circles?|medians?|rotation|translation|dilation|constructions?)\b/i.test(text)
      && /\b(?:draw|show|construct|geometry|plot|graph|sketch|make|create)\b/i.test(text)) return 'geometry';
    if (/\b(?:state machine|statechart)\b/i.test(text) && /\b(?:map|draw|show|diagram|chart)\b/i.test(text)) return 'state-machine';
    // Keep the established generic lifecycle fallback for older prompt suites; explicit statecharts
    // use their dedicated notation above.
    if (/\blifecycle\b/i.test(text) && /\b(?:map|draw|show|diagram|chart)\b/i.test(text)) return 'flowchart';
    // A Pythagorean diagram with squares on the sides is not a plain triangle or rectangle.
    if ((/\bsquares\b/i.test(text) || /\bsquare\b[\s\S]{0,60}\b(?:on|attached|built)\b/i.test(text)) &&
      /\b(?:triangles?|pythagorean|pythagoras)\b/i.test(text) &&
      /\b(?:sides?|legs?|attached|built|theorem)\b/i.test(text)) return 'right-triangle-squares';
    // Match the relationship, not merely both shape names: a circle inscribed in a square is different.
    const squareInCircle = /\bsquare\b[^.?!]{0,100}\b(?:inscribed|inside|within)\b[^.?!]{0,60}\bcircle\b/i.test(text)
      || /\bcircle\b[^.?!]{0,80}\b(?:with|containing|contains)\b[^.?!]{0,40}\b(?:an?\s+)?inscribed\s+square\b/i.test(text)
      || /\bcircle\b[^.?!]{0,80}\bwith\b[^.?!]{0,40}\bsquare\b[^.?!]{0,40}\binscribed\b/i.test(text);
    if (squareInCircle) return 'inscribed-square';
    // A coordinate circle needs axes rather than the generic radius-only circle renderer.
    if (/\bcircles?\b/i.test(text) && /\b(?:cent(?:er|re)(?:ed|red)?|origin)\b/i.test(text) &&
      (/\(\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*,\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*\)/.test(text) || /\borigin\b/i.test(text)) &&
      /\b(?:draw|show|graph|plot|sketch|diagram|axes|axis|coordinate)\b/i.test(text)) return 'coordinate-circle';
    if (/\bflow[ -]?charts?\b/i.test(text)) return 'flowchart';
    // Coordinate-based shape problems need one shared plane, not a standalone schematic.
    if (/\b(?:vertices|vertex|coordinates?|axes|axis|cartesian|polygons?|quadrilaterals?)\b/i.test(text) &&
      /\b(?:draw|plot|graph|show|sketch|visualize|illustrate)\b/i.test(text) &&
      (/\b(?:triangles?|polygons?|quadrilaterals?|vertices|vertex|cartesian|coordinate)\b/i.test(text) || /\(\s*[+-]?\d/.test(text))) return 'geometry';
    if (/^(?:(?:please|can you|could you)\s+)*(?:plot|graph)\b/i.test(text) ||
      /\b(?:draw|show|make|create|explain|teach|sketch|graph|visuali[sz]e|illustrate)\b[\s\S]*\b(?:graphs?|plots?)\b/i.test(text)) return 'plot';
    if ((/\b(?:vertices|vertex|coordinates?)\b/i.test(text) && /\b(?:triangles?|polygons?)\b/i.test(text)) ||
      (explicitDrawing.test(text) && /\bpolygons?\b/i.test(text))) return 'polygon';
    const geometry = explicitDrawing.test(text) || /\b(?:teach|lesson|geometry|area|perimeter|circumference|radius|diameter|quiz|calculate|find)\b/i.test(text);
    if (geometry && /\b(?:circle|circles)\b/i.test(text)) return 'circle';
    if (geometry && /\b(?:rectangle|rectangles|square|squares)\b/i.test(text) && !/square root/i.test(text)) return 'rectangle';
    if (triangleTopic.test(text) || (geometry && /\btriangles?\b/i.test(text))) return 'triangle';
    const diagramMention = explicitDrawing.test(text) && /\bdiagram\b/i.test(text) && !isFollowUp(text);
    if (diagramMention) {
      // "A diagram of/about/showing X" names its own subject and stays a flowchart.
      if (/\bdiagram\b[^\n]{0,60}\b(?:of|about|showing|depicting|illustrating|covering)\b/i.test(text)) return 'flowchart';
      // A generic diagram request on the latest turn ("can you make a simple diagram") first
      // follows the established topic, falling back to the flowchart schema when none exists.
      if (index === turns.length - 1) fallbackFlowchart = true;
      else return 'flowchart';
    } else if (/\b(?:acute|obtuse|reflex|straight|right)[ -]?angles?\b|\bangles?\b|\b\d+(?:\.\d+)?\s*(?:°|degrees?)\b/i.test(text)
      && /\b(?:draw|show|sketch|plot|graph|visuali[sz]e|illustrate|make|create)\b/i.test(text)
      // Shapes drawn with angle words are shape requests first ("right-angled triangle").
      && !/\b(?:triangles?|polygons?|quadrilaterals?|rectangles?|squares?|circles?|flow ?charts?|vertices|coordinates?)\b/i.test(text)) return 'geometry';
    else if (!isFollowUp(text)) return undefined;
  }
  return fallbackFlowchart ? 'flowchart' : undefined;
}

/**
 * Return every explicitly requested figure family, rather than collapsing a mixed request to one
 * schema. The original single-kind selector remains the compatibility fallback for callers that
 * need one format; guidance uses this list so a mixed answer can contain one fence per family.
 */
export function drawingKinds(messages: Message[], mode: DiagramMode = defaultDiagramMode): DiagramKind[] {
  const primary = drawingKind(messages, mode);
  if (!primary) return [];
  const latestUser = [...messages].reverse().find(message => message.role === 'user')?.content ?? '';
  // In on-request mode a short continuation must not resurrect unrelated figures from an old turn.
  if (mode === 'request' && !visualRequest.test(latestUser)) return [primary];
  const explicitGeometry = /\b(?:cartesian|coordinate[ -]?geometry)\b/i;
  const explicitCoordinateCircle = /\bcoordinate[ -]?circles?\b/i;
  const coordinateShape = /\b(?:triangles?|polygons?|quadrilaterals?)\b/i;
  const sharedCoordinates = /\b(?:coordinates|vertices|vertex)\b/i;
  // A circle with center coordinates keeps its specialized format; vertices or several
  // coordinate shapes instead call for one shared Cartesian plane.
  const coordinateGeometry = explicitGeometry.test(latestUser)
    || (sharedCoordinates.test(latestUser) && (!/\bcircle\b/i.test(latestUser) || coordinateShape.test(latestUser)))
    || (/\(\s*[+-]?\d/.test(latestUser) && coordinateShape.test(latestUser));
  const families: [DiagramKind, RegExp, RegExp?][] = [
    ['right-triangle-squares', /\b(?:squares?\b[\s\S]{0,60}\b(?:on|attached|built)\b[\s\S]{0,40}\b(?:sides?|legs?)|pythagorean (?:diagram|triangle))\b/i],
    ['triangle-incircle', /\b(?:incircle|circle\b[\s\S]{0,50}\binscrib(?:e|ed|ing)\b[\s\S]{0,40}\btriangle)\b/i],
    ['coordinate-circle', /\bcoordinate[ -]?circles?\b|\bcircle\b[\s\S]{0,80}\b(?:origin|center(?:ed)?)\b|\bcircle\b[\s\S]{0,40}\(\s*[+-]?\d/i],
    ['inscribed-square', /\binscribed squares?\b|\bsquare\b[\s\S]{0,60}\binscribed\b[\s\S]{0,40}\bcircle\b/i],
    ['polygon-reflection', /\b(?:reflection|reflected|mirror)\b[\s\S]{0,60}\b(?:polygon|triangle|quadrilateral|vertices)\b/i],
    ['cylinder-section', /\bcylinder\b[\s\S]{0,50}\b(?:cross[ -]?section|section|slice)\b/i],
    ['curve-plot', /\b(?:parametric|polar|implicit)\b[\s\S]{0,60}\b(?:curve|curves|plot|graph|equation)\b/i],
    ['inequality-graph', /\b(?:inequalit(?:y|ies)|feasible[ -]?regions?)\b/i],
    ['number-line', /\bnumber[ -]?lines?\b/i],
    ['plot', /\b(?:plot|graph)\b[\s\S]{0,60}\b(?:function|functions|curves?|points?|equations?)\b|\by\s*=\s*[^;\n]+/i, /\b(?:parametric|polar|implicit|inequalit(?:y|ies)|feasible[ -]?region)\b/i],
    ['bar-chart', /\bbar[ -]?(?:chart|graph)\b/i],
    ['line-chart', /\bline[ -]?(?:chart|graph)\b/i],
    ['pie-chart', /\b(?:pie|donut)(?:[ -]?charts?)?\b/i],
    ['flowchart', /\bflow[ -]?charts?\b/i],
    ['mind-map', /\b(?:mind[ -]?maps?|concept maps?|org[ -]?charts?|hierarchical trees?|family trees?)\b/i],
    ['state-machine', /\b(?:state[ -]?(?:machines?|charts?)|statecharts?)\b/i],
    ['sequence-diagram', /\b(?:UML[ -]?)?sequence diagrams?\b/i],
    ['solid', /\b(?:3D|three[ -]dimensional)\b[\s\S]{0,80}\b(?:solid|prism|pyramid|cone|sphere)\b|\b(?:prism|pyramid|cone|sphere)\b[\s\S]{0,40}\b(?:solid|net)\b/i],
    ['geometry', /\b(?:cartesian|coordinate[ -]?geometry|regular polygons?|perpendicular bisectors?|circumcircles?|unit circles?|medians?|rotation|translation|dilation|constructions?)\b/i],
    ['circle', /\bcircles?\b/i, /\b(?:coordinate[ -]?circle|incircle|inscribed squares?|pythagorean)\b/i],
    ['rectangle', /\b(?:rectangles?|squares?)\b/i, /\b(?:inscribed squares?|pythagorean)\b/i],
    ['polygon', /\b(?:polygons?|quadrilaterals?)\b/i, /\b(?:coordinate geometry|cartesian|reflection|reflected|mirror|regular polygons?)\b/i],
    ['triangle', /\btriangles?\b/i, /\b(?:incircle|pythagorean|squares?\b[\s\S]{0,60}\b(?:on|attached|built))\b/i],
  ];
  const mentioned = families.filter(([, pattern, exclude]) => pattern.test(latestUser) && (!exclude || !exclude.test(latestUser))).map(([kind]) => kind);
  if (coordinateGeometry && !mentioned.includes('geometry')) mentioned.push('geometry');
  const has = (kind: DiagramKind) => mentioned.includes(kind);
  const is = (kind: DiagramKind) => has(kind) || primary === kind;
  const dedicatedGeometryShape = is('triangle-incircle') || is('polygon-reflection') || is('right-triangle-squares') || is('inscribed-square');
  // A specialized shape contains generic shape words, but is not a second request for those shapes.
  const filtered = mentioned.filter(kind => {
    if (kind === 'geometry' && coordinateGeometry && dedicatedGeometryShape && !explicitGeometry.test(latestUser)) return false;
    if (coordinateGeometry && is('geometry') && (kind === 'circle' || kind === 'rectangle' || kind === 'polygon' || kind === 'triangle' || kind === 'coordinate-circle' && !explicitCoordinateCircle.test(latestUser))) return false;
    if (kind === 'circle' && (is('coordinate-circle') || is('triangle-incircle') || is('inscribed-square') || is('right-triangle-squares'))) return false;
    if (kind === 'triangle' && (is('triangle-incircle') || is('right-triangle-squares') || is('polygon-reflection'))) return false;
    if (kind === 'rectangle' && (is('inscribed-square') || is('right-triangle-squares'))) return false;
    if (kind === 'polygon' && (is('polygon-reflection') || is('geometry') && /coordinate[ -]?geometry|cartesian|regular polygons?/i.test(latestUser))) return false;
    if (kind === 'coordinate-circle' && (is('inscribed-square') || is('triangle-incircle') || is('right-triangle-squares')) && !explicitCoordinateCircle.test(latestUser)) return false;
    return true;
  });
  const unique = [...new Set(filtered)];
  if (!unique.length) return [primary];
  const primaryIsGenericOverlap = primary === 'triangle' && unique.some(kind => kind === 'triangle-incircle' || kind === 'right-triangle-squares' || kind === 'polygon-reflection')
    || primary === 'circle' && unique.some(kind => kind === 'coordinate-circle' || kind === 'triangle-incircle' || kind === 'inscribed-square')
    || primary === 'rectangle' && unique.includes('inscribed-square')
    || primary === 'polygon' && unique.includes('polygon-reflection')
    || primary === 'geometry' && !explicitGeometry.test(latestUser) && unique.some(kind =>
      kind === 'coordinate-circle' || kind === 'triangle-incircle' || kind === 'inscribed-square' || kind === 'polygon-reflection' || kind === 'right-triangle-squares');
  if (unique.length === 1) {
    if (unique[0] === 'geometry' && coordinateGeometry) return unique;
    return primaryIsGenericOverlap ? unique : [primary];
  }
  return [...new Set(primaryIsGenericOverlap ? unique : [primary, ...unique])];
}

/** Deliberately replaced system prompts remain untouched. Additive user instructions stay last. */
export function withDiagramGuidance(systemPrompt: string, messages: Message[], mode: DiagramMode = defaultDiagramMode): string {
  if (!systemPrompt.startsWith(defaultPrompt)) return systemPrompt;
  const kinds = drawingKinds(messages, mode);
  if (!kinds.length) return systemPrompt;
  const latestUser = [...messages].reverse().find(message => message.role === 'user')?.content ?? '';
  const multipleGuidance = kinds.length > 1 ? `\nThis turn requests multiple figure families. Emit a separate fenced ${drawingLanguage} JSON object for each requested family, with prose outside the fences. Do not merge different diagram types into one object.` : '';
  const annotationGuidance = kinds.includes('plot') && /\b(?:asymptotes?|intercepts?|holes?|discontinuit(?:y|ies))\b/i.test(latestUser)
    ? '\nFor a single expression curve, set "showIntercepts":true if intercepts are requested. Give requested asymptotes as "asymptotes":[{"type":"vertical","x":2},{"type":"linear","slope":1,"intercept":2}]; the linear form also supports horizontal lines with slope 0. Give removable holes as "holes":[{"x":1,"y":2}] only if they actually exist. Do not invent annotations; use an empty array if none exist. These are examples, not answers: calculate the correct values for the question. Represent a single function as one expression curve even when it has disconnected branches; the app splits it at discontinuities. Do not add asymptotes as ordinary curves; the app draws them dashed and checks candidates numerically.'
    : '';
  const circle = kinds.includes('coordinate-circle') ? coordinateCircleSpec(latestUser) : undefined;
  const axes = circle ? requestedCircleAxes(latestUser) : [];
  const circleFacts = circle && axes.length ? '\nVerified circle calculations for this request (coordinates are approximate; do not round them to whole numbers): '
    + axes.map(axis => {
      const points = axisIntersections(circle, axis);
      return `${axis}-axis: ${points.length ? points.map(point => `(${Number(point.x.toPrecision(10))}, ${Number(point.y.toPrecision(10))})`).join(' and ') : 'no intersections'}`;
    }).join('; ') + '. Use these coordinates consistently in both your explanation and the diagram. If writing exact values, derive them from the circle equation; use the calculator for arithmetic.' : '';
  const loginGuidance = kinds.includes('flowchart') && /\b(?:login|log[ -]?in|sign[ -]?in)\b/i.test(latestUser) && /\b(?:lockout|locked|lock)\b/i.test(latestUser)
    ? '\nFor login lockout, follow the requested failure threshold exactly. After a bad password, increment attempts and use a decision comparing the updated count to the threshold: retry below it, lock at or above it. Never route every first failure straight to lockout. Grant access only after all requested authentication checks. Use "direction":"down" or omit it.' : '';
  const coordinateOption = kinds.includes('plot') ? '\nFor coordinate primitives and shapes (not function graphs), you may instead use: ' + drawingInstructions('geometry') : '';
  const chartGuidance = kinds.includes('bar-chart')
    ? (/\bhorizontal\b/i.test(latestUser) ? '\nUse "orientation":"horizontal" for the requested horizontal bars. ' : '')
      + (/\bstacked\b/i.test(latestUser) ? '\nUse "stacked":true for the requested stacked bars. ' : '')
    : kinds.includes('pie-chart') && /\bdonut\b/i.test(latestUser)
      ? '\nUse "donut":true for the requested donut chart. ' : '';
  return defaultPrompt + '\n\n' + kinds.map(drawingInstructions).join('\n\n') + multipleGuidance + coordinateOption + annotationGuidance + circleFacts + loginGuidance + chartGuidance + systemPrompt.slice(defaultPrompt.length);
}
