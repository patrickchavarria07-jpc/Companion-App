import type { Drawing } from '../../shared/drawing';

type Sequence = Extract<Drawing, { type: 'sequence-diagram' }>;
type Solid = Extract<Drawing, { type: 'solid' }>;

export function sequenceWidth(diagram: Sequence): number {
  return Math.max(480, 100 + diagram.participants.length * 150);
}

export function sequenceHeight(diagram: Sequence): number {
  return Math.max(280, 112 + diagram.messages.length * 74 + (diagram.note ? 64 : 24));
}

export function solidHeight(diagram: Solid): number {
  return diagram.view === 'net' ? 370 : 350;
}

export type NetPoint = { x: number; y: number };
export type NetFace = NetPoint[];

/**
 * Build an edge-connected prism net in a local coordinate system. The first face is the base,
 * followed by one rectangle per base edge and the congruent opposite base. Reflecting the base
 * across an edge and then translating by the prism depth attaches it to that side's outer edge.
 */
export function prismNetFaces(diagram: Solid): NetFace[] {
  const width = diagram.width ?? 4, height = diagram.height ?? 6, depth = diagram.depth ?? 3;
  const unit = 96 / Math.max(width, height, depth, 1e-9);
  const rx = width * unit / 2, ry = height * unit / 2, extrusion = depth * unit;
  const sides = diagram.sides;
  const base: NetFace = sides === undefined
    ? [{ x: -rx, y: -ry }, { x: rx, y: -ry }, { x: rx, y: ry }, { x: -rx, y: ry }]
    : Array.from({ length: sides }, (_, index) => {
      const angle = -Math.PI / 2 + index * 2 * Math.PI / sides;
      return { x: rx * Math.cos(angle), y: ry * Math.sin(angle) };
    });
  const center = base.reduce((sum, point) => ({ x: sum.x + point.x / base.length, y: sum.y + point.y / base.length }), { x: 0, y: 0 });
  const faces: NetFace[] = [base];
  let oppositeBase: NetFace | undefined;

  base.forEach((point, index) => {
    const next = base[(index + 1) % base.length];
    const dx = next.x - point.x, dy = next.y - point.y;
    const length = Math.hypot(dx, dy) || 1;
    let normal = { x: dy / length, y: -dx / length };
    const midpoint = { x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 };
    if (normal.x * (midpoint.x - center.x) + normal.y * (midpoint.y - center.y) < 0) normal = { x: -normal.x, y: -normal.y };
    faces.push([
      point, next,
      { x: next.x + normal.x * extrusion, y: next.y + normal.y * extrusion },
      { x: point.x + normal.x * extrusion, y: point.y + normal.y * extrusion },
    ]);
    if (index === 0) {
      const denominator = dx * dx + dy * dy || 1;
      oppositeBase = base.map(vertex => {
        const t = ((vertex.x - point.x) * dx + (vertex.y - point.y) * dy) / denominator;
        const projection = { x: point.x + t * dx, y: point.y + t * dy };
        return {
          x: 2 * projection.x - vertex.x + normal.x * extrusion,
          y: 2 * projection.y - vertex.y + normal.y * extrusion,
        };
      });
    }
  });
  if (oppositeBase) faces.push(oppositeBase);
  return faces;
}

/** Uniformly fit every face into the SVG's drawing area without changing net geometry. */
export function fitNetFaces(faces: NetFace[], maxScale = 4) {
  const points = faces.flat();
  const xs = points.map(point => point.x), ys = points.map(point => point.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min(maxScale, 400 / Math.max(maxX - minX, 1e-9), 240 / Math.max(maxY - minY, 1e-9));
  const centerX = (minX + maxX) / 2, centerY = (minY + maxY) / 2;
  return {
    scale,
    point: (point: NetPoint): NetPoint => ({ x: 240 + (point.x - centerX) * scale, y: 145 + (point.y - centerY) * scale }),
  };
}

export function serialiseNet(points: NetPoint[]): string {
  return points.map(point => `${point.x},${point.y}`).join(' ');
}
