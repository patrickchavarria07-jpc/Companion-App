import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { drawingKind, withDiagramGuidance } from '../electron/diagram-guidance';
import { drawingInstructions, parseDrawing } from '../shared/drawing';
import { defaultPrompt } from '../shared/protocol';
import { Markdown } from '../src/Markdown';

const render = (diagram: unknown) => renderToStaticMarkup(<Markdown text={'```agila-diagram\n' + JSON.stringify(diagram) + '\n```'} />);
const user = (content: string) => ({ role: 'user' as const, content });
const distance = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1]);

describe('right triangle with external squares', () => {
  const diagram = { type: 'right-triangle-squares', a: 3, b: 4, c: 5, caption: 'A 3-4-5 right triangle with squares' };

  it('selects the supported format for the reported question', () => {
    const question = 'Show a right triangle with legs of length 3 and 4, and illustrate the Pythagorean theorem by drawing squares attached to each of its three sides.';
    expect(drawingKind([user(question)])).toBe('right-triangle-squares');
    expect(withDiagramGuidance(defaultPrompt, [user(question)])).toContain(drawingInstructions('right-triangle-squares'));
    expect(drawingKind([user(question + ' No diagrams.')])).toBeUndefined();
    // A topical mention without a draw request still selects the format in automatic mode.
    expect(drawingKind([user('Explain the Pythagorean theorem and the square root.')], 'auto')).toBe('triangle');
    expect(drawingKind([user('Explain the Pythagorean theorem and the square root.')])).toBeUndefined();
  });

  it('draws three true squares, each sharing its side with the triangle', () => {
    expect(parseDrawing(JSON.stringify(diagram))).toEqual(diagram);
    const html = render(diagram);
    expect(html).not.toContain('<pre>');
    expect(html).toContain('hypotenuse 5');
    const polygons = [...html.matchAll(/<polygon class="(pythagorean-square|triangle-outline)" points="([^"]+)"/g)]
      .map(match => ({ kind: match[1], vertices: match[2].split(' ').map(pair => pair.split(',').map(Number)) }));
    expect(polygons).toHaveLength(4);
    const triangle = polygons[3].vertices;
    const squareSides = [distance(triangle[0], triangle[1]), distance(triangle[1], triangle[2]), distance(triangle[2], triangle[0])];
    expect(squareSides[0] / squareSides[2]).toBeCloseTo(3 / 4, 10);
    expect(squareSides[1] / squareSides[0]).toBeCloseTo(5 / 3, 10);
    polygons.slice(0, 3).forEach(({ vertices }, index) => {
      expect(vertices[0]).toEqual(triangle[index]);
      expect(vertices[1]).toEqual(triangle[(index + 1) % 3]);
      for (let i = 0; i < 4; i++) expect(distance(vertices[i], vertices[(i + 1) % 4])).toBeCloseTo(squareSides[index], 10);
      const u = [vertices[1][0] - vertices[0][0], vertices[1][1] - vertices[0][1]];
      const v = [vertices[2][0] - vertices[1][0], vertices[2][1] - vertices[1][1]];
      expect(u[0] * v[0] + u[1] * v[1]).toBeCloseTo(0, 8);
      vertices.forEach(([x, y]) => { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(480); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(330); });
    });
    expect(html).toContain('a²');
    expect(html).toContain('b²');
    expect(html).toContain('c²');
    expect(html).toContain('triangle-angle');
  });

  it('keeps very small measurements finite', () => {
    expect(render({ type: 'right-triangle-squares', a: 1e-310, b: 1e-310 })).not.toMatch(/NaN|Infinity/);
  });

  it('does not reveal an omitted hypotenuse', () => {
    const html = render({ type: 'right-triangle-squares', a: 3, b: 4 });
    expect(html).toContain('hypotenuse unknown');
    expect(html).toContain('>?</text>');
    expect(html).not.toContain('>5</text>');
  });

  it.each([
    { type: 'right-triangle-squares', a: 3, b: 4, c: 9 },
    { type: 'right-triangle-squares', a: 0, b: 4 },
    { type: 'right-triangle-squares', a: '3', b: 4 },
    { type: 'right-triangle-squares', a: 3, b: 4, svg: '<svg>' },
  ])('rejects invalid or unsafe data %#', input => {
    expect(parseDrawing(JSON.stringify(input))).toBeUndefined();
    expect(render(input)).toContain('<pre>');
  });
});
