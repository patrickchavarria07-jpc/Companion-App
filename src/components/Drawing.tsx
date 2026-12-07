import { Fragment } from 'react';
import { autoYRange, compileExpression, sampleCurve, type CurveSegment } from '../../shared/expression';
import type { Drawing } from '../../shared/drawing';
import { fitLabel, nodeLines } from '../diagram-labels';
import { fitToBox, isMeasurement, sideText, ticks, trim, triangleMesh } from '../diagram-geometry';

/** All geometry is computed by the app. Text is escaped by React; no model markup is used. */
export function Drawing({ diagram }: { diagram: Drawing }) {
  const height = diagram.type === 'flowchart' ? flowchartHeight(diagram) : diagram.type === 'plot' ? 340 : 330;
  const description = describe(diagram);
  return (
    <figure className="app-diagram">
      <svg viewBox={`0 0 480 ${height}`} role="img" aria-label={description}>
        <title>{description}</title>
        {diagram.type === 'triangle' && <Triangle diagram={diagram} />}
        {diagram.type === 'circle' && <Circle diagram={diagram} />}
        {diagram.type === 'rectangle' && <Rectangle diagram={diagram} />}
        {diagram.type === 'plot' && <Plot diagram={diagram} />}
        {diagram.type === 'flowchart' && <Flowchart diagram={diagram} />}
      </svg>
      {diagram.caption && <figcaption>{diagram.caption}</figcaption>}
      <small>{scaleNote(diagram)}</small>
    </figure>
  );
}

/** Tells the reader whether they are looking at a measured figure or a sketch. */
function scaleNote(diagram: Drawing): string {
  switch (diagram.type) {
    case 'plot': return 'Exact curve · axes to scale';
    case 'triangle': {
      const mesh = triangleMesh(diagram);
      return mesh?.accurate ? 'Drawn to scale from the given measurements' : 'Schematic · not to scale';
    }
    case 'circle':
    case 'rectangle': {
      const sides = diagram.type === 'circle'
        ? [diagram.radius, diagram.diameter, diagram.circumference, diagram.area]
        : [diagram.width, diagram.height, diagram.area, diagram.perimeter];
      return sides.some(isMeasurement) ? 'Drawn to scale from the given measurements' : 'Schematic · not to scale';
    }
    default: return 'Flowchart';
  }
}

function describe(d: Drawing): string {
  switch (d.type) {
    case 'triangle': {
      const mesh = triangleMesh(d);
      if (!mesh) return 'Triangle. Not to scale.';
      const { A, B, C } = mesh.angles;
      return `Triangle drawn to scale. Side a: ${mesh.labels.a}; side b: ${mesh.labels.b}; side c: ${mesh.labels.c}.`
        + ` Angles: A ${trim(A)}°, B ${trim(B)}°, C ${trim(C)}°.`
        + (mesh.right ? ' One angle is a right angle.' : '');
    }
    case 'circle': {
      const radius = circleRadius(d);
      const notes = [
        d.radius && `radius ${sideText(d.radius)}`,
        d.diameter && `diameter ${sideText(d.diameter)}`,
        d.circumference && `circumference ${sideText(d.circumference)}`,
        d.area && `area ${sideText(d.area)}`,
      ].filter(Boolean);
      return `Circle. ${notes.join('; ')}.${radius === undefined ? ' Not to scale.' : ' Drawn to scale.'}`;
    }
    case 'rectangle': {
      const size = rectangleSize(d);
      const notes = [
        d.width && `width ${sideText(d.width)}`,
        d.height && `height ${sideText(d.height)}`,
        d.area && `area ${sideText(d.area)}`,
        d.perimeter && `perimeter ${sideText(d.perimeter)}`,
      ].filter(Boolean);
      return `Rectangle. ${notes.join('; ')}.${size ? ' Drawn to scale.' : ' Not to scale.'}`;
    }
    case 'plot': {
      const curves = d.curves ?? [];
      const names = curves.map(c => ('expression' in c ? `y = ${c.expression}` : `${c.points.length} sampled points`));
      const y = d.yRange ? `y ${d.yRange.join(' to ')}` : 'y fitted to the curve';
      return `Graph. ${d.xLabel || 'x'} from ${d.xRange[0]} to ${d.xRange[1]}; ${y}.`
        + (names.length ? ` Curves: ${names.join('; ')}.` : '');
    }
    case 'flowchart': return `Flowchart. Nodes: ${d.nodes.map(n => `${n.label}${n.shape === 'decision' ? ' (decision)' : ''}`).join('; ')}.`
      + ` Arrows: ${d.edges.map(e => `${e.from} to ${e.to}${e.label ? ': ' + e.label : ''}`).join('; ')}.`;
  }
}

