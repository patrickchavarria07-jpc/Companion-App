import { Fragment } from 'react';
import type { Drawing as Diagram } from '../../shared/drawing';
import { TriangleDiagram } from './TriangleDiagram';
import { fitLabel, nodeLines } from '../diagram-labels';

/** All geometry is computed by the app. Text is escaped by React; no model markup is used. */
export function Drawing({ diagram }: { diagram: Diagram }) {
  if (diagram.type === 'triangle' && diagram.right) return <TriangleDiagram diagram={diagram} />;
  const description = describe(diagram);
  const height = diagram.type === 'flowchart' ? diagram.nodes.length * 100 + 40 : 320;
  return (
    <figure className="app-diagram">
      <svg viewBox={`0 0 480 ${height}`} role="img" aria-label={description}>
        <title>{description}</title>
        {diagram.type === 'triangle' && <>
          <path d="M 240 40 L 130 245 L 350 245 Z" />
          <text {...fitLabel(diagram.a, 8, 130)} x="165" y="140" textAnchor="end">{diagram.a}</text>
          <text {...fitLabel(diagram.b, 12, 180)} x="240" y="280" textAnchor="middle">{diagram.b}</text>
          <text {...fitLabel(diagram.c, 8, 130)} x="315" y="140">{diagram.c}</text>
        </>}
        {diagram.type === 'circle' && <>
          <circle cx="240" cy="150" r="100" />
          <circle className="diagram-dot" cx="240" cy="150" r="3" />
          <path d="M 240 150 L 340 150" />
          <text {...fitLabel(diagram.radius, 10, 200)} x="290" y="135" textAnchor="middle">{diagram.radius}</text>
        </>}
        {diagram.type === 'rectangle' && <>
          <rect x="140" y="65" width="200" height="170" />
          <text {...fitLabel(diagram.width, 12, 240)} x="240" y="270" textAnchor="middle">{diagram.width}</text>
          <text {...fitLabel(diagram.height, 12, 200)} x="110" y="150" transform="rotate(-90 110 150)" textAnchor="middle">{diagram.height}</text>
        </>}
        {diagram.type === 'plot' && <Plot diagram={diagram} />}
        {diagram.type === 'flowchart' && <Flowchart diagram={diagram} />}
      </svg>
      {diagram.caption && <figcaption>{diagram.caption}</figcaption>}
      <small>{diagram.type === 'plot' ? 'Sampled plot · straight segments between points' : 'Schematic · not to scale'}</small>
    </figure>
  );
}

function describe(d: Diagram): string {
  switch (d.type) {
    case 'triangle': return `Triangle: left side a: ${d.a}; bottom side b: ${d.b}; right side c: ${d.c}. Not to scale.`;
    case 'circle': return `Circle: radius ${d.radius}. Not to scale.`;
    case 'rectangle': return `Rectangle: width ${d.width}; height ${d.height}. Not to scale.`;
    case 'plot': return `Sampled coordinate plot. ${d.xLabel || 'x'} range ${d.xRange.join(' to ')}; ${d.yLabel || 'y'} range ${d.yRange.join(' to ')}. Points: ${d.points.map(p => `(${p.join(', ')})`).join('; ')}.`;
    case 'flowchart': return `Flowchart. Nodes: ${d.nodes.map(n => `${n.id}: ${n.label}`).join('; ')}. Arrows: ${d.edges.map(e => `${e.from} to ${e.to}${e.label ? ': ' + e.label : ''}`).join('; ')}.`;
  }
}

