// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { drawingKind, withDiagramGuidance } from '../electron/diagram-guidance';
import { parseDrawing } from '../shared/drawing';
import { defaultPrompt } from '../shared/protocol';
import { Markdown } from '../src/Markdown';
import { MessageList } from '../src/components/MessageList';
import { flowchartConsistency } from '../src/components/flowchart-consistency';

type Entry = { question: string; answer: string; diagram: Record<string, unknown> };
const entries = JSON.parse(readFileSync('tests/fixtures/diagram-export.json', 'utf8')) as Entry[];
const render = (entry: Entry) => renderToStaticMarkup(<Markdown text={entry.answer} drawingRequest={entry.question} />);
const props = { busy: false, turnId: '', empty: null, onRetry: () => {}, onResend: () => {}, onRemove: () => {}, onCopyError: () => {} };

describe('replay the exported Agila conversation', () => {
  it('accepts and draws all ten actual exported diagram blocks', () => {
    expect(entries).toHaveLength(10);
    for (const entry of entries) {
      expect(parseDrawing(JSON.stringify(entry.diagram)), entry.question).toBeDefined();
      const html = render(entry);
      expect(html, entry.question).toContain('class="app-diagram"');
      expect(html, entry.question).not.toContain('language-agila-diagram');
    }
  });

  it('shows the four actual cardinal points, not unrelated y-axis intercepts', () => {
    const html = render(entries[0]);
    expect(html.match(/class="cardinal-point"/g)).toHaveLength(4);
    for (const point of ['(-6, 3)', '(2, 3)', '(-2, 7)', '(-2, -1)']) expect(html).toContain(point);
    expect(html).not.toContain('Axis intersection approximately');
  });

  it('respects explicitly disabled cardinal points and shading', () => {
    const circle = { type: 'coordinate-circle', center: [-2, 3], radius: 4, showCardinalPoints: true };
    const circleText = '```agila-diagram\n' + JSON.stringify(circle) + '\n```';
    const circleHtml = renderToStaticMarkup(<Markdown text={circleText} drawingRequest="Draw a circle without cardinal points." />);
    expect(circleHtml).not.toContain('class="cardinal-point"');
    const triangleHtml = renderToStaticMarkup(<Markdown text={entries[1].answer} drawingRequest="Draw the triangle and its inscribed circle without shading." />);
    expect(triangleHtml).not.toContain('class="inscribed-shade"');
  });

  it('shows the incircle without shading when that was not requested', () => {
    const html = render(entries[1]);
    expect(html).toContain('class="triangle-incircle"');
    expect(html).not.toContain('class="inscribed-shade"');
    expect(html).toContain('The area of the triangle is');
    expect(html).toContain('15');
  });

  it('computes the reflected polygon from original vertices and draws the reflection line', () => {
    const html = render(entries[2]);
    expect(html).toContain('class="reflection-original"');
    expect(html).toContain('class="reflection-copy"');
    expect(html).toContain('Dashed line: y=-x');
    for (const point of ['(-1, -1)', '(-1, -4)', '(-4, -3)', '(-3, -1)']) expect(html).toContain(point);
  });

  it.each([
    ['x-axis', ['(1, -2)', '(3, -4)', '(-1, -2)']],
    ['y-axis', ['(-1, 2)', '(-3, 4)', '(1, 2)']],
    ['y=x', ['(2, 1)', '(4, 3)', '(2, -1)']],
    ['y=-x', ['(-2, -1)', '(-4, -3)', '(-2, 1)']],
  ])('computes reflection across %s', (line, expected) => {
    const diagram = { type: 'polygon-reflection', polygon: [[1, 2], [3, 4], [-1, 2]], reflectionLine: line };
    const html = renderToStaticMarkup(<Markdown text={'```agila-diagram\n' + JSON.stringify(diagram) + '\n```'} />);
    for (const point of expected) expect(html).toContain(point);
  });

  it('keeps both curve intersections and all rational-function asymptotes', () => {
    const curves = render(entries[3]);
    expect(curves).toContain('class="plot-region"');
    expect(curves.match(/class="plot-intersection"/g)).toHaveLength(2);
    const rational = render(entries[4]);
    expect(rational).toContain('Vertical asymptote x = 1');
    expect(rational).toContain('Vertical asymptote x = -1');
    expect(rational).toContain('Linear asymptote y = 0x + 2');
    expect(rational.match(/class="plot-intercept"/g)).toHaveLength(3);
  });

  it('renders the isolated point and only true open endpoints in the piecewise question', () => {
    const html = render(entries[5]);
    expect(html).toContain('Point (0, 1)');
    expect(html).toContain('Open endpoint (0, 2)');
    expect(html).toContain('Open endpoint (0, 0)');
    expect(html).not.toContain('Open endpoint (-4, -2)');
    expect(html).not.toContain('Closed endpoint (4, 16)');
  });

  it('shows both correct revenue series and highlights March', () => {
    const html = render(entries[6]);
    expect(html).toContain('class="chart-highlight"');
    expect(html).toContain('Revenue, Mar 2026: 14');
    expect(html).toContain('Expenses, Mar 2026: 16');
    expect(html).toContain('$K');
    expect(html.match(/class="line-chart-dot line-chart-dot-[01]"/g)).toHaveLength(8);
    expect(drawingKind([{ role: 'user', content: entries[6].question }])).toBe('line-chart');
  });

  it('renders every flowchart and warns rather than silently correcting the faulty login logic', () => {
    for (const entry of entries.slice(7)) {
      const html = render(entry);
      const edges = entry.diagram.edges as unknown[];
      expect(html.match(/class="diagram-arrow"/g)).toHaveLength(edges.length);
    }
    const html = render(entries[7]);
    expect(html).toContain('Check the login logic');
    expect(html).toContain('only after more than three');
    expect(render(entries[8])).not.toContain('Check the login logic');
    expect(render(entries[9])).not.toContain('Check the login logic');
    expect(withDiagramGuidance(defaultPrompt, [{ role: 'user', content: entries[7].question }])).toContain('retry below it, lock at or above it');
  });

  it('does not flag a correct threshold-and-retry flow', () => {
    const diagram = parseDrawing(JSON.stringify({ type: 'flowchart', direction: 'down', nodes: [
      { id: 'bad', label: 'Increment failed attempt counter' },
      { id: 'count', label: 'Failures >= 3?', shape: 'decision' },
      { id: 'retry', label: 'Retry login' }, { id: 'lock', label: 'Account locked' },
    ], edges: [{ from: 'bad', to: 'count' }, { from: 'count', to: 'retry', label: 'no' }, { from: 'count', to: 'lock', label: 'yes' }] }));
    expect(diagram?.type).toBe('flowchart');
    if (diagram?.type === 'flowchart') expect(flowchartConsistency(diagram, entries[7].question)).toBeUndefined();
  });

  it('preserves request context when rendering the saved conversation', () => {
    const entry = entries[0];
    const html = renderToStaticMarkup(<MessageList {...props} messages={[{ id: 'u', role: 'user', content: entry.question }, { id: 'a', role: 'assistant', content: entry.answer }]} answer="" />);
    expect(html.match(/class="cardinal-point"/g)).toHaveLength(4);
  });

  it.each([
    { type: 'polygon-reflection', polygon: [[0, 0], [1, 0], [0, 1]], reflectionLine: 'y=2x' },
    { type: 'polygon-reflection', polygon: [[0, 0], [1, 0], [0, 1]], reflectionLine: '__proto__' },
    { type: 'polygon-reflection', polygon: [[0, 0], [1, 1], [2, 2]], reflectionLine: 'y=x' },
    { type: 'line-chart', categories: ['Jan'], series: [{ label: 'A', values: [1, 2] }] },
    { type: 'line-chart', categories: ['Jan'], series: [{ label: 'A', values: ['-1'] }] },
    { type: 'line-chart', categories: ['Jan'], series: [{ label: 'A', values: [1], svg: '<svg>' }] },
    { type: 'coordinate-circle', center: [0, 0], radius: 2, showCardinalPoints: 'yes' },
  ])('rejects unsafe or invalid new input %#', diagram => {
    expect(parseDrawing(JSON.stringify(diagram))).toBeUndefined();
  });
});
