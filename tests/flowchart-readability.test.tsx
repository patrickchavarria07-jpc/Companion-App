import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Drawing } from '../shared/drawing';
import { Markdown } from '../src/Markdown';
import { flowchartHeight, flowLabelLines, flowNodeHeight, horizontalFlowchart } from '../src/components/drawing-layout';

type Flow = Extract<Drawing, { type: 'flowchart' }>;
const render = (diagram: Flow) => renderToStaticMarkup(<Markdown text={'```agila-diagram\n' + JSON.stringify(diagram) + '\n```'} />);

describe('readable flowchart layout', () => {
  it('keeps a compact requested horizontal chart horizontal', () => {
    const diagram: Flow = { type: 'flowchart', direction: 'right', nodes: [{ id: 'a', label: 'Start' }, { id: 'b', label: 'Finish' }], edges: [{ from: 'a', to: 'b' }] };
    expect(horizontalFlowchart(diagram)).toBe(true);
    expect(flowchartHeight(diagram)).toBe(320);
    const html = render(diagram);
    expect(html).toContain('viewBox="0 0 480 320"');
    expect(html).not.toContain('Vertical layout for readability');
    const boxes = [...html.matchAll(/<rect class="flow-node" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/g)];
    expect(boxes).toHaveLength(2);
    expect(Number(boxes[0][2])).toEqual(Number(boxes[1][2]));
    expect(Number(boxes[1][1])).toBeGreaterThan(Number(boxes[0][1]));
  });

  it('uses full-width vertical boxes for a large chart even if horizontal was requested', () => {
    const nodes = Array.from({ length: 8 }, (_, i) => ({ id: `n${i}`, label: `Process step ${i}` }));
    const edges = Array.from({ length: 7 }, (_, i) => ({ from: `n${i}`, to: `n${i + 1}` }));
    const diagram: Flow = { type: 'flowchart', direction: 'right', nodes, edges };
    expect(horizontalFlowchart(diagram)).toBe(false);
    const html = render(diagram);
    expect(html).toContain('Vertical layout for readability');
    const boxes = [...html.matchAll(/<rect class="flow-node" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/g)];
    expect(boxes).toHaveLength(8);
    expect(boxes.every(box => Number(box[3]) === 236)).toBe(true);
    expect(Number(boxes[7][2])).toBeGreaterThan(Number(boxes[0][2]));
    expect(html.match(/class="diagram-arrow"/g)).toHaveLength(7);
    expect(flowchartHeight(diagram)).toBeGreaterThan(Number(boxes[7][2]) + 46);
  });

  it('wraps long process and decision labels without losing words or shrinking text', () => {
    const long = 'Chloroplasts capture energy and transform molecules into sugars for the plant to use';
    const decision = 'Has the customer provided the required verification details before the account is unlocked';
    const diagram: Flow = { type: 'flowchart', direction: 'right', nodes: [
      { id: 'a', label: long }, { id: 'b', label: decision, shape: 'decision' }, { id: 'c', label: 'Continue' },
    ], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] };
    expect(horizontalFlowchart(diagram)).toBe(false);
    for (const node of diagram.nodes) {
      const lines = flowLabelLines(node);
      expect(lines.join(' ')).toBe(node.label);
      expect(lines.every(line => Array.from(line).length <= (node.shape === 'decision' ? 14 : 22))).toBe(true);
    }
    expect(flowNodeHeight(diagram.nodes[0])).toBeGreaterThan(46);
    expect(flowNodeHeight(diagram.nodes[1])).toBeGreaterThan(64);
    const html = render(diagram);
    expect(html).toContain('Vertical layout for readability');
    for (const line of flowLabelLines(diagram.nodes[0])) expect(html).toContain(line);
    for (const line of flowLabelLines(diagram.nodes[1])) expect(html).toContain(line);
    const viewBox = /viewBox="0 0 480 ([\d.]+)"/.exec(html)!;
    expect(Number(viewBox[1])).toBe(flowchartHeight(diagram));
  });

  it('wraps long unbroken labels and reserves vertical space for many edges', () => {
    const diagram: Flow = { type: 'flowchart', direction: 'right', nodes: [
      { id: 'a', label: 'x'.repeat(120) }, { id: 'b', label: 'Finish' },
    ], edges: Array.from({ length: 12 }, (_, i) => ({ from: i % 2 ? 'b' : 'a', to: i % 2 ? 'a' : 'b', label: 'back' })) };
    expect(horizontalFlowchart(diagram)).toBe(false);
    expect(flowLabelLines(diagram.nodes[0]).join('')).toBe('x'.repeat(120));
    const html = render(diagram);
    expect(html.match(/class="diagram-arrow"/g)).toHaveLength(12);
    expect(html).toContain('Vertical layout for readability');
  });
});