/* ------------------------------------------------------------------ triangle */

/** The view box a triangle is drawn into, with room for labels outside the shape. */
const triangleBox = { width: 480, height: 310, pad: 78 };

function Triangle({ diagram }: { diagram: Extract<Drawing, { type: 'triangle' }> }) {
  const mesh = triangleMesh(diagram);
  if (!mesh) return <Unavailable diagram={diagram} />;
  const fit = fitToBox(mesh.points, triangleBox);
  const [A, B, C] = mesh.points.map(fit.map) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
  const centre = { x: (A.x + B.x + C.x) / 3, y: (A.y + B.y + C.y) / 3 };
  /** Pushes a label away from the shape's centre, so it sits outside the figure. */
  const outside = (from: { x: number; y: number }, to: { x: number; y: number }, gap = 22) => {
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const dx = mid.x - centre.x, dy = mid.y - centre.y;
    const length = Math.hypot(dx, dy) || 1;
    return { x: mid.x + (dx / length) * gap, y: mid.y + (dy / length) * gap };
  };
  const labelA = outside(A, B); // side a runs A→B
  const labelB = outside(A, C); // side b runs A→C
  const labelC = outside(B, C); // side c runs B→C
  return (
    <>
      <polygon className="triangle-face" points={[A, B, C].map(p => `${p.x},${p.y}`).join(' ')} />
      <path className="triangle-outline" d={`M ${A.x} ${A.y} L ${B.x} ${B.y} L ${C.x} ${C.y} Z`} />
      <text {...fitLabel(mesh.labels.a, 10, 90)} x={labelA.x} y={labelA.y} textAnchor="middle">{mesh.labels.a}</text>
      <text {...fitLabel(mesh.labels.b, 10, 90)} x={labelB.x} y={labelB.y} textAnchor="middle">{mesh.labels.b}</text>
      <text {...fitLabel(mesh.labels.c, 10, 90)} x={labelC.x} y={labelC.y} textAnchor="middle">{mesh.labels.c}</text>
      {mesh.right && <RightAngleMarker at={rightAngleVertex(mesh.angles, A, B, C)} from={A} to={B} />}
    </>
  );
}

/** The vertex whose angle is a right angle, so the square marker lands on the correct corner. */
function rightAngleVertex(
  angles: { A: number; B: number; C: number },
  A: { x: number; y: number }, B: { x: number; y: number }, C: { x: number; y: number },
) {
  const nearest = Math.min(Math.abs(angles.A - 90), Math.abs(angles.B - 90), Math.abs(angles.C - 90));
  // Vertex A is opposite side a, and so on: angle A sits at vertex A.
  if (Math.abs(angles.A - 90) === nearest) return A;
  if (Math.abs(angles.B - 90) === nearest) return B;
  return C;
}

/** Marks a right-angle corner with the usual small square. */
function RightAngleMarker({ at, from, to }: { at: { x: number; y: number }; from: { x: number; y: number }; to: { x: number; y: number } }) {
  const size = 15;
  const unit = (p: { x: number; y: number }) => {
    const dx = p.x - at.x, dy = p.y - at.y;
    const length = Math.hypot(dx, dy) || 1;
    return { x: (dx / length) * size, y: (dy / length) * size };
  };
  // The legs are whichever two of the three points are not the right-angle vertex.
  const others = [from, to].filter(p => p !== at);
  const u = unit(others[0]);
  const v = unit(others[1] ?? others[0]);
  return (
    <path
      className="triangle-angle"
      d={`M ${at.x + u.x} ${at.y + u.y} L ${at.x + u.x + v.x} ${at.y + u.y + v.y} L ${at.x + v.x} ${at.y + v.y}`}
    />
  );
}

