import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { drawingKind, withDiagramGuidance } from '../electron/diagram-guidance';
import { parseDrawing, type Drawing } from '../shared/drawing';
import { defaultPrompt } from '../shared/protocol';
import { Markdown } from '../src/Markdown';
import { plotRegions } from '../src/components/plot-regions';

const plot = {
  type: 'plot' as const, xRange: [-2, 6] as [number, number], yRange: [-8, 32] as [number, number],
  curves: [{ expression: 'x^2-4', label: 'f(x)' }, { expression: '2x-1', label: 'g(x)' }],
  showIntersections: true, shadeBetween: true,
};
const render = (diagram: unknown) => renderToStaticMarkup(<Markdown text={'```agila-diagram\n' + JSON.stringify(diagram) + '\n```'} />);

describe('plot intersections and bounded regions', () => {
  it('guides the reported question to the plot options', () => {
    const message = { role: 'user' as const, content: 'Graph f(x) = x^2 - 4 and g(x) = 2x - 1 on the same axes. Highlight their intersection points and shade the area bounded between the two curves.' };
    expect(drawingKind([message])).toBe('plot');
    const prompt = withDiagramGuidance(defaultPrompt, [message]);
    expect(prompt).toContain('"showIntersections":true');
    expect(prompt).toContain('"shadeBetween":true');
  });

  it('computes and draws both correct intersection points and a region only between them', () => {
    expect(parseDrawing(JSON.stringify(plot))).toEqual(plot);
    const result = plotRegions(plot, -2, 6, -8, 32);
    expect(result.warning).toBeUndefined();
    expect(result.points).toHaveLength(2);
    expect(result.points[0].x).toBeCloseTo(-1, 8);
    expect(result.points[0].y).toBeCloseTo(-3, 8);
    expect(result.points[1].x).toBeCloseTo(3, 8);
    expect(result.points[1].y).toBeCloseTo(5, 8);
    expect(result.regions).toHaveLength(1);
    for (const point of result.regions[0]) { expect(point.x).toBeGreaterThanOrEqual(-1 - 1e-8); expect(point.x).toBeLessThanOrEqual(3 + 1e-8); }
    const html = render(plot);
    expect(html).toContain('class="plot-region"');
    expect(html.match(/class="plot-intersection"/g)).toHaveLength(2);
    expect(html).toContain('(-1, -3)');
    expect(html).toContain('(3, 5)');
    expect(html).toContain('estimated numerically');
    expect(html).not.toContain('<pre>');
  });

  it('keeps a positive near-tangency separate from an actual intersection', () => {
    const input = { ...plot, curves: [{ expression: 'x^2+1e-9' }, { expression: '0' }] };
    expect(plotRegions(input, -1, 1, -1, 2).points).toEqual([]);
  });

  it('finds a tangential intersection without inventing a bounded region', () => {
    const tangent: Extract<Drawing, { type: 'plot' }> = { ...plot, curves: [{ expression: '(x-1.003)^2' }, { expression: '0' }] };
    const result = plotRegions(tangent, -2, 6, -8, 32);
    expect(result.points).toHaveLength(1);
    expect(result.points[0].x).toBeCloseTo(1.003, 5);
    expect(result.regions).toHaveLength(0);
    expect(result.warning).toContain('No bounded region');
  });

  it('does not mistake an asymptote for an intersection or shade across it', () => {
    const input: Extract<Drawing, { type: 'plot' }> = { ...plot, curves: [{ expression: '1/(x-0.1)' }, { expression: '0' }] };
    const result = plotRegions(input, -2, 6, -8, 32);
    expect(result.points).toHaveLength(0);
    expect(result.regions).toHaveLength(0);
    expect(render(input)).toContain('No bounded region found');
  });

  it('does not add markings unless requested and reports unsupported data', () => {
    const ordinary = render({ ...plot, showIntersections: false, shadeBetween: false });
    expect(ordinary).not.toContain('class="plot-intersection"');
    expect(ordinary).not.toContain('class="plot-region"');
    const unsupported = render({ type: 'plot', points: [[0, 0], [1, 1]], showIntersections: true });
    expect(unsupported).toContain('requires exactly two expression curves');
  });

  it('validates option types without changing the existing plot', () => {
    expect(parseDrawing(JSON.stringify({ ...plot, shadeBetween: 'yes' }))).toBeUndefined();
    expect(parseDrawing(JSON.stringify({ ...plot, showIntersections: 1 }))).toBeUndefined();
  });
});
