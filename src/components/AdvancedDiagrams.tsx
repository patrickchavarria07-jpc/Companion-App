import type { Drawing } from '../../shared/drawing';
import { fitLabel } from '../diagram-labels';
import { flowLabelLines, structuredLayout } from './drawing-layout';
import { sequenceHeight, sequenceWidth } from './advanced-layout';

type Structured = Extract<Drawing, { type: 'mind-map' | 'state-machine' }>;
type Sequence = Extract<Drawing, { type: 'sequence-diagram' }>;
type Solid = Extract<Drawing, { type: 'solid' }>;

function arrow(end: { x: number; y: number }, prior: { x: number; y: number }, dashed = false) {
  const dx = end.x - prior.x, dy = end.y - prior.y, length = Math.hypot(dx, dy) || 1;
  const ux = dx / length, uy = dy / length;
  return <path className={dashed ? 'structured-arrow structured-return' : 'structured-arrow'} d={`M ${end.x - 9 * ux - 4 * uy} ${end.y - 9 * uy + 4 * ux} L ${end.x} ${end.y} L ${end.x - 9 * ux + 4 * uy} ${end.y - 9 * uy - 4 * ux}`} />;
}

function Edge({ points, label, labelX, labelY, dashed = false }: { points: { x: number; y: number }[]; label?: string; labelX?: number; labelY?: number; dashed?: boolean }) {
  if (points.length < 2) return null;
  const end = points[points.length - 1], prior = points[points.length - 2];
  return <g>
    <path className={dashed ? 'structured-edge structured-return' : 'structured-edge'} d={points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ')} />
    {arrow(end, prior, dashed)}
    {label && labelX !== undefined && labelY !== undefined && <text className="structured-edge-label" {...fitLabel(label, 18, 140)} x={labelX} y={labelY + 4} textAnchor="middle">{label}</text>}
  </g>;
}

function NodeLabel({ x, y, label, shape }: { x: number; y: number; label: string; shape?: 'decision' }) {
  const lines = flowLabelLines({ id: 'label', label, shape });
  return <text className="structured-node-label" textAnchor="middle">{lines.map((line, index) => <tspan key={index} x={x} y={y + (index - (lines.length - 1) / 2) * 16 + 4}>{line}</tspan>)}</text>;
}

/** Mind maps, hierarchical trees, and UML-style state machines share a Dagre layout. */
export function StructuredDiagram({ diagram }: { diagram: Structured }) {
  const layout = structuredLayout(diagram);
  const state = diagram.type === 'state-machine';
  return <g className={state ? 'state-machine' : 'mind-map'}>
    {layout.edges.map(({ edge, points, labelX, labelY }, index) => {
      const guard = 'guard' in edge && edge.guard ? `${edge.label ? `${edge.label} · ` : ''}[${edge.guard}]` : edge.label;
      return <Edge key={index} points={points} label={guard} labelX={labelX} labelY={labelY} dashed={'kind' in edge && edge.kind === 'return'} />;
    })}
    {state && <g className="state-initial-marker">
      {(() => {
        const initial = layout.nodes.find(item => item.node.id === layout.root);
        if (!initial) return null;
        const start = { x: initial.x - initial.width / 2 - 42, y: initial.y };
        const end = { x: initial.x - initial.width / 2 - 5, y: initial.y };
        return <><circle cx={start.x} cy={start.y} r="7" className="state-initial-dot" /><path className="structured-edge" d={`M ${start.x + 8} ${start.y} L ${end.x} ${end.y}`} />{arrow(end, start)}</>;
      })()}
    </g>}
    {layout.nodes.map(({ node, x, y, width, height }) => {
      const final = state && 'kind' in node && (node.kind === 'final' || (diagram.type === 'state-machine' && node.id === diagram.final));
      return <g key={node.id} className={final ? 'state-final' : undefined}>
        <rect className={state ? 'structured-node state-node' : 'structured-node mind-node'} x={x - width / 2} y={y - height / 2} width={width} height={height} rx={state ? 18 : 12} />
        {final && <rect className="state-final-ring" x={x - width / 2 - 5} y={y - height / 2 - 5} width={width + 10} height={height + 10} rx="22" />}
        {!state && layout.root === node.id && <rect className="mind-root-mark" x={x - width / 2} y={y - height / 2} width="5" height={height} rx="2" />}
        <NodeLabel x={x} y={y} label={node.label} />
      </g>;
    })}
  </g>;
}

/** UML sequence notation: participant heads, lifelines, synchronous/return messages, and self-calls. */
export function SequenceDiagramView({ diagram }: { diagram: Sequence }) {
  const height = sequenceHeight(diagram), width = sequenceWidth(diagram);
  const xs = diagram.participants.map((_, index) => 90 + index * (width - 180) / Math.max(1, diagram.participants.length - 1));
  const positions = new Map(diagram.participants.map((participant, index) => [participant.id, xs[index]]));
  const bottom = height - (diagram.note ? 74 : 38);
  return <g className="sequence-diagram">
    {diagram.participants.map((participant, index) => <g key={participant.id}>
      <line className="sequence-lifeline" x1={xs[index]} y1="76" x2={xs[index]} y2={bottom} />
      <rect className="sequence-participant" x={xs[index] - 65} y="20" width="130" height="48" rx="8" />
      <text className="sequence-participant-label" {...fitLabel(participant.label, 18, 118)} x={xs[index]} y="49" textAnchor="middle">{participant.label}</text>
    </g>)}
    {diagram.messages.map((message, index) => {
      const y = 116 + index * 74, from = positions.get(message.from)!, to = positions.get(message.to)!;
      const returned = message.kind === 'return';
      if (message.from === message.to) {
        const direction = from > width / 2 ? -1 : 1;
        const start = { x: from + direction * 12, y }, end = { x: from + direction * 12, y: y + 42 };
        const path = `M ${start.x} ${start.y} C ${from + direction * 92} ${y - 4}, ${from + direction * 92} ${y + 46}, ${end.x} ${end.y}`;
        return <g key={index}>
          <path className={returned ? 'structured-edge structured-return' : 'structured-edge'} d={path} />
          {arrow(end, { x: from + direction * 76, y: y + 42 }, returned)}
          {message.label && <text className="structured-edge-label" {...fitLabel(message.label, 18, 150)} x={from + direction * 58} y={y - 10} textAnchor="middle">{message.label}</text>}
        </g>;
      }
      const start = { x: from, y }, end = { x: to, y };
      return <g key={index}>
        <line className={returned ? 'structured-edge structured-return' : 'structured-edge'} x1={start.x} y1={start.y} x2={end.x} y2={end.y} />
        {arrow(end, start, returned)}
        {message.label && <text className="structured-edge-label" {...fitLabel(message.label, 18, Math.max(80, Math.abs(to - from) - 16))} x={(from + to) / 2} y={y - 10} textAnchor="middle">{message.label}</text>}
      </g>;
    })}
    {diagram.note && <text className="sequence-note" {...fitLabel(diagram.note, 18, width - 80)} x={width / 2} y={height - 24} textAnchor="middle">{diagram.note}</text>}
  </g>;
}

function SolidLabel({ diagram, y = 316 }: { diagram: Solid; y?: number }) {
  return diagram.label ? <text className="solid-label" {...fitLabel(diagram.label, 18, 220)} x="240" y={y} textAnchor="middle">{diagram.label}</text> : null;
}

function Section({ diagram, y, x }: { diagram: Solid; y?: number; x?: number }) {
  if (!diagram.crossSection) return null;
  const at = diagram.at ?? 0.5;
  return diagram.crossSection === 'horizontal'
    ? <ellipse className="solid-section" cx="240" cy={y ?? 170 + (at - 0.5) * 180} rx="112" ry="24" />
    : <line className="solid-section" x1={x ?? 150 + at * 180} y1="60" x2={x ?? 150 + at * 180} y2="290" />;
}

function ProjectedSolid({ diagram }: { diagram: Solid }) {
  const shape = diagram.shape;
  if (shape === 'sphere') {
    const radius = Math.min(105, 34 + (diagram.radius ?? 3) * 12);
    return <g className="solid-sphere">
      <circle className="solid-face" cx="240" cy="170" r={radius} />
      <ellipse className="solid-hidden" cx="240" cy="170" rx={radius} ry={radius * 0.32} />
      <ellipse className="solid-hidden" cx="240" cy="170" rx={radius * 0.34} ry={radius} />
      <Section diagram={diagram} y={170 + ((diagram.at ?? 0.5) - 0.5) * radius * 1.5} />
      <SolidLabel diagram={diagram} />
    </g>;
  }
  if (shape === 'cone') {
    const height = Math.min(180, 70 + (diagram.height ?? 6) * 12), rx = Math.min(105, 28 + (diagram.radius ?? 3) * 14), ry = rx * 0.3;
    const baseY = 250, apexY = baseY - height;
    return <g className="solid-cone">
      <path className="solid-face" d={`M 240 ${apexY} L ${240 - rx} ${baseY} A ${rx} ${ry} 0 0 0 ${240 + rx} ${baseY} Z`} />
      <ellipse className="solid-face" cx="240" cy={baseY} rx={rx} ry={ry} />
      <path className="solid-hidden" d={`M 240 ${apexY} L 240 ${baseY}`} />
      <Section diagram={diagram} y={baseY - height * (diagram.at ?? 0.5)} />
      <SolidLabel diagram={diagram} />
    </g>;
  }
  const max = Math.max(diagram.width ?? 4, diagram.height ?? 6, diagram.depth ?? 3);
  const scale = Math.min(24, 150 / max), w = (diagram.width ?? 4) * scale, h = (diagram.height ?? 6) * scale, d = (diagram.depth ?? 3) * scale;
  const cx = 225, baseY = 245, left = cx - w / 2, right = cx + w / 2, top = baseY - h;
  const dx = d * 0.42, dy = -d * 0.25;
  if (diagram.sides !== undefined && (shape === 'prism' || shape === 'pyramid')) {
    const sides = diagram.sides;
    const points = (count: number, centerX: number, centerY: number, rx: number, ry: number) => Array.from({ length: count }, (_, index) => {
      const angle = -Math.PI / 2 + index * 2 * Math.PI / count;
      return { x: centerX + rx * Math.cos(angle), y: centerY + ry * Math.sin(angle) };
    });
    const serialise = (items: { x: number; y: number }[]) => items.map(point => `${point.x},${point.y}`).join(' ');
    if (shape === 'pyramid') {
      const base = points(sides, cx, baseY - d / 2, w / 2, d / 2), apex = { x: cx, y: top };
      return <g className="solid-pyramid">
        <polygon className="solid-face" points={serialise(base)} />
        {base.map((point, index) => <polygon key={index} className={index % 2 ? 'solid-face solid-face-side' : 'solid-face'} points={serialise([point, base[(index + 1) % sides], apex])} />)}
        <Section diagram={diagram} y={baseY - h * (diagram.at ?? 0.5)} />
        <SolidLabel diagram={diagram} />
      </g>;
    }
    const front = points(sides, cx, baseY - h / 2, w / 2, h / 2), back = front.map(point => ({ x: point.x + dx, y: point.y + dy }));
    return <g className="solid-prism">
      <polygon className="solid-hidden" points={serialise(back)} />
      {front.map((point, index) => <polygon key={index} className="solid-face solid-face-side" points={serialise([point, front[(index + 1) % sides], back[(index + 1) % sides], back[index]])} />)}
      <polygon className="solid-face" points={serialise(front)} />
      <Section diagram={diagram} y={baseY - h * (diagram.at ?? 0.5)} />
      <SolidLabel diagram={diagram} />
    </g>;
  }
  if (shape === 'pyramid') {
    const apex = { x: cx, y: top };
    return <g className="solid-pyramid">
      <polygon className="solid-face" points={`${left},${baseY} ${right},${baseY} ${right + dx},${baseY + dy} ${left + dx},${baseY + dy}`} />
      <polygon className="solid-face" points={`${left},${baseY} ${right},${baseY} ${apex.x},${apex.y}`} />
      <polygon className="solid-face solid-face-side" points={`${right},${baseY} ${right + dx},${baseY + dy} ${apex.x},${apex.y}`} />
      <path className="solid-hidden" d={`M ${left} ${baseY} L ${left + dx} ${baseY + dy} L ${right + dx} ${baseY + dy} L ${right} ${baseY}`} />
      <Section diagram={diagram} y={baseY - h * (diagram.at ?? 0.5)} />
      <SolidLabel diagram={diagram} />
    </g>;
  }
  return <g className="solid-prism">
    <polygon className="solid-face solid-face-side" points={`${right},${top} ${right + dx},${top + dy} ${right + dx},${baseY + dy} ${right},${baseY}`} />
    <polygon className="solid-face" points={`${left},${top} ${right},${top} ${right},${baseY} ${left},${baseY}`} />
    <polygon className="solid-face solid-face-top" points={`${left},${top} ${right},${top} ${right + dx},${top + dy} ${left + dx},${top + dy}`} />
    <path className="solid-hidden" d={`M ${left} ${top} L ${left + dx} ${top + dy} L ${right + dx} ${top + dy} M ${left + dx} ${top + dy} L ${left + dx} ${baseY + dy} L ${right + dx} ${baseY + dy}`} />
    <Section diagram={diagram} y={top + h * (diagram.at ?? 0.5)} />
    <SolidLabel diagram={diagram} />
  </g>;
}

function Net({ diagram }: { diagram: Solid }) {
  if (diagram.sides !== undefined && (diagram.shape === 'prism' || diagram.shape === 'pyramid')) {
    const sides = diagram.sides, center = { x: 220, y: 155 }, radius = 48;
    const base = Array.from({ length: sides }, (_, index) => {
      const angle = -Math.PI / 2 + index * 2 * Math.PI / sides;
      return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
    });
    const serialise = (items: { x: number; y: number }[]) => items.map(point => `${point.x},${point.y}`).join(' ');
    const faces = base.map((point, index) => {
      const next = base[(index + 1) % sides], midpoint = { x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 };
      const length = Math.hypot(midpoint.x - center.x, midpoint.y - center.y) || 1;
      const normal = { x: (midpoint.x - center.x) / length, y: (midpoint.y - center.y) / length };
      if (diagram.shape === 'pyramid') {
        const height = Math.min(90, 35 + (diagram.height ?? 6) * 5), apex = { x: midpoint.x + normal.x * height, y: midpoint.y + normal.y * height };
        return <polygon key={index} className="solid-face" points={serialise([point, next, apex])} />;
      }
      const depth = Math.min(48, 20 + (diagram.depth ?? 3) * 5), a = { x: point.x + normal.x * depth, y: point.y + normal.y * depth }, b = { x: next.x + normal.x * depth, y: next.y + normal.y * depth };
      return <polygon key={index} className="solid-face" points={serialise([point, next, b, a])} />;
    });
    return <g className="solid-net">
      {faces}<polygon className="solid-face" points={serialise(base)} />
      {diagram.shape === 'prism' && <polygon className="solid-face" points={serialise(base.map(point => ({ x: 385 + (point.x - center.x) * 0.45, y: 85 + (point.y - center.y) * 0.45 })))} />}
      <text className="solid-label" x="240" y="316" textAnchor="middle">{sides}-sided {diagram.shape} net</text><SolidLabel diagram={diagram} y={340} />
    </g>;
  }
  if (diagram.shape === 'sphere') return <g className="solid-net"><circle className="solid-face" cx="240" cy="165" r="90" /><ellipse className="solid-hidden" cx="240" cy="165" rx="90" ry="28" /><text className="solid-label" x="240" y="290" textAnchor="middle">Sphere · no planar net</text><SolidLabel diagram={diagram} y={316} /></g>;
  if (diagram.shape === 'cone') {
    const radius = 95, slant = Math.hypot(diagram.radius ?? 3, diagram.height ?? 6), angle = Math.min(300, 360 * (diagram.radius ?? 3) / slant) * Math.PI / 180;
    const point = (a: number) => ({ x: 220 + radius * Math.cos(a), y: 220 + radius * Math.sin(a) });
    const a = point(-angle / 2), b = point(angle / 2);
    return <g className="solid-net"><path className="solid-face" d={`M 220 220 L ${a.x} ${a.y} A ${radius} ${radius} 0 ${angle > Math.PI ? 1 : 0} 1 ${b.x} ${b.y} Z`} /><circle className="solid-face" cx="385" cy="100" r={Math.max(22, Math.min(50, (diagram.radius ?? 3) * 8))} /><text className="solid-label" x="240" y="316" textAnchor="middle">Cone net</text><SolidLabel diagram={diagram} y={340} /></g>;
  }
  if (diagram.shape === 'pyramid') {
    const size = 76, x = 202, y = 154;
    return <g className="solid-net">
      <rect className="solid-face" x={x} y={y} width={size} height={size} />
      <polygon className="solid-face" points={`${x},${y} ${x + size},${y} ${x + size / 2},${y - 82}`} />
      <polygon className="solid-face" points={`${x},${y + size} ${x + size},${y + size} ${x + size / 2},${y + size + 82}`} />
      <polygon className="solid-face" points={`${x},${y} ${x},${y + size} ${x - 82},${y + size / 2}`} />
      <polygon className="solid-face" points={`${x + size},${y} ${x + size},${y + size} ${x + size + 82},${y + size / 2}`} />
      <text className="solid-label" x="240" y="316" textAnchor="middle">Pyramid net</text><SolidLabel diagram={diagram} y={340} />
    </g>;
  }
  const width = diagram.width ?? 4, height = diagram.height ?? 6, depth = diagram.depth ?? 3;
  const scale = Math.min(18, 260 / (width + 2 * depth), 220 / (height + 2 * depth));
  const w = width * scale, h = height * scale, d = depth * scale;
  const x = 240 - w / 2, y = 150 - h / 2;
  return <g className="solid-net">
    <rect className="solid-face" x={x} y={y} width={w} height={h} />
    <rect className="solid-face" x={x - d} y={y} width={d} height={h} /><rect className="solid-face" x={x + w} y={y} width={d} height={h} />
    <rect className="solid-face" x={x} y={y - d} width={w} height={d} /><rect className="solid-face" x={x} y={y + h} width={w} height={d} />
    <text className="solid-label" x="240" y="316" textAnchor="middle">Prism net</text><SolidLabel diagram={diagram} y={340} />
  </g>;
}

/** Projected solids and honest flat nets, with optional schematic section planes. */
export function SolidDiagram({ diagram }: { diagram: Solid }) {
  return <g className="solid-diagram">{diagram.view === 'net' ? <Net diagram={diagram} /> : <ProjectedSolid diagram={diagram} />}</g>;
}
