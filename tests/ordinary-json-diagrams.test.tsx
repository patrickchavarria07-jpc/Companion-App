// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown } from '../src/Markdown';
import { MessageList } from '../src/components/MessageList';

type Entry = { question: string; answer: string };
const entries = JSON.parse(readFileSync('tests/fixtures/ordinary-json-diagrams.json', 'utf8')) as Entry[];
const render = (source: string, request = '', streaming = false) => renderToStaticMarkup(<Markdown text={source} drawingRequest={request} streaming={streaming} />);
const block = (object: unknown, language = 'json') => `\`\`\`${language}\n${JSON.stringify(object)}\n\`\`\``;
const props = { busy:false, turnId:'', empty:null, onRetry:() => {}, onResend:() => {}, onRemove:() => {}, onCopyError:() => {} };

describe('ordinary JSON diagram recovery', () => {
  it('replays the exported parabola with a real curve, vertex and intercepts', () => {
    const entry = entries[0];
    const html = renderToStaticMarkup(<MessageList {...props} messages={[{id:'u',role:'user',content:entry.question}, {id:'a',role:'assistant',content:entry.answer}]} answer="" />);
    expect(html).toContain('class="app-diagram"');
    expect(html).toContain('class="plot-line plot-line-0"');
    expect(html).toContain('Curve reconstructed from your request');
    expect(html).toContain('Local minimum ≈ (2, -9)');
    expect(html).toContain('Intercept ≈ (-1, 0)');
    expect(html).toContain('Intercept ≈ (5, 0)');
    expect(html).not.toContain('language-json');
  });
  it('replays the exported triangle and calculates its requested hypotenuse', () => {
    const entry = entries[1];
    const html = render(entry.answer, entry.question);
    expect(html).toContain('class="triangle-outline"');
    expect(html).toContain('>13</text>');
    expect(html).toContain('class="triangle-angles"');
    expect(html).not.toContain('language-json');
  });
  it('preserves regular code, explicit JSON requests, text-only requests and unknown schemas', () => {
    const triangle = {type:'triangle',sides:{a:5,b:12,c:'?'},angles:{C:90}};
    for (const request of ['', 'Explain the JSON schema for a triangle.', 'Draw a triangle and give me its JSON code', 'Explain a triangle in text only, no diagram']) expect(render(block(triangle),request)).toContain('language-json');
    expect(render(block({type:'plot',url:'https://example.com'}),'Plot y = x')).toContain('language-json');
    expect(render(block({type:'unrelated',value:1}),'Plot y = x')).toContain('language-json');
  });
  it('does not treat an incomplete streamed recognized JSON diagram as ordinary code', () => {
    const html = render('```json\n{"type":"triangle","sides":', 'Draw a triangle', true);
    expect(html).toContain('Drawing diagram');
    expect(html).not.toContain('language-json');
  });
  it('does not invent a curve from ambiguous, invalid or unrelated expressions', () => {
    const points = {type:'geometry',points:[{x:0,y:0,label:'Vertex'}]};
    for (const request of ['Plot y = x and y = x^2', 'Plot y = window.alert(1)', 'Plot y = sin(', 'Plot these points']) {
      const html = render(block(points), request);
      expect(html).not.toContain('class="plot-line plot-line-0"');
      expect(html).not.toContain('Curve reconstructed');
    }
  });
  it('does not reveal the hypotenuse on a quiz', () => {
    const triangle = {type:'triangle',sides:{a:5,b:12,c:'?'},angles:{C:90}};
    const html = render(block(triangle), 'Draw a triangle for a quiz; calculate the hypotenuse without answers.');
    expect(html).toContain('>?</text>');
    expect(html).not.toContain('>13</text>');
  });
});

it('does not truncate decimals or invent a single curve for ambiguous multi-curve requests', () => {
  const points = {type:'geometry',points:[{x:0,y:0.5,label:'Vertex'}]};
  const html = render(block(points), 'Plot y = x^2 + 0.5 from x = -2 to x = 2 and mark the vertex.');
  expect(html).toContain('Curve reconstructed from your request');
  expect(html).toContain('y = x^2 + 0.5');
  expect(html).toContain('Local minimum ≈ (0, 0.5)');
  for (const request of ['Plot y = x^2 and x^3', 'Plot y = x^2 from x = -2 to x = foo']) {
    expect(render(block(points), request)).not.toContain('Curve reconstructed');
  }
});
