// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { drawingKind, withDiagramGuidance } from '../electron/diagram-guidance';
import { parseDrawing, type Drawing } from '../shared/drawing';
import { defaultPrompt } from '../shared/protocol';
import { Markdown } from '../src/Markdown';
import { MessageList } from '../src/components/MessageList';
import { plotWindow } from '../src/components/plot-layout';
import { prepareAsymptotePlot } from '../src/components/plot-compatibility';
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

  it('uses the actual request to recover omitted intercepts in saved and streaming replies', () => {
    const response = { ...plot, showIntercepts: undefined, yRange: undefined };
    const answer = '```agila-diagram\n' + JSON.stringify(response) + '\n```';
    const question = 'Plot the rational function y = (x^2 - 1)/(x - 2) from x = -5 to x = 8. Include dashed lines for any vertical or slant asymptotes, and mark any holes or intercepts.';
    const user = { id: 'u', role: 'user' as const, content: question };
    const props = { busy: false, turnId: '', empty: null, onRetry: () => {}, onResend: () => {}, onRemove: () => {}, onCopyError: () => {} };
    const saved = renderToStaticMarkup(<MessageList {...props} messages={[user, { id: 'a', role: 'assistant', content: answer }]} answer="" />);
    expect(saved.match(/class="plot-intercept"/g)).toHaveLength(3);
    expect(saved).toContain('(0, 0.5)');
    const container = document.createElement('div');
    const root = createRoot(container);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    act(() => root.render(<MessageList {...props} busy motion="off" messages={[user]} answer={answer} />));
    expect(container.querySelectorAll('.plot-intercept')).toHaveLength(3);
    act(() => root.unmount());
    const unrequested = renderToStaticMarkup(<MessageList {...props} messages={[{ ...user, content: 'Plot the function with asymptotes, without intercepts.' }, { id: 'a', role: 'assistant', content: answer }]} answer="" />);
    expect(unrequested).not.toContain('class="plot-intercept"');
    const nextTurn = renderToStaticMarkup(<MessageList {...props} messages={[user, { id: 'a', role: 'assistant', content: answer }, { id: 'u2', role: 'user', content: 'Plot another curve.' }, { id: 'a2', role: 'assistant', content: answer }]} answer="" />);
    expect(nextTurn.match(/class="plot-intercept"/g)).toHaveLength(3);
  });

  it('fits a readable automatic window around verified poles, without changing explicit or ordinary windows', () => {
    const automatic = { ...plot, yRange: undefined };
    const window = plotWindow(automatic);
    expect(window.yMin).toBeGreaterThan(-25);
    expect(window.yMax).toBeLessThan(25);
    expect(window.yMin).toBeLessThan(0);
    expect(window.yMax).toBeGreaterThan(0.5);
    expect(plotWindow(plot)).toMatchObject({ yMin: -10, yMax: 15 });
    const ordinary: Extract<Drawing, { type: 'plot' }> = { type: 'plot', xRange: [-5, 8], curves: [{ expression: 'x^2' }] };
    expect(plotWindow({ ...ordinary, asymptotes: [{ type: 'vertical', x: 2 }] })).toEqual(plotWindow(ordinary));
  });

  it('repairs the screenshot-shaped response throughout the message rendering flow', () => {
    const response: Extract<Drawing, { type: 'plot' }> = {
      type: 'plot', xRange: [-5, 8], curves: [
        { expression: '(x^2-1)/(x-2)', label: 'y = (x^2-1)/(x-2)' },
        { expression: 'x+2', label: 'Slant Asymptote' },
      ],
    };
    const question = 'Plot the rational function y = (x^2 - 1)/(x - 2) from x = -5 to x = 8. Include dashed lines for any vertical or slant asymptotes, and mark any holes or intercepts.';
    const answer = '```agila-diagram\n' + JSON.stringify(response) + '\n```';
    const props = { busy: false, turnId: '', empty: null, onRetry: () => {}, onResend: () => {}, onRemove: () => {}, onCopyError: () => {} };
    const user = { id: 'u', role: 'user' as const, content: question };
    const html = renderToStaticMarkup(<MessageList {...props} messages={[user, { id: 'a', role: 'assistant', content: answer }]} answer="" />);
    expect(html.match(/class="plot-intercept"/g)).toHaveLength(3);
    expect(html).toContain('Vertical asymptote x = 2');
    expect(html).toContain('Asymptote: y = 1x + 2');
    expect(html.match(/class="plot-asymptote"/g)).toHaveLength(4);
    expect(html).not.toContain('Annotations require one expression curve');
    expect(html).toContain('detected asymptotes may be incomplete');
    const repaired = prepareAsymptotePlot(response);
    expect(repaired.curves).toHaveLength(1);
    expect(plotWindow(repaired).yMin).toBeGreaterThan(-25);
    const node = document.createElement('div');
    const root = createRoot(node);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    act(() => root.render(<MessageList {...props} busy motion="off" messages={[user]} answer={answer} />));
    expect(node.querySelectorAll('.plot-intercept')).toHaveLength(3);
    expect(node.querySelectorAll('.plot-asymptote')).toHaveLength(4);
    act(() => root.unmount());
  });

  it('does not reclassify ordinary or incorrect curves and avoids false poles', () => {
    const original: Extract<Drawing, { type: 'plot' }> = { type: 'plot', xRange: [-5, 8], curves: [{ expression: 'x^2-4' }, { expression: '2*x-1' }] };
    expect(prepareAsymptotePlot(original)).toEqual(original);
    const wrong = { ...original, curves: [{ expression: 'x^2-4' }, { expression: '2*x-1', label: 'asymptote' }] };
    expect(prepareAsymptotePlot(wrong)).toEqual(wrong);
    const hole: Extract<Drawing, { type: 'plot' }> = { type: 'plot', xRange: [-5, 8], curves: [{ expression: '(x^2-1)/(x-1)' }] };
    expect(prepareAsymptotePlot(hole).asymptotes).toEqual([]);
    const zero = { ...hole, curves: [{ expression: 'x-1' }] };
    expect(prepareAsymptotePlot(zero).asymptotes).toEqual([]);
    const twoSided = { ...hole, curves: [{ expression: '1/x' }], xRange: [-5, 5] as [number, number] };
    const poles = prepareAsymptotePlot(twoSided).asymptotes;
    expect(poles).toHaveLength(1);
    expect(poles?.[0].type).toBe('vertical');
    if (poles?.[0].type === 'vertical') expect(poles[0].x).toBeCloseTo(0, 10);
  });

  it('does not repair an unsolicited asymptote or change comparisons and explicit y windows', () => {
    const response: Extract<Drawing, { type: 'plot' }> = { type: 'plot', xRange: [-5, 8], yRange: [-90, 15], curves: [{ expression: '(x^2-1)/(x-2)' }, { expression: 'x+2', label: 'Slant asymptote' }] };
    const answer = '```agila-diagram\n' + JSON.stringify(response) + '\n```';
    const props = { busy: false, turnId: '', empty: null, onRetry: () => {}, onResend: () => {}, onRemove: () => {}, onCopyError: () => {} };
    const html = renderToStaticMarkup(<MessageList {...props} messages={[{ id: 'u', role: 'user', content: 'Plot these curves without asymptotes.' }, { id: 'a', role: 'assistant', content: answer }]} answer="" />);
    expect(html).not.toContain('class="plot-asymptote"');
    const fitted = prepareAsymptotePlot(response);
    expect(plotWindow(fitted)).toMatchObject({ yMin: -90, yMax: 15 });
    expect(prepareAsymptotePlot({ ...response, showIntersections: true }).curves).toHaveLength(2);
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

describe('split expression branches', () => {
  const split: Extract<Drawing, { type: 'plot' }> = {
    type:'plot', xRange:[-4, 8], yRange:[-10, 10], curves:[
      { expression:'1/(x-2)', label:'y = 1/(x-2)', to:2, toClosed:false },
      { expression:'1/(x-2)', label:'y = 1/(x-2)', from:2, fromClosed:false },
    ],
  };
  it('detects and draws verified asymptotes, a single legend entry and a consistent branch color', () => {
    const prepared = prepareAsymptotePlot(split, true);
    expect(prepared.curves).toEqual(split.curves);
    const annotations = plotAnnotations(prepared, -4, 8, -10, 10);
    expect(annotations.warning).toBeUndefined();
    expect(annotations.asymptotes.some(a => a.type === 'vertical' && Math.abs(a.x - 2) < 1e-6)).toBe(true);
    expect(annotations.asymptotes).toContainEqual({type:'linear',slope:0,intercept:0});
    const answer = '```agila-diagram\n' + JSON.stringify(split) + '\n```';
    const html = renderToStaticMarkup(<Markdown text={answer} asymptotesRequested drawingRequest="Graph y=1/(x-2). Show vertical and horizontal asymptotes." />);
    expect(html).toContain('Vertical asymptote x = 2');
    expect(html).toContain('Asymptote: y = 0');
    expect(html).not.toContain('Annotations require one expression curve');
    expect(html.match(/class="plot-legend"[^>]*>y = 1\/\(x-2\)/g)).toHaveLength(1);
    expect(html.match(/class="plot-line plot-line-0"/g)!.length).toBeGreaterThanOrEqual(2);
    expect(html).not.toContain('class="plot-line plot-line-1"');
  });
  it('does not infer asymptotes across restricted gaps or finite domains', () => {
    const clipped = { ...split, curves:[{expression:'1/(x-2)',from:-4,to:1}, {expression:'1/(x-2)',from:3,to:8}] };
    expect(prepareAsymptotePlot(clipped, true).asymptotes).toEqual([]);
    const claimed = {...clipped, asymptotes:[{type:'vertical' as const,x:2},{type:'linear' as const,slope:0,intercept:0}]};
    expect(plotAnnotations(claimed, -4, 8, -10, 10).asymptotes).toEqual([]);
  });
  it('never groups different expressions or creates unrequested horizontal asymptotes', () => {
    const distinct = {...split, curves:[{expression:'1/(x-2)',to:2},{expression:'2/(x-2)',from:2}]};
    expect(prepareAsymptotePlot(distinct, true)).toEqual(distinct);
    expect(plotAnnotations(distinct, -4, 8, -10, 10).warning).toContain('one expression');
    expect(prepareAsymptotePlot(split).asymptotes?.some(a => a.type === 'linear')).toBe(false);
  });
  it('retains separate domains when marking intercepts and excludes open endpoints', () => {
    const input: Extract<Drawing, { type:'plot' }> = { type:'plot', curves:[{expression:'x',to:0,toClosed:false},{expression:'x',from:1}], showIntercepts:true };
    expect(plotAnnotations(input, -2, 3, -2, 3).intercepts).toEqual([]);
    expect(plotAnnotations({...input,curves:[{expression:'x',to:0,toClosed:true},{expression:'x',from:0,fromClosed:true}]}, -2, 3, -2, 3).intercepts).toHaveLength(1);
  });
});

it('keeps intentionally distinct branch labels and does not invent an asymptote for a coincident line', () => {
  const response: Extract<Drawing, { type:'plot' }> = {type:'plot', xRange:[-2,2], curves:[{expression:'x',label:'first',to:0},{expression:'x',label:'second',from:0}]};
  const html = render(response);
  expect(html).toContain('>first</text>');
  expect(html).toContain('>second</text>');
  const zero: Extract<Drawing, { type:'plot' }> = {type:'plot',curves:[{expression:'0'}]};
  expect(prepareAsymptotePlot(zero, true).asymptotes).toEqual([]);
});
