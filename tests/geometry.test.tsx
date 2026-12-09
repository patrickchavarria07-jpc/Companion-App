import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseDrawing } from '../shared/drawing';
import { drawingKind } from '../electron/diagram-guidance';
import { Markdown } from '../src/Markdown';
import type { Message } from '../shared/protocol';

const render = (text: string, streaming = false) => renderToStaticMarkup(<Markdown text={text} streaming={streaming} />);
const block = (value: unknown) => '```agila-diagram\n' + JSON.stringify(value) + '\n```';
const triangle = { type: 'geometry', polygons: [{ vertices: [['0','0'], {x:'4',y:0}, [0,3]], fill: '#abcdef' }], segments: [{ from: [0,0], to: [4,0], rightAngle: true }, { from: [0,0], to: [0,3] }], points: [{ x: '4', y: '0', label: 'B' }] };

describe('Cartesian geometry', () => {
  it('normalizes coordinates and renders a right triangle at equal scale', () => {
    const diagram = parseDrawing(JSON.stringify(triangle));
    expect(diagram?.type).toBe('geometry');
    if (diagram?.type !== 'geometry') throw new Error('missing geometry');
    expect(diagram.polygons?.[0].vertices).toEqual([[0,0],[4,0],[0,3]]);
    const html = render(block(triangle));
    expect(html).toContain('geometry-right-angle');
    expect(html).toContain('>B</text>');
    const coords = html.match(/<polygon[^>]*points="([^"]+)"/)?.[1].split(' ').map(p => p.split(',').map(Number));
    expect(coords).toBeDefined();
    expect(Math.abs((coords![1][0] - coords![0][0]) / (coords![2][1] - coords![0][1]))).toBeCloseTo(4 / 3);
    expect(coords![2][1]).toBeLessThan(coords![0][1]);
  });
  it('supports larger polygons and mixed primitives, but rejects unsafe data', () => {
    const polygon = Array.from({length: 16}, (_, i) => [Math.cos(i * Math.PI / 8), Math.sin(i * Math.PI / 8)]);
    expect(parseDrawing(JSON.stringify({type:'geometry', polygons:[{vertices:polygon}], circles:[{center:[0,0],radius:'1'}]}))).toBeDefined();
    expect(parseDrawing(JSON.stringify({type:'polygon', vertices:polygon}))).toBeDefined();
    expect(parseDrawing(JSON.stringify({type:'geometry', polygons:[{vertices:polygon, fill:'url(https://example.com)'}]}))).toBeUndefined();
    expect(parseDrawing(JSON.stringify({type:'geometry', points:[{x:0,y:0,label:'<script>'}]}))).toBeUndefined();
  });
  it('shows a placeholder for incomplete streams and a notice for malformed finished data', () => {
    expect(render('```agila-diagram\n{"type":', true)).toContain('Drawing diagram');
    expect(render('1. Example\n\n   ```agila-diagram\n   {"type":', true)).toContain('Drawing diagram');
    expect(render('```agila-diagram\n{"type":\n```')).toContain('Could not draw this diagram');
    expect(render(block(triangle), true)).toContain('<polygon');
  });
  it('routes coordinate shapes while preserving explicit text-only and function plots', () => {
    const turn = (content: string) => [{role:'user', content}] as Message[];
    expect(drawingKind(turn('Draw a right triangle with vertices (0,0), (4,0), (0,3)'))).toBe('geometry');
    expect(drawingKind(turn('Graph y = x^2'))).toBe('plot');
    expect(drawingKind(turn('Explain vertices in text only, no diagram'))).toBeUndefined();
  });
});
