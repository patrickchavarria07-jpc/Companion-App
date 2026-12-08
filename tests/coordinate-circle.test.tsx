// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { drawingKind, withDiagramGuidance } from '../electron/diagram-guidance';
import { drawingInstructions, parseDrawing, type Drawing } from '../shared/drawing';
import { defaultPrompt } from '../shared/protocol';
import { Markdown } from '../src/Markdown';
import { MessageList } from '../src/components/MessageList';
import { circleAxisPoints } from '../src/components/coordinate-circle-geometry';

const diagram: Extract<Drawing, { type: 'coordinate-circle' }> = { type: 'coordinate-circle', center: [2, -3], radius: 5, showYAxisIntersections: true };
const render = (value: unknown) => renderToStaticMarkup(<Markdown text={'```agila-diagram\n' + JSON.stringify(value) + '\n```'} />);
const question = 'Draw a circle centered at (2, -3) with a radius of 5. Label the center and the points where it intersects the y-axis.';
const user = (content: string) => ({ role: 'user' as const, content });

describe('coordinate circle diagrams', () => {
  it('selects coordinate-circle guidance only for the relevant request', () => {
    expect(drawingKind([user(question)])).toBe('coordinate-circle');
    expect(withDiagramGuidance(defaultPrompt, [user(question)])).toContain(drawingInstructions('coordinate-circle'));
    expect(drawingInstructions('coordinate-circle')).toContain('showYAxisIntersections');
    expect(drawingKind([user('Draw a circle of radius 5.')])).toBe('circle');
    expect(drawingKind([user('Draw a circle centered at (2, -3). No diagrams.')])).toBeUndefined();
    expect(drawingKind([user('Visualize a square inscribed inside a circle centered at the origin.')])).toBe('inscribed-square');
  });

  it('computes and renders the center and correct y-axis intersections at equal scale', () => {
    expect(parseDrawing(JSON.stringify(diagram))).toEqual(diagram);
    const points = circleAxisPoints(diagram);
    expect(points).toHaveLength(2);
    expect(points[0].x).toBe(0);
    expect(points[0].y).toBeCloseTo(-3 + Math.sqrt(21), 12);
    expect(points[1].y).toBeCloseTo(-3 - Math.sqrt(21), 12);
    const html = render(diagram);
    expect(html).not.toContain('<pre>');
    expect(html).toContain('Circle centered at (2, -3) with radius 5 on coordinate axes.');
    expect(html).toContain('C (2, -3)');
    expect(html).toContain('(0, 1.583)');
    expect(html).toContain('(0, -7.583)');
    expect(html.match(/class="plot-intersection"/g)).toHaveLength(2);
    expect(html.match(/class="plot-axis"/g)).toHaveLength(2);
    expect(html).toContain('Equal axis scale');
    expect(html).toContain('Radius = 5');
    const shape = /class="coordinate-circle" cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/.exec(html)!;
    const mark = /class="plot-intersection" cx="([\d.]+)" cy="([\d.]+)"/.exec(html)!;
    const [, cx, cy, radius] = shape.map(Number);
    const [, ix, iy] = mark.map(Number);
    expect(Math.hypot(ix - cx, iy - cy)).toBeCloseTo(radius, 8);
    expect((ix - cx) / (0 - 2)).toBeCloseTo((cy - iy) / (points[0].y + 3), 8);
  });

  it('handles tangency, no intersections, both axes and origin deduplication', () => {
    const tangent = { ...diagram, center: [5, 1] as [number, number] };
    expect(circleAxisPoints(tangent)).toEqual([{ x: 0, y: 1, axis: 'y' }]);
    expect(render(tangent).match(/class="plot-intersection"/g)).toHaveLength(1);
    const missing = { ...diagram, center: [6, 8] as [number, number], showXAxisIntersections: true };
    expect(circleAxisPoints(missing)).toHaveLength(0);
    expect(render(missing)).toContain('No intersection with the x- or y-axis.');
    const both = { ...diagram, center: [3, 4] as [number, number], showXAxisIntersections: true };
    expect(circleAxisPoints(both)).toHaveLength(3);
    expect(circleAxisPoints(both).filter(point => point.x === 0 && point.y === 0)).toHaveLength(1);
    expect(render({ ...diagram, showYAxisIntersections: false })).not.toContain('class="plot-intersection"');
  });

  it('uses the request if a model omits flags or returns a generic circle', () => {
    const props = { busy: false, turnId: '', empty: null, onRetry: () => {}, onResend: () => {}, onRemove: () => {}, onCopyError: () => {} };
    const userMessage = { ...user(question), id: 'u' };
    for (const response of [{ type: 'coordinate-circle', center: [2, -3], radius: 5 }, { type: 'circle', radius: 5 }, { type: 'circle', center: [2, -3], radius: 5 }]) {
      const answer = '```agila-diagram\n' + JSON.stringify(response) + '\n```';
      const messages = [userMessage, { role: 'assistant' as const, id: 'a', content: answer }];
      const html = renderToStaticMarkup(<MessageList {...props} messages={messages} answer="" />);
      expect(html.match(/class="plot-intersection"/g)).toHaveLength(2);
      expect(html).toContain('C (2, -3)');
      const node = document.createElement('div');
      const root = createRoot(node);
      (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
      act(() => root.render(<MessageList {...props} busy motion="off" messages={[userMessage]} answer={answer} />));
      expect(node.querySelectorAll('.plot-intersection')).toHaveLength(2);
      act(() => root.unmount());
    }
  });

  it('does not invent a center if the request is ambiguous or its radius disagrees', () => {
    const props = { busy: false, turnId: '', empty: null, onRetry: () => {}, onResend: () => {}, onRemove: () => {}, onCopyError: () => {} };
    const answer = '```agila-diagram\n' + JSON.stringify({ type: 'circle', radius: 5 }) + '\n```';
    for (const content of ['Draw a circle centered at (2, -3) with a radius of 4. Mark the y-axis intersections.', 'Draw a circle centered at (2, -3) or (4, 1) with a radius of 5. Mark y-axis intersections.']) {
      const html = renderToStaticMarkup(<MessageList {...props} messages={[{ ...user(content), id: 'u' }, { role: 'assistant', id: 'a', content: answer }]} answer="" />);
      expect(html).not.toContain('class="coordinate-circle"');
    }
    expect(render({ type: 'circle', radius: 5 })).not.toContain('class="coordinate-circle"');
  });

  it.each([
    { type: 'coordinate-circle', center: [2, -3], radius: 0 },
    { type: 'coordinate-circle', center: [2, -3], radius: -5 },
    { type: 'coordinate-circle', center: [2, '3'], radius: 5 },
    { type: 'coordinate-circle', center: [2, -3], radius: 5, showYAxisIntersections: 'true' },
    { type: 'coordinate-circle', center: [2, -3], radius: 5, svg: '<svg>' },
    { type: 'coordinate-circle', center: [20000, 0], radius: 5 },
  ])('rejects malformed diagram %#', value => {
    expect(parseDrawing(JSON.stringify(value))).toBeUndefined();
  });
});