/* -------------------------------------------------------------------- circle */

/** The radius a circle should be drawn at, from whichever single measure the model supplied. */
function circleRadius(diagram: Extract<Drawing, { type: 'circle' }>): number | undefined {
  if (isMeasurement(diagram.radius)) return diagram.radius;
  if (isMeasurement(diagram.diameter)) return diagram.diameter / 2;
  if (isMeasurement(diagram.circumference)) return diagram.circumference / (2 * Math.PI);
  if (isMeasurement(diagram.area)) return Math.sqrt(diagram.area / Math.PI);
  return undefined;
}

function Circle({ diagram }: { diagram: Extract<Drawing, { type: 'circle' }> }) {
  const radius = circleRadius(diagram);
  const cx = 240, cy = 150, r = 100;
  const label = diagram.radius
    ? sideText(diagram.radius)
    : diagram.diameter ? `d = ${sideText(diagram.diameter)}` : diagram.circumference
      ? `C = ${sideText(diagram.circumference)}` : diagram.area ? `A = ${sideText(diagram.area)}` : (diagram.radiusLabel ?? 'r');
  const derived: string[] = [];
  if (radius !== undefined) {
    // Show the measures the app worked out, so the figure is self-checking.
    if (!isMeasurement(diagram.radius)) derived.push(`r = ${trim(radius)}`);
    if (!isMeasurement(diagram.diameter) && diagram.diameter) derived.push(`d = ${trim(radius * 2)}`);
    if (!isMeasurement(diagram.circumference) && diagram.circumference) derived.push(`C ≈ ${trim(2 * Math.PI * radius, 4)}`);
    if (!isMeasurement(diagram.area) && diagram.area) derived.push(`A ≈ ${trim(Math.PI * radius * radius, 4)}`);
  }
  return (
    <>
      <circle cx={cx} cy={cy} r={r} />
      <circle className="diagram-dot" cx={cx} cy={cy} r={3} />
      <path d={`M ${cx} ${cy} L ${cx + r} ${cy}`} />
      <text {...fitLabel(label, 10, 190)} x={cx + r / 2} y={cy - 8} textAnchor="middle">{label}</text>
      {derived.map((line, index) => (
        <text className="diagram-derived" key={line} x={cx} y={cy + r + 34 + index * 20} textAnchor="middle">{line}</text>
      ))}
    </>
  );
}

/* ----------------------------------------------------------------- rectangle */

/** The width and height to draw, from whichever measures the model supplied. */
function rectangleSize(diagram: Extract<Drawing, { type: 'rectangle' }>): { width: number; height: number } | undefined {
  const width = isMeasurement(diagram.width) ? diagram.width : undefined;
  const height = isMeasurement(diagram.height) ? diagram.height : undefined;
  if (width && height) return { width, height };
  const area = isMeasurement(diagram.area) ? diagram.area : undefined;
  const perimeter = isMeasurement(diagram.perimeter) ? diagram.perimeter : undefined;
  if (width && area) return { width, height: area / width };
  if (height && area) return { width: area / height, height };
  if (width && perimeter) return { width, height: perimeter / 2 - width };
  if (height && perimeter) return { width: perimeter / 2 - height, height };
  // A square from area or perimeter alone is unambiguous.
  if (area) return { width: Math.sqrt(area), height: Math.sqrt(area) };
  if (perimeter) return { width: perimeter / 4, height: perimeter / 4 };
  return undefined;
}