function Plot({ diagram: d }: { diagram: Extract<Diagram, { type: 'plot' }> }) {
  const x = (v: number) => 70 + (v - d.xRange[0]) / (d.xRange[1] - d.xRange[0]) * 340;
  const y = (v: number) => 250 - (v - d.yRange[0]) / (d.yRange[1] - d.yRange[0]) * 200;
  const axisX = x(Math.max(d.xRange[0], Math.min(0, d.xRange[1])));
  const axisY = y(Math.max(d.yRange[0], Math.min(0, d.yRange[1])));
  const tick = (v: number) => Number(v.toPrecision(4)).toString();
  return <>
    <rect className="plot-frame" x="70" y="50" width="340" height="200" />
    <path className="plot-axis" d={`M 70 ${axisY} H 410 M ${axisX} 50 V 250`} />
    {[0, 0.5, 1].map(t => {
      const xv = d.xRange[0] + (d.xRange[1] - d.xRange[0]) * t;
      const yv = d.yRange[0] + (d.yRange[1] - d.yRange[0]) * t;
      return <Fragment key={t}>
        <text className="plot-tick" x={x(xv)} y="275" textAnchor="middle">{tick(xv)}</text>
        <text className="plot-tick" x="60" y={y(yv) + 5} textAnchor="end">{tick(yv)}</text>
      </Fragment>;
    })}
    <text {...fitLabel(d.xLabel || 'x', 12, 180)} x="240" y="306" textAnchor="middle">{d.xLabel || 'x'}</text>
    <text {...fitLabel(d.yLabel || 'y', 12, 180)} x="35" y="25">{d.yLabel || 'y'}</text>
    <polyline className="plot-line" points={d.points.map(p => `${x(p[0])},${y(p[1])}`).join(' ')} />
    {d.points.map((p, i) => <circle className="diagram-dot" key={i} cx={x(p[0])} cy={y(p[1])} r="2.5" />)}
  </>;
}

function Flowchart({ diagram: d }: { diagram: Extract<Diagram, { type: 'flowchart' }> }) {
  const y = (id: string) => 40 + d.nodes.findIndex(n => n.id === id) * 100;
  return <>
    {d.edges.map((e, i) => {
      const from = y(e.from), to = y(e.to);
      const adjacent = to === from + 100;
      // Non-adjacent and backwards arrows route beside the stack, not through nodes.
      const lane = i % 2 === 0 ? 65 + (i % 3) * 12 : 415 - (i % 3) * 12;
      const edgeX = lane < 240 ? 130 : 350;
      const endX = adjacent ? 240 : edgeX;
      const endY = adjacent ? to : to + 20;
      return <g key={i}>
        <path d={adjacent ? `M 240 ${from + 40} V ${to - 7}` : `M ${edgeX} ${from + 20} H ${lane} V ${endY} H ${edgeX + (lane < 240 ? -7 : 7)}`} />
        <path className="diagram-arrow" d={adjacent ? `M ${endX - 5} ${endY - 9} L ${endX} ${endY - 1} L ${endX + 5} ${endY - 9}` : `M ${endX + (lane < 240 ? -9 : 9)} ${endY - 5} L ${endX + (lane < 240 ? -1 : 1)} ${endY} L ${endX + (lane < 240 ? -9 : 9)} ${endY + 5}`} />
        {e.label && <text
          {...fitLabel(e.label, adjacent ? 16 : 9, adjacent ? 215 : 115)}
          className="flow-edge-label"
          x={adjacent ? 250 : lane < 240 ? 125 : 355}
          y={adjacent ? from + 73 : (from + to) / 2 + 10}
          textAnchor={!adjacent && lane < 240 ? 'end' : 'start'}
        >{e.label}</text>}
      </g>;
    })}
    {d.nodes.map(n => <g key={n.id}>
      <rect className="flow-node" x="130" y={y(n.id)} width="220" height="40" rx="10" />
      <text className="flow-node-label" textAnchor="middle">
        {nodeLines(n.label).map((line, i, lines) => <tspan key={i} {...fitLabel(line, 14, 200)} x="240" y={y(n.id) + (lines.length === 1 ? 26 : 16 + i * 16)}>{line}</tspan>)}
      </text>
    </g>)}
  </>;
}
