import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Drawing } from '../shared/drawing';
import { Markdown } from '../src/Markdown';
import { flowchartHeight, flowchartLayout, flowLabelLines, flowNodeHeight, horizontalFlowchart } from '../src/components/drawing-layout';

type Flow = Extract<Drawing, { type: 'flowchart' }>;
const render = (diagram: Flow) => renderToStaticMarkup(<Markdown text={'```agila-diagram\n' + JSON.stringify(diagram) + '\n```'} />);

describe('readable flowchart layout', () => {
  it('renders a direct retry loop and flags a decision with a missing branch', () => {
    const retry: Flow = { type: 'flowchart', nodes: [{ id: 'a', label: 'Retry' }], edges: [{ from: 'a', to: 'a' }] };
    expect(render(retry)).toContain('class="diagram-arrow"');
    const decision: Flow = { ...retry, nodes: [{ id: 'a', label: 'Try again?', shape: 'decision' }] };
    expect(render(decision)).toContain('fewer than two outgoing branches');
  });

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

  it('keeps empty swimlanes finite and visible', () => {
    const diagram: Flow = {
      type: 'flowchart',
      nodes: [{ id: 'a', label: 'Start', lane: 'occupied' }],
      edges: [],
      lanes: [{ id: 'empty', label: 'Empty lane' }, { id: 'occupied', label: 'Occupied lane' }],
    };
    const layout = flowchartLayout(diagram);
    expect(layout.lanes).toHaveLength(2);
    for (const lane of layout.lanes) {
      for (const value of [lane.x, lane.y, lane.width, lane.height]) expect(Number.isFinite(value)).toBe(true);
      expect(lane.width).toBeGreaterThan(0);
      expect(lane.height).toBeGreaterThan(0);
    }
    expect(Number.isFinite(layout.width)).toBe(true);
    expect(Number.isFinite(layout.height)).toBe(true);
    const html = render(diagram);
    expect(html).toContain('flow-lane');
    expect(html).not.toMatch(/NaN|Infinity/);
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

it('lays out branching, decisions and a retry cycle with bounded, non-overlapping nodes', () => {
  const diagram: Flow = { type:'flowchart', nodes: [
    { id:'start', label:'Start' }, { id:'check', label:'Valid?', shape:'decision' },
    { id:'retry', label:'Retry' }, { id:'done', label:'Finish' },
  ], edges: [
    {from:'start',to:'check'}, {from:'check',to:'retry',label:'No'},
    {from:'retry',to:'check',label:'Retry'}, {from:'check',to:'done',label:'Yes'},
  ] };
  const html = render(diagram);
  expect(html.match(/class="diagram-arrow"/g)).toHaveLength(4);
  expect(html).toContain('flowchart-viewport');
  expect(html).not.toMatch(/NaN|Infinity/);
  expect(html).toContain('>Yes</text>');
  expect(html).toContain('>No</text>');
  const layout = flowchartLayout(diagram);
  for (const [i, a] of layout.nodes.entries()) {
    expect(a.x - a.width / 2).toBeGreaterThanOrEqual(0);
    expect(a.y - a.height / 2).toBeGreaterThanOrEqual(0);
    expect(a.x + a.width / 2).toBeLessThanOrEqual(layout.width);
    expect(a.y + a.height / 2).toBeLessThanOrEqual(layout.height);
    for (const b of layout.nodes.slice(i + 1)) expect(Math.abs(a.x - b.x) >= (a.width + b.width) / 2 || Math.abs(a.y - b.y) >= (a.height + b.height) / 2).toBe(true);
  }
  const diamond = layout.nodes.find(node => node.node.id === 'check')!;
  const entering = layout.edges.find(edge => edge.edge.to === 'check')!.points.at(-1)!;
  expect(Math.abs(entering.x - diamond.x) / (diamond.width / 2) + Math.abs(entering.y - diamond.y) / (diamond.height / 2)).toBeCloseTo(1);
});
