import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { drawingKind, withDiagramGuidance } from '../electron/diagram-guidance';
import { drawingInstructions, parseDrawing } from '../shared/drawing';
import { defaultPrompt } from '../shared/protocol';
import { Markdown } from '../src/Markdown';

const render = (diagram: unknown) => renderToStaticMarkup(
  <Markdown text={'```agila-diagram\n' + JSON.stringify(diagram) + '\n```'} />,
);
const user = (content: string) => ({ role: 'user' as const, content });

describe('inscribed square diagrams', () => {
  it('selects the correct format for the reported question', () => {
    const question = 'Visualize a square inscribed inside a circle of radius 5 centered at the origin. Shade the area outside the square but inside the circle.';
    expect(drawingKind([user(question)])).toBe('inscribed-square');
    expect(withDiagramGuidance(defaultPrompt, [user(question)])).toContain(drawingInstructions('inscribed-square'));
    expect(drawingInstructions('inscribed-square')).toContain('"shade":true');
    expect(drawingKind([user('Draw a circle with an inscribed square.')])).toBe('inscribed-square');
    expect(drawingKind([user('Draw a circle with a square inscribed in it.')])).toBe('inscribed-square');
    expect(drawingKind([user('Draw a circle inscribed in a square.')])).not.toBe('inscribed-square');
    expect(drawingKind([user(question + ' No diagrams.')])).toBeUndefined();
  });

  it('draws the circle, square, and only the region between them', () => {
    const diagram = { type: 'inscribed-square', radius: 5, center: [0, 0], shade: true };
    expect(parseDrawing(JSON.stringify(diagram))).toEqual(diagram);
    const html = render(diagram);
    expect(html).not.toContain('<pre>');
    expect(html).toContain('inside the circle and outside the square is shaded');
    expect(html).toContain('class="inscribed-shade"');
    expect(html).toContain('fill-rule="evenodd"');
    expect(html).toContain('r = 5');
    expect(html).toContain('Center (0, 0)');
    const circle = /<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/.exec(html)!;
    const square = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(html)!;
    const [, cx, cy, radius] = circle.map(Number);
    const [, left, top, width, height] = square.map(Number);
    expect(width).toBeCloseTo(height, 10);
    for (const x of [left, left + width]) for (const y of [top, top + height]) {
      expect(Math.hypot(x - cx, y - cy)).toBeCloseTo(radius, 10);
    }
  });

  it('does not shade an unshaded request and does not invent a radius or centre', () => {
    const html = render({ type: 'inscribed-square', shade: false });
    expect(html).not.toContain('inscribed-shade');
    expect(html).not.toContain('Center (');
    expect(html).toContain('r = ?');
    expect(html).toContain('proportions to scale');
  });

  it.each([
    { type: 'inscribed-square', radius: -5 },
    { type: 'inscribed-square', radius: 5, shade: 'yes' },
    { type: 'inscribed-square', radius: 5, center: [0, '0'] },
    { type: 'inscribed-square', radius: 5, svg: '<svg>' },
  ])('rejects invalid or unsafe input %#', diagram => {
    expect(parseDrawing(JSON.stringify(diagram))).toBeUndefined();
    expect(render(diagram)).toContain('<pre>');
  });
});