function Rectangle({ diagram }: { diagram: Extract<Drawing, { type: 'rectangle' }> }) {
  const size = rectangleSize(diagram);
  const box = { width: 480, height: 300, pad: 70 };
  const widthLabel = diagram.width ? sideText(diagram.width) : diagram.widthLabel ?? 'w';
  const heightLabel = diagram.height ? sideText(diagram.height) : diagram.heightLabel ?? 'h';
  if (!size) {
    // Nothing measurable: the old fixed sketch, still labelled.
    return (
      <>
        <rect x="140" y="65" width="200" height="170" />
        <text {...fitLabel(widthLabel, 12, 240)} x="240" y="270" textAnchor="middle">{widthLabel}</text>
        <text {...fitLabel(heightLabel, 12, 200)} x="110" y="150" transform="rotate(-90 110 150)" textAnchor="middle">{heightLabel}</text>
      </>
    );
  }
  // Draw to scale: a 8x2 rectangle must look four times wider than it is tall.
  const fit = fitToBox([{ x: 0, y: 0 }, { x: size.width, y: size.height }], box);
  const topLeft = fit.map({ x: 0, y: size.height });
  const bottomRight = fit.map({ x: size.width, y: 0 });
  const derived: string[] = [];
  if (!isMeasurement(diagram.area) && diagram.area) derived.push(`area = ${trim(size.width * size.height, 4)}`);
  if (!isMeasurement(diagram.perimeter) && diagram.perimeter) derived.push(`perimeter = ${trim(2 * (size.width + size.height), 4)}`);
  return (
    <>
      <rect x={topLeft.x} y={topLeft.y} width={bottomRight.x - topLeft.x} height={bottomRight.y - topLeft.y} />
      <text {...fitLabel(widthLabel, 12, bottomRight.x - topLeft.x)} x={(topLeft.x + bottomRight.x) / 2} y={bottomRight.y + 26} textAnchor="middle">{widthLabel}</text>
      <text {...fitLabel(heightLabel, 12, bottomRight.y - topLeft.y)} x={topLeft.x - 16} y={(topLeft.y + bottomRight.y) / 2} transform={`rotate(-90 ${topLeft.x - 16} ${(topLeft.y + bottomRight.y) / 2})`} textAnchor="middle">{heightLabel}</text>
      {derived.map((line, index) => (
        <text className="diagram-derived" key={line} x="240" y={bottomRight.y + 56 + index * 20} textAnchor="middle">{line}</text>
      ))}
    </>
  );
}

/* ---------------------------------------------------------------------- plot */

const plotBox = { left: 62, right: 462, top: 26, bottom: 268 };

