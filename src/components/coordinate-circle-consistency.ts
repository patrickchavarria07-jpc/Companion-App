import { axisIntersections, coordinateCircleSpec, requestedCircleAxes } from '../../shared/coordinate-circle';
import { trim } from '../diagram-geometry';

/**
 * Catch explicitly claimed numeric axis coordinates only. Symbolic expressions, reversed phrasing,
 * and other mathematical claims are intentionally not interpreted or certified by this check.
 */
export function circleAnswerWarning(request: string, answer: string): string | undefined {
  const circle = coordinateCircleSpec(request);
  if (!circle) return undefined;
  const axes = requestedCircleAxes(request);
  if (!axes.length) return undefined;
  const prose = answer.replace(/```[^\n]*\n[\s\S]*?(?:```|$)/g, ' ')
    .replace(/\\(?:left|right)/g, '').replace(/\\[()[\]]/g, '').replace(/−/g, '-');
  const number = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
  for (const axis of axes) {
    const axisMention = new RegExp(`\\b${axis}[ -]?(?:axis|intercepts?)\\b`, 'gi');
    const correct = axisIntersections(circle, axis);
    for (const match of prose.matchAll(axisMention)) {
      const after = prose.slice(match.index! + match[0].length, match.index! + match[0].length + 300).split(/\n|[.!?](?=\s|$)/)[0];
      if (/\b(?:not|isn't|aren't|incorrect|wrong|example)\b/i.test(after)) continue;
      const coordinates = [...after.matchAll(new RegExp(`\\(\\s*(${number})\\s*,\\s*(${number})\\s*\\)`, 'g'))];
      for (const coordinate of coordinates) {
        const x = Number(coordinate[1]), y = Number(coordinate[2]);
        if ((axis === 'x' ? y : x) !== 0) continue;
        const token = axis === 'x' ? coordinate[1] : coordinate[2];
        const decimals = token.includes('.') ? token.split('.')[1].length : 0;
        const tolerance = 0.5 * 10 ** -decimals + 1e-10;
        const value = axis === 'x' ? x : y;
        if (!correct.some(point => Math.abs((axis === 'x' ? point.x : point.y) - value) <= tolerance)) {
          const values = correct.length ? correct.map(point => `(${trim(point.x, 6)}, ${trim(point.y, 6)})`).join(' and ') : 'no intersections';
          return `The stated ${axis}-axis coordinate conflicts with the circle in your question. Calculated ${axis}-axis intersection${correct.length === 1 ? '' : 's'}: ${values}${correct.length ? ' (approximately)' : ''}.`;
        }
      }
    }
  }
  return undefined;
}
