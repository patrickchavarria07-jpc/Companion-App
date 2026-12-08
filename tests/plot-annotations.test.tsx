import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { drawingKind, withDiagramGuidance } from '../electron/diagram-guidance';
import { parseDrawing, type Drawing } from '../shared/drawing';
import { defaultPrompt } from '../shared/protocol';
import { Markdown } from '../src/Markdown';
import { plotAnnotations } from '../src/components/plot-annotations';

const plot: Extract<Drawing, { type: 'plot' }> = {
  type: 'plot', xRange: [-5, 8], yRange: [-10, 15],
  curves: [{ expression: '(x^2-1)/(x-2)' }],
  showIntercepts: true,
  asymptotes: [{ type: 'vertical', x: 2 }, { type: 'linear', slope: 1, intercept: 2 }],
  holes: [],
};
const render = (diagram: unknown) => renderToStaticMarkup(<Markdown text={'```agila-diagram\n' + JSON.stringify(diagram) + '\n```'} />);

describe('rational plot annotations', () => {
  it('provides the model with the required annotation format for the reported question', () => {
    const message = { role: 'user' as const, content: 'Plot the rational function y = (x^2 - 1)/(x - 2) from x = -5 to x = 8. Include dashed lines for any vertical or slant asymptotes, and mark any holes or intercepts.' };
    expect(drawingKind([message])).toBe('plot');
    const prompt = withDiagramGuidance(defaultPrompt, [message]);
    expect(prompt).toContain('"showIntercepts":true');
    expect(prompt).toContain('"asymptotes"');
    expect(prompt).toContain('"holes"');
  });

  it('marks the correct intercepts and draws both asymptotes as dashed lines', () => {
    expect(parseDrawing(JSON.stringify(plot))).toEqual(plot);
    const result = plotAnnotations(plot, -5, 8, -10, 15);
    expect(result.warning).toBeUndefined();
    expect(result.asymptotes).toHaveLength(2);
    expect(result.holes).toHaveLength(0);
    expect(result.intercepts).toHaveLength(3);
    expect(result.intercepts[0].x).toBeCloseTo(-1, 6);
    expect(result.intercepts[1].x).toBeCloseTo(1, 6);
    expect(result.intercepts[2]).toEqual({ x: 0, y: 0.5 });
    const html = render(plot);
    expect(html.match(/class="plot-asymptote"/g)).toHaveLength(4); // two lines and two legend swatches
    expect(html).toContain('Vertical asymptote x = 2');
    expect(html).toContain('Asymptote: y = 1x + 2');
    expect(html.match(/class="plot-intercept"/g)).toHaveLength(3);
    expect(html).toContain('(-1, 0)');
    expect(html).toContain('(1, 0)');
    expect(html).toContain('(0, 0.5)');
    expect(html).not.toContain('class="plot-hole"');
    expect(html).not.toContain('<pre>');
  });

  it('shows a removable hole as an open marker rather than a vertical asymptote', () => {
    const input: Extract<Drawing, { type: 'plot' }> = {
      type: 'plot', xRange: [-2, 4], yRange: [-2, 6],
      curves: [{ expression: '(x^2-1)/(x-1)' }], holes: [{ x: 1, y: 2 }], asymptotes: [{ type: 'vertical', x: 1 }],
    };
    const result = plotAnnotations(input, -2, 4, -2, 6);
    expect(result.holes).toEqual([{ x: 1, y: 2 }]);
    expect(result.asymptotes).toHaveLength(0);
    expect(result.warning).toContain('could not be verified');
    const html = render(input);
    expect(html).toContain('class="plot-hole"');
    expect(html).not.toContain('class="plot-asymptote"');
  });

  it('rejects inconsistent candidates and warns rather than drawing them', () => {
    const input: Extract<Drawing, { type: 'plot' }> = { ...plot, holes: [{ x: 0, y: 0 }], asymptotes: [{ type: 'vertical', x: 1 }, { type: 'linear', slope: 2, intercept: 1 }] };
    const result = plotAnnotations(input, -5, 8, -10, 15);
    expect(result.asymptotes).toEqual([]);
    expect(result.holes).toEqual([]);
    expect(result.warning).toContain('could not be verified');
  });

  it('does not extend markers outside a curve domain or confuse poles with intercepts', () => {
    const input: Extract<Drawing, { type: 'plot' }> = { ...plot, curves: [{ expression: '1/x', from: 1, to: 8 }], asymptotes: [], holes: [] };
    const result = plotAnnotations(input, -5, 8, -10, 15);
    expect(result.intercepts).toEqual([]);
    const unbounded: Extract<Drawing, { type: 'plot' }> = { ...input, curves: [{ expression: '1/x' }] };
    expect(plotAnnotations(unbounded, -5, 8, -10, 15).intercepts).toEqual([]);
  });

  it.each([
    { ...plot, showIntercepts: 'yes' },
    { ...plot, holes: [{ x: 1, y: '<svg>' }] },
    { ...plot, asymptotes: [{ type: 'vertical', x: 2, svg: '<svg>' }] },
    { ...plot, asymptotes: Array(9).fill({ type: 'vertical', x: 2 }) },
  ])('rejects malformed annotation input %#', value => {
    expect(parseDrawing(JSON.stringify(value))).toBeUndefined();
  });
});
