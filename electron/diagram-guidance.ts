import { defaultDiagramMode, defaultPrompt, type DiagramMode, type Message } from '../shared/protocol';
import { drawingInstructions, type DiagramKind } from '../shared/drawing';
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
    if (/\b(?:state machine|lifecycle)\b/i.test(text) && /\b(?:map|draw|show|diagram|chart)\b/i.test(text)) return 'flowchart';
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

/** Deliberately replaced system prompts remain untouched. Additive user instructions stay last. */
export function withDiagramGuidance(systemPrompt: string, messages: Message[], mode: DiagramMode = defaultDiagramMode): string {
  if (!systemPrompt.startsWith(defaultPrompt)) return systemPrompt;
  const kind = drawingKind(messages, mode);
  if (!kind) return systemPrompt;
  const latestUser = [...messages].reverse().find(message => message.role === 'user')?.content ?? '';
  const annotationGuidance = kind === 'plot' && /\b(?:asymptotes?|intercepts?|holes?|discontinuit(?:y|ies))\b/i.test(latestUser)
    ? '\nFor a single expression curve, set "showIntercepts":true if intercepts are requested. Give requested asymptotes as "asymptotes":[{"type":"vertical","x":2},{"type":"linear","slope":1,"intercept":2}]; the linear form also supports horizontal lines with slope 0. Give removable holes as "holes":[{"x":1,"y":2}] only if they actually exist. Do not invent annotations; use an empty array if none exist. These are examples, not answers: calculate the correct values for the question. Represent a single function as one expression curve even when it has disconnected branches; the app splits it at discontinuities. Do not add asymptotes as ordinary curves; the app draws them dashed and checks candidates numerically.'
    : '';
  const circle = kind === 'coordinate-circle' ? coordinateCircleSpec(latestUser) : undefined;
  const axes = circle ? requestedCircleAxes(latestUser) : [];
  const circleFacts = circle && axes.length ? '\nVerified circle calculations for this request (coordinates are approximate; do not round them to whole numbers): '
    + axes.map(axis => {
      const points = axisIntersections(circle, axis);
      return `${axis}-axis: ${points.length ? points.map(point => `(${Number(point.x.toPrecision(10))}, ${Number(point.y.toPrecision(10))})`).join(' and ') : 'no intersections'}`;
    }).join('; ') + '. Use these coordinates consistently in both your explanation and the diagram. If writing exact values, derive them from the circle equation; use the calculator for arithmetic.' : '';
  const loginGuidance = kind === 'flowchart' && /\b(?:login|log[ -]?in|sign[ -]?in)\b/i.test(latestUser) && /\b(?:lockout|locked|lock)\b/i.test(latestUser)
    ? '\nFor login lockout, follow the requested failure threshold exactly. After a bad password, increment attempts and use a decision comparing the updated count to the threshold: retry below it, lock at or above it. Never route every first failure straight to lockout. Grant access only after all requested authentication checks. Use "direction":"down" or omit it.' : '';
  const coordinateOption = kind === 'plot' ? '\nFor coordinate primitives and shapes (not function graphs), you may instead use: ' + drawingInstructions('geometry') : '';
  const chartGuidance = kind === 'bar-chart'
    ? (/\bhorizontal\b/i.test(latestUser) ? '\nUse "orientation":"horizontal" for the requested horizontal bars. ' : '')
      + (/\bstacked\b/i.test(latestUser) ? '\nUse "stacked":true for the requested stacked bars. ' : '')
    : kind === 'pie-chart' && /\bdonut\b/i.test(latestUser)
      ? '\nUse "donut":true for the requested donut chart. ' : '';
  return defaultPrompt + '\n\n' + drawingInstructions(kind) + coordinateOption + annotationGuidance + circleFacts + loginGuidance + chartGuidance + systemPrompt.slice(defaultPrompt.length);
}