function Plot({ diagram }: { diagram: Extract<Drawing, { type: 'plot' }> }) {
  const [xMin, xMax] = diagram.xRange;
  /** Compiled expressions, plus any legacy point list, ready to draw. */
  const curves = (diagram.curves ?? [])
    .map(curve => ('expression' in curve ? compileExpression(curve.expression) : undefined))
    .filter((value): value is NonNullable<typeof value> => Boolean(value));
  const [yMin, yMax] = diagram.yRange ?? autoYRange(curves, xMin, xMax) ?? [-5, 5];
  const x = (v: number) => plotBox.left + ((v - xMin) / (xMax - xMin)) * (plotBox.right - plotBox.left);
  const y = (v: number) => plotBox.bottom - ((v - yMin) / (yMax - yMin)) * (plotBox.bottom - plotBox.top);

  const segments: CurveSegment[] = [];
  (diagram.curves ?? []).forEach((curve, index) => {
    if ('expression' in curve) {
      const compiled = compileExpression(curve.expression);
      if (!compiled) return;
      const from = typeof curve.from === 'number' ? Math.max(xMin, curve.from) : xMin;
      const to = typeof curve.to === 'number' ? Math.min(xMax, curve.to) : xMax;
      if (to > from) segments.push(...sampleCurve(compiled, from, to, [yMin, yMax]));
      void index;
    } else {
      segments.push(curve.points.map(([px, py]) => ({ x: px, y: py })));
    }
  });
  if (!segments.length && diagram.points) segments.push(diagram.points.map(([px, py]) => ({ x: px, y: py })));

  const xTicks = ticks(xMin, xMax);
  const yTicks = ticks(yMin, yMax);
  const showOrigin = yMin < 0 && yMax > 0;
  return (
    <>
      <rect className="plot-frame" x={plotBox.left} y={plotBox.top} width={plotBox.right - plotBox.left} height={plotBox.bottom - plotBox.top} />
      {xTicks.map(value => (
        <line className="plot-grid" key={`gx${value}`} x1={x(value)} y1={plotBox.top} x2={x(value)} y2={plotBox.bottom} />
      ))}
      {yTicks.map(value => (
        <line className="plot-grid" key={`gy${value}`} x1={plotBox.left} y1={y(value)} x2={plotBox.right} y2={y(value)} />
      ))}
      {yMin <= 0 && yMax >= 0 && <line className="plot-axis" x1={plotBox.left} y1={y(0)} x2={plotBox.right} y2={y(0)} />}
      {xMin <= 0 && xMax >= 0 && <line className="plot-axis" x1={x(0)} y1={plotBox.top} x2={x(0)} y2={plotBox.bottom} />}
      {xTicks.map(value => (
        <Fragment key={`tx${value}`}>
          <line className="plot-tick-mark" x1={x(value)} y1={plotBox.bottom} x2={x(value)} y2={plotBox.bottom + 4} />
          <text className="plot-tick" x={x(value)} y={plotBox.bottom + 18} textAnchor="middle">{trim(value, 4)}</text>
        </Fragment>
      ))}
      {yTicks.map(value => (
        <Fragment key={`ty${value}`}>
          <line className="plot-tick-mark" x1={plotBox.left - 4} y1={y(value)} x2={plotBox.left} y2={y(value)} />
          <text className="plot-tick" x={plotBox.left - 8} y={y(value) + 4} textAnchor="end">{trim(value, 4)}</text>
        </Fragment>
      ))}
      {segments.map((segment, index) => (
        <polyline
          className="plot-line"
          key={index}
          points={segment.map(p => `${x(p.x)},${y(p.y)}`).join(' ')}
        />
      ))}
      {!diagram.curves?.length && segments.flat().length <= 40 && segments.flat().map((p, index) => (
        <circle className="diagram-dot" key={index} cx={x(p.x)} cy={y(p.y)} r="2.5" />
      ))}
      <text {...fitLabel(diagram.xLabel || 'x', 12, 160)} x={(plotBox.left + plotBox.right) / 2} y={plotBox.bottom + 44} textAnchor="middle">{diagram.xLabel || 'x'}</text>
      <text {...fitLabel(diagram.yLabel || 'y', 12, 160)} x={plotBox.left - 44} y={plotBox.top - 8}>{diagram.yLabel || 'y'}</text>
      {showOrigin && <text className="plot-tick" x={x(0) - 6} y={y(0) + 16} textAnchor="end">0</text>}
    </>
  );
}

/* ----------------------------------------------------------------- flowchart */

const flowNode = { width: 220, height: 44, gap: 46 };

function flowchartHeight(diagram: Extract<Drawing, { type: 'flowchart' }>): number {
  if (diagram.direction === 'right') return 300;
  return Math.max(200, diagram.nodes.length * (flowNode.height + flowNode.gap) + 60);
}

/** Rows for a downward chart, columns for a rightward one — both evenly spaced. */
function nodeCentre(diagram: Extract<Drawing, { type: 'flowchart' }>, index: number) {
  if (diagram.direction === 'right') {
    const step = (480 - 80) / Math.max(1, diagram.nodes.length);
    return { x: 40 + step * (index + 0.5), y: 150 };
  }
  return { x: 240, y: 56 + index * (flowNode.height + flowNode.gap) };
}

