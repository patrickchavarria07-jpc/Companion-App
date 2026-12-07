import type { Drawing } from '../../shared/drawing';

export const drawings = [
  { type: 'triangle', a: 'a', b: 'b', c: '?', caption: 'Find the missing side.' },
  { type: 'triangle', a: '3 cm', b: '4 cm', c: '?', right: true },
  { type: 'triangle', sides: { a: 3, b: 4, c: 5 }, angles: { C: 90 }, caption: 'A 3-4-5 triangle, drawn to scale.' },
  { type: 'circle', radius: 'r = 5 cm', caption: 'A radius joins the center to the circle.' },
  { type: 'circle', radius: 5, area: '?' },
  { type: 'rectangle', width: '8 cm', height: 'h = ?' },
  { type: 'rectangle', width: 8, height: 2 },
  { type: 'plot', points: [[-2, -2], [0, 0], [2, 2]], xRange: [-2, 2], yRange: [-2, 2], xLabel: 'x', yLabel: 'y', caption: 'y = x' },
  { type: 'plot', curves: [{ expression: 'sin(x)' }], xRange: [-7, 7], xLabel: 'x', yLabel: 'y' },
  { type: 'plot', curves: [{ expression: '1/x' }], xRange: [-5, 5] },
  {
    type: 'flowchart',
    nodes: [
      { id: 'a', label: 'Start' },
      { id: 'b', label: 'Check results' },
      { id: 'c', label: 'Finish' },
    ],
    edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c', label: 'Pass' }, { from: 'b', to: 'a', label: 'Retry' }],
  },
  {
    type: 'flowchart',
    nodes: [
      { id: 'a', label: 'Start' },
      { id: 'rain', label: 'Is it raining?', shape: 'decision' },
      { id: 'umbrella', label: 'Take an umbrella' },
      { id: 'end', label: 'Go outside' },
    ],
    edges: [
      { from: 'a', to: 'rain' },
      { from: 'rain', to: 'umbrella', label: 'yes' },
      { from: 'rain', to: 'end', label: 'no' },
      { from: 'umbrella', to: 'end' },
    ],
  },
] satisfies Drawing[];
