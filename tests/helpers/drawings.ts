import type { Drawing } from '../../shared/drawing';

export const drawings = [
  { type: 'triangle', a: 'a', b: 'b', c: '?', caption: 'Find the missing side.' },
  { type: 'triangle', a: '3 cm', b: '4 cm', c: '?', right: true },
  { type: 'circle', radius: 'r = 5 cm', caption: 'A radius joins the center to the circle.' },
  { type: 'rectangle', width: '8 cm', height: 'h = ?' },
  { type: 'plot', points: [[-2, -2], [0, 0], [2, 2]], xRange: [-2, 2], yRange: [-2, 2], xLabel: 'x', yLabel: 'y', caption: 'y = x' },
  { type: 'flowchart', nodes: [{ id: 'a', label: 'Start' }, { id: 'b', label: 'Check results' }, { id: 'c', label: 'Finish' }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c', label: 'Pass' }, { from: 'b', to: 'a', label: 'Retry' }] },
] satisfies Drawing[];