function Flowchart({ diagram }: { diagram: Extract<Drawing, { type: 'flowchart' }> }) {
  const centreOf = (id: string) => {
    const index = diagram.nodes.findIndex(n => n.id === id);
    return index < 0 ? { x: 240, y: 56 } : nodeCentre(diagram, index);
  };
  const sizeOf = (node: { shape?: string }) => node.shape === 'decision'
    ? { width: flowNode.width, height: 62 }
    : { width: flowNode.width, height: flowNode.height };

  return (
    <>
      {diagram.edges.map((edge, index) => {
        const fromNode = diagram.nodes.find(n => n.id === edge.from)!;
        const toNode = diagram.nodes.find(n => n.id === edge.to)!;
        const from = centreOf(edge.from), to = centreOf(edge.to);
        const fromSize = sizeOf(fromNode), toSize = sizeOf(toNode);
        const sameColumn = Math.abs(from.x - to.x) < 1;
        if (sameColumn) {
          const downward = to.y > from.y;
          const startY = from.y + (downward ? fromSize.height / 2 : -fromSize.height / 2);
          const endY = to.y + (downward ? -toSize.height / 2 : toSize.height / 2);
          const target = endY + (downward ? -1 : 1) * 6;
          return (
            <g key={index}>
              <path d={`M ${from.x} ${startY} V ${endY + (downward ? 6 : -6)}`} />
              <path className="diagram-arrow" d={`M ${from.x - 5} ${target + (downward ? 8 : -8)} L ${from.x} ${target} L ${from.x + 5} ${target + (downward ? 8 : -8)}`} />
              {edge.label && (
                <text className="flow-edge-label" {...fitLabel(edge.label, 16, 130)} x={from.x + 8} y={(startY + endY) / 2 + 4}>
                  {edge.label}
                </text>
              )}
            </g>
          );
        }
        // Side connection (a branch, or a left-to-right flow): leave and enter on the nearer sides.
        const leftward = to.x < from.x;
        const startX = from.x + (leftward ? -fromSize.width / 2 : fromSize.width / 2);
        const endX = to.x + (leftward ? toSize.width / 2 : -toSize.width / 2);
        const mid = (startX + endX) / 2;
        return (
          <g key={index}>
            <path d={`M ${startX} ${from.y} H ${mid} V ${to.y} H ${endX + (leftward ? 8 : -8)}`} />
            <path className="diagram-arrow" d={`M ${endX + (leftward ? 16 : -16)} ${to.y - 5} L ${endX + (leftward ? 8 : -8)} ${to.y} L ${endX + (leftward ? 16 : -16)} ${to.y + 5}`} />
            {edge.label && (
              <text className="flow-edge-label" {...fitLabel(edge.label, 10, 110)} x={mid + (leftward ? -6 : 6)} y={from.y + 20} textAnchor={leftward ? 'end' : 'start'}>
                {edge.label}
              </text>
            )}
          </g>
        );
      })}
      {diagram.nodes.map(node => {
        const centre = centreOf(node.id);
        const size = sizeOf(node);
        const lines = nodeLines(node.label, node.shape === 'decision' ? 18 : 20);
        if (node.shape === 'decision') {
          // A diamond, so a question is obviously a question.
          const polygon = [
            `${centre.x},${centre.y - size.height / 2}`,
            `${centre.x + size.width / 2},${centre.y}`,
            `${centre.x},${centre.y + size.height / 2}`,
            `${centre.x - size.width / 2},${centre.y}`,
          ].join(' ');
          return (
            <g key={node.id}>
              <polygon className="flow-node flow-decision" points={polygon} />
              <text className="flow-node-label" textAnchor="middle">
                {lines.map((line, i) => (
                  <tspan key={i} x={centre.x} y={centre.y + (lines.length === 1 ? 5 : -3 + i * 16)}>{line}</tspan>
                ))}
              </text>
            </g>
          );
        }
        return (
          <g key={node.id}>
            <rect className="flow-node" x={centre.x - size.width / 2} y={centre.y - size.height / 2} width={size.width} height={size.height} rx="10" />
            <text className="flow-node-label" textAnchor="middle">
              {lines.map((line, i) => (
                <tspan key={i} x={centre.x} y={centre.y + (lines.length === 1 ? 5 : -3 + i * 16)}>{line}</tspan>
              ))}
            </text>
          </g>
        );
      })}
    </>
  );
}

/** Shown instead of a figure when a drawing is well-formed but geometrically impossible. */
function Unavailable({ diagram }: { diagram: Drawing }) {
  return (
    <>
      <text className="diagram-derived" x="240" y="150" textAnchor="middle">This figure can’t be drawn</text>
      <text className="diagram-derived" x="240" y="176" textAnchor="middle">
        {'side' in diagram ? '' : 'check the measurements'}
      </text>
    </>
  );
}
