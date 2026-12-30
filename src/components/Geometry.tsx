import { Fragment, useId } from 'react';
import type { Geometry as GeometryData, GeometryPoint } from '../../shared/geometry';
import { ticks, trim } from '../diagram-geometry';
import { fitLabel } from '../diagram-labels';

const samePoint = (a: GeometryPoint, b: GeometryPoint) => a[0] === b[0] && a[1] === b[1];
const trailingAngle = /(^|[\s(=])[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*(?:°|degrees?\b)(?=\s*\)?$)/i;

/** The supplied window is authoritative; otherwise fit every primitive with 15% padding. */
function bounds(diagram: GeometryData) {
  if (diagram.viewport) return diagram.viewport;
  const points: GeometryPoint[] = [
    ...(diagram.polygons ?? []).flatMap(item => item.vertices),
    ...(diagram.segments ?? []).flatMap(item => [item.from, item.to]),
    ...(diagram.points ?? []).map(item => [item.x, item.y] as GeometryPoint),
    ...(diagram.circles ?? []).flatMap(({ center, radius }) => [[center[0] - radius, center[1] - radius], [center[0] + radius, center[1] + radius]] as GeometryPoint[]),
    ...(diagram.angles ?? []).flatMap(item => [item.vertex, item.from, item.to]),
  ];
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const xSpan = Math.max(maxX - minX, (maxY - minY) * 0.1, 0.001), ySpan = Math.max(maxY - minY, (maxX - minX) * 0.1, 0.001);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  return { xMin: cx - xSpan * 0.65, xMax: cx + xSpan * 0.65, yMin: cy - ySpan * 0.65, yMax: cy + ySpan * 0.65, showAxes: true, showGrid: false };
}

/** Find an unambiguous perpendicular pair meeting at the marked segment's endpoint. */
function angleMarker(diagram: GeometryData, segment: NonNullable<GeometryData['segments']>[number]): { vertex: GeometryPoint; a: GeometryPoint; b: GeometryPoint } | undefined {
  const polygonSides = (diagram.polygons ?? []).flatMap(poly => poly.vertices.map((p, i) => ({ from: p, to: poly.vertices[(i + 1) % poly.vertices.length] })));
  const others = [...(diagram.segments ?? []).filter(item => item !== segment), ...polygonSides];
  const candidates: { vertex: GeometryPoint; a: GeometryPoint; b: GeometryPoint }[] = [];
  for (const [vertex, end] of [[segment.from, segment.to], [segment.to, segment.from]]) {
    const a: GeometryPoint = [end[0] - vertex[0], end[1] - vertex[1]];
    for (const other of others) {
      const target = samePoint(other.from, vertex) ? other.to : samePoint(other.to, vertex) ? other.from : undefined;
      if (!target) continue;
      const b: GeometryPoint = [target[0] - vertex[0], target[1] - vertex[1]];
      const na = Math.hypot(...a), nb = Math.hypot(...b);
      if (Math.abs(a[0] * b[0] + a[1] * b[1]) > na * nb * 1e-7) continue;
      if (!candidates.some(item => samePoint(item.vertex, vertex) && Math.abs(item.b[0] * b[1] - item.b[1] * b[0]) < 1e-8 && item.b[0] * b[0] + item.b[1] * b[1] > 0)) candidates.push({ vertex, a, b });
    }
  }
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function Geometry({ diagram, showTriangleAngles = false }: { diagram: GeometryData; showTriangleAngles?: boolean }) {
  const box = bounds(diagram), width = 360, height = 220;
  const scale = Math.min(width / (box.xMax - box.xMin), height / (box.yMax - box.yMin));
  const cx = (box.xMin + box.xMax) / 2, cy = (box.yMin + box.yMax) / 2;
  const x = (value: number) => 240 + (value - cx) * scale;
  const y = (value: number) => 150 - (value - cy) * scale;
  const left = x(box.xMin), right = x(box.xMax), top = y(box.yMax), bottom = y(box.yMin);
  const clip = `geometry-clip-${useId().replace(/:/g, '')}`;
  const visible = (p: GeometryPoint) => p[0] >= box.xMin && p[0] <= box.xMax && p[1] >= box.yMin && p[1] <= box.yMax;
  const makeLabel = (label: string | undefined, p: GeometryPoint, key: string) => label && visible(p) && (
    <text key={key} className="geometry-label" {...fitLabel(label, 16, 120)} x={Math.max(65, Math.min(415, x(p[0])))} y={Math.max(15, Math.min(300, y(p[1]) - 9))} textAnchor="middle">{label}</text>
  );
  const markers = (diagram.segments ?? []).filter(segment => segment.rightAngle).map(segment => angleMarker(diagram, segment));
  // Use the vertices of a single triangular polygon as the source of interior angles.
  const triangle = showTriangleAngles && diagram.polygons?.length === 1 && diagram.polygons[0].vertices.length === 3 ? diagram.polygons[0].vertices : undefined;
  const angles = triangle?.map((vertex, i) => {
    const prev = triangle[(i + 2) % 3], next = triangle[(i + 1) % 3];
    const a = [prev[0] - vertex[0], prev[1] - vertex[1]], b = [next[0] - vertex[0], next[1] - vertex[1]];
    const na = Math.hypot(...a), nb = Math.hypot(...b);
    const degrees = Math.atan2(Math.abs(a[0] * b[1] - a[1] * b[0]), a[0] * b[0] + a[1] * b[1]) * 180 / Math.PI;
    const dx = a[0] / na + b[0] / nb, dy = a[1] / na + b[1] / nb, n = Math.hypot(dx, dy);
    return { vertex, label: `${trim(degrees, 4)}°`, dx: dx / n, dy: dy / n };
  });
  const anglesInPointLabels = new Set<GeometryPoint>();
  const points = (diagram.points ?? []).map(point => {
    const angle = angles?.find(item => samePoint(item.vertex, [point.x, point.y]));
    if (!angle || !point.label || !trailingAngle.test(point.label)) return point;
    anglesInPointLabels.add(angle.vertex);
    return { ...point, label: point.label.replace(trailingAngle, (_, prefix: string) => prefix + angle.label) };
  });
  return <>
    <defs><clipPath id={clip}><rect x={left} y={top} width={right - left} height={bottom - top} /></clipPath></defs>
    <rect className="plot-frame" x={left} y={top} width={right - left} height={bottom - top} />
    {box.showGrid && ticks(box.xMin, box.xMax).map(value => <line key={`gx${value}`} className="plot-grid" x1={x(value)} y1={top} x2={x(value)} y2={bottom} />)}
    {box.showGrid && ticks(box.yMin, box.yMax).map(value => <line key={`gy${value}`} className="plot-grid" x1={left} y1={y(value)} x2={right} y2={y(value)} />)}
    {box.showAxes !== false && box.yMin <= 0 && box.yMax >= 0 && <line className="plot-axis" x1={left} y1={y(0)} x2={right} y2={y(0)} />}
    {box.showAxes !== false && box.xMin <= 0 && box.xMax >= 0 && <line className="plot-axis" x1={x(0)} y1={top} x2={x(0)} y2={bottom} />}
    {box.showAxes !== false && ticks(box.xMin, box.xMax).map(value => <Fragment key={`x${value}`}><line className="plot-tick-mark" x1={x(value)} y1={bottom} x2={x(value)} y2={bottom + 3} /><text className="plot-tick" x={x(value)} y={bottom + 16} textAnchor="middle">{trim(value, 4)}</text></Fragment>)}
    {box.showAxes !== false && ticks(box.yMin, box.yMax).map(value => <text key={`y${value}`} className="plot-tick" x={left - 6} y={y(value) + 4} textAnchor="end">{trim(value, 4)}</text>)}
    <g clipPath={`url(#${clip})`}>
      {(diagram.polygons ?? []).map((item, i) => <polygon key={`poly${i}`} className="geometry-polygon" points={item.vertices.map(p => `${x(p[0])},${y(p[1])}`).join(' ')} style={{ ...(item.fill ? { fill: item.fill } : {}), ...(item.stroke ? { stroke: item.stroke } : {}) }} />)}
      {(diagram.segments ?? []).map((item, i) => <line key={`segment${i}`} className={item.dashed ? 'geometry-segment geometry-dashed' : 'geometry-segment'} x1={x(item.from[0])} y1={y(item.from[1])} x2={x(item.to[0])} y2={y(item.to[1])} />)}
      {(diagram.angles ?? []).map((item, i) => {
        const va = [item.from[0] - item.vertex[0], item.from[1] - item.vertex[1]];
        const vb = [item.to[0] - item.vertex[0], item.to[1] - item.vertex[1]];
        const na = Math.hypot(...va), nb = Math.hypot(...vb);
        if (!na || !nb) return null;
        const degrees = Math.atan2(Math.abs(va[0] * vb[1] - va[1] * vb[0]), va[0] * vb[0] + va[1] * vb[1]) * 180 / Math.PI;
        // Screen-space unit rays (y is flipped) place the arc and its label; the collinear
        // rejection in the parser keeps the bisector finite, with a perpendicular fallback.
        const ua = [va[0] / na, -va[1] / na], ub = [vb[0] / nb, -vb[1] / nb];
        const [vx, vy] = [x(item.vertex[0]), y(item.vertex[1])];
        const radius = 26;
        const sweep = ua[0] * ub[1] - ua[1] * ub[0] > 0 ? 1 : 0;
        const arc = `M ${vx + ua[0] * radius} ${vy + ua[1] * radius} A ${radius} ${radius} 0 0 ${sweep} ${vx + ub[0] * radius} ${vy + ub[1] * radius}`;
        const bisector = [ua[0] + ub[0], ua[1] + ub[1]];
        const bn = Math.hypot(...bisector);
        const [bx, by] = bn > 1e-6 ? [bisector[0] / bn, bisector[1] / bn] : [-ua[1], ua[0]];
        return (
          <g key={`angle${i}`}>
            <line className="geometry-segment" x1={vx} y1={vy} x2={x(item.from[0])} y2={y(item.from[1])} />
            <line className="geometry-segment" x1={vx} y1={vy} x2={x(item.to[0])} y2={y(item.to[1])} />
            <path className="geometry-angle-arc" d={arc} />
            <text className="geometry-label geometry-angle" x={Math.max(65, Math.min(415, vx + bx * 40))} y={Math.max(18, Math.min(300, vy + by * 40 + 4))} textAnchor="middle">{item.label ?? `${trim(degrees, 4)}°`}</text>
          </g>
        );
      })}
      {(diagram.circles ?? []).map((item, i) => <circle key={`circle${i}`} className={item.dashed ? 'geometry-circle geometry-dashed' : 'geometry-circle'} cx={x(item.center[0])} cy={y(item.center[1])} r={item.radius * scale} />)}
      {points.map((item, i) => <circle key={`point${i}`} className="diagram-dot" cx={x(item.x)} cy={y(item.y)} r="3.5"><title>{item.label ? `${item.label} (${trim(item.x, 6)}, ${trim(item.y, 6)})` : `(${trim(item.x, 6)}, ${trim(item.y, 6)})`}</title></circle>)}
      {markers.map((marker, i) => {
        if (!marker) return null;
        const na = Math.hypot(...marker.a), nb = Math.hypot(...marker.b), side = Math.min(12, na * scale / 4, nb * scale / 4);
        const ux = marker.a[0] / na * side, uy = -marker.a[1] / na * side, vx = marker.b[0] / nb * side, vy = -marker.b[1] / nb * side;
        const px = x(marker.vertex[0]), py = y(marker.vertex[1]);
        return <path key={`right${i}`} className="geometry-right-angle" d={`M ${px + ux} ${py + uy} L ${px + ux + vx} ${py + uy + vy} L ${px + vx} ${py + vy}`} />;
      })}
    </g>
    {angles?.map((angle, i) => !anglesInPointLabels.has(angle.vertex) && visible(angle.vertex) && <text key={`angle${i}`} className="geometry-label geometry-angle" x={Math.max(65, Math.min(415, x(angle.vertex[0]) + angle.dx * 32))} y={Math.max(18, Math.min(300, y(angle.vertex[1]) - angle.dy * 32 + 4))} textAnchor="middle">{angle.label}</text>)}
    {(diagram.polygons ?? []).map((item, i) => makeLabel(item.label, item.vertices[0], `pl${i}`))}
    {(diagram.segments ?? []).map((item, i) => makeLabel(item.label, [(item.from[0] + item.to[0]) / 2, (item.from[1] + item.to[1]) / 2], `sl${i}`))}
    {(diagram.circles ?? []).map((item, i) => makeLabel(item.label, item.center, `cl${i}`))}
    {points.map((item, i) => makeLabel(item.label, [item.x, item.y], `pt${i}`))}
    {markers.some(marker => !marker) && <text className="diagram-derived" x="240" y="310" textAnchor="middle">Right-angle marker needs an unambiguous perpendicular pair.</text>}
  </>;
}
