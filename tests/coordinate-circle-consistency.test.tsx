// @vitest-environment happy-dom
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { withDiagramGuidance } from '../electron/diagram-guidance';
import { defaultPrompt } from '../shared/protocol';
import { coordinateCircleSpec, axisIntersections } from '../shared/coordinate-circle';
import { circleAnswerWarning } from '../src/components/coordinate-circle-consistency';
import { MessageList } from '../src/components/MessageList';

const question = 'Draw a circle centered at (2, -3) with a radius of 5. Label the center and the points where it intersects the y-axis.';
const props = { busy: false, turnId: '', empty: null, onRetry: () => {}, onResend: () => {}, onRemove: () => {}, onCopyError: () => {} };

describe('coordinate circle answer consistency', () => {
  it('provides calculated values before the model writes, using the same geometry as the drawing', () => {
    const prompt = withDiagramGuidance(defaultPrompt, [{ role: 'user', content: question }]);
    const circle = coordinateCircleSpec(question)!;
    const points = axisIntersections(circle, 'y');
    expect(points[0].y).toBeCloseTo(-3 + Math.sqrt(21), 12);
    expect(points[1].y).toBeCloseTo(-3 - Math.sqrt(21), 12);
    expect(prompt).toContain('(0, 1.582575695)');
    expect(prompt).toContain('(0, -7.582575695)');
    expect(prompt).toContain('Use these coordinates consistently');
    expect(withDiagramGuidance('custom prompt', [{ role: 'user', content: question }])).toBe('custom prompt');
    const latexQuestion = String.raw`Draw a circle centered at \((2, -3)\) with a radius of \(5\). Label the points where it intersects the y-axis.`;
    expect(coordinateCircleSpec(latexQuestion)).toEqual(circle);
    expect(withDiagramGuidance(defaultPrompt, [{ role: 'user', content: latexQuestion }])).toContain('(0, 1.582575695)');
  });

  it('warns and gives computed points for the screenshot response in the real message path', () => {
    const answer = '```agila-diagram\n{"type":"coordinate-circle","center":[2,-3],"radius":5,"showYAxisIntersections":true}\n```\nA circle at (2, −3) with a radius of 5 reaches the y-axis at (0, 1) and (0, −7).';
    const html = renderToStaticMarkup(<MessageList {...props} messages={[{ id: 'u', role: 'user', content: question }, { id: 'a', role: 'assistant', content: answer }]} answer="" />);
    expect(html).toContain('class="circle-answer-warning"');
    expect(html).toContain('(0, 1.58258) and (0, -7.58258)');
    expect(html).toContain('C (2, -3)');
    expect(html).toContain('(0, 1) and (0, −7)'); // preserve rather than silently rewriting model text
  });

  it('accepts accurately rounded numbers and leaves symbolic, incomplete, or unrelated answers alone', () => {
    expect(circleAnswerWarning(question, 'The y-axis intersections are (0, 1.58) and (0, -7.58).')).toBeUndefined();
    expect(circleAnswerWarning(question, 'The y-axis intersects at (0, 1.6) and (0, -7.6).')).toBeUndefined();
    expect(circleAnswerWarning(question, 'The y-axis intersects at (0, -3+sqrt(21)) and (0, -3-sqrt(21)).')).toBeUndefined();
    expect(circleAnswerWarning(question, 'The y-axis intersections are being calculated.')).toBeUndefined();
    expect(circleAnswerWarning(question, 'The y-axis intersections are not (0, 1).')).toBeUndefined();
    expect(circleAnswerWarning('Plot a curve.', 'The y-axis is at (0, 1).')).toBeUndefined();
    expect(circleAnswerWarning(question, '```agila-diagram\n{"caption":"y-axis at (0,1)"}\n```')).toBeUndefined();
  });

  it('catches LaTeX numeric coordinates, and works for tangent and missing intersections', () => {
    expect(circleAnswerWarning(question, String.raw`The y-axis points are \((0,1)\) and \((0,-7)\).`)).toContain('conflicts');
    const tangent = 'Draw a circle centered at (5, 1) with a radius of 5. Mark intersections with the y-axis.';
    expect(circleAnswerWarning(tangent, 'The y-axis intersection is (0, 1).')).toBeUndefined();
    expect(circleAnswerWarning(tangent, 'The y-axis intersection is (0, 2).')).toContain('(0, 1)');
    const missing = 'Draw a circle centered at (6, 1) with a radius of 5. Mark intersections with the y-axis.';
    expect(circleAnswerWarning(missing, 'The y-axis intersection is (0, 1).')).toContain('no intersections');
  });

  it('does not compute from ambiguous or unrequested input', () => {
    const ambiguous = 'Draw a circle centered at (2, -3) or (4, 1) with a radius of 5. Mark y-axis intersections.';
    expect(coordinateCircleSpec(ambiguous)).toBeUndefined();
    expect(withDiagramGuidance(defaultPrompt, [{ role: 'user', content: ambiguous }])).not.toContain('Verified circle calculations');
    expect(circleAnswerWarning(ambiguous, 'The y-axis points are (0, 1).')).toBeUndefined();
    const noIntersection = 'Draw a circle centered at (2, -3) with radius of 5 without y-axis intersections.';
    expect(circleAnswerWarning(noIntersection, 'The y-axis points are (0, 1).')).toBeUndefined();
  });
});
