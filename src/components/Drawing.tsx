import { Fragment, useId } from 'react';
import { autoYRange, compileExpression, sampleCurve, samplesYRange, type CurveSegment } from '../../shared/expression';
import type { Drawing } from '../../shared/drawing';
import { fitLabel, nodeLines } from '../diagram-labels';
import { isMeasurement, placeWithScale, sideText, ticks, trim, triangleMesh, unitsScale } from '../diagram-geometry';

/** All geometry is computed by the app. Text is escaped by React; no model markup is used. */
export function Drawing({ diagram }: { diagram: Drawing }) {
  const height = diagram.type === 'flowchart' ? flowchartHeight(diagram)
    : diagram.type === 'plot' ? plotHeight(diagram)
    : diagram.type === 'circle' ? circleHeight(diagram)
    : diagram.type === 'triangle' ? triangleHeight(diagram)
    : diagram.type === 'rectangle' ? rectangleHeight(diagram)
    : 330;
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

/**
 * Cross-checks a circle's measures for a reader.
 *
 * Every stated measure implies a radius, so one measure contradicted by another (`radius = 5` and
 * `diameter = 20`) is caught by comparing them all. The tolerance is 2%, so ordinary rounding in the
 * reply is not reported as an error.
 */
function circleProblem(diagram: Extract<Drawing, { type: 'circle' }>): string | undefined {
  const stated: { name: string; radius: number; spoken: number }[] = [];
  if (isMeasurement(diagram.radius)) stated.push({ name: 'radius', radius: diagram.radius as number, spoken: diagram.radius as number });
  if (isMeasurement(diagram.diameter)) stated.push({ name: 'diameter', radius: (diagram.diameter as number) / 2, spoken: diagram.diameter as number });
  if (isMeasurement(diagram.circumference)) stated.push({ name: 'circumference', radius: (diagram.circumference as number) / (2 * Math.PI), spoken: diagram.circumference as number });
  if (isMeasurement(diagram.area)) stated.push({ name: 'area', radius: Math.sqrt((diagram.area as number) / Math.PI), spoken: diagram.area as number });
  for (let i = 0; i < stated.length; i++) {
    for (let j = i + 1; j < stated.length; j++) {
      const a = stated[i], b = stated[j];
      if (Math.abs(a.radius - b.radius) / Math.max(a.radius, b.radius, 1e-9) > 0.02) {
        return `${a.name} = ${trim(a.spoken, 4)} and ${b.name} = ${trim(b.spoken, 4)} can't both be right`;
      }
    }
  }
  return undefined;
}

/**
 * Cross-checks a rectangle's measures.
 *
 * Width and height are independent, so only the derived measures are checked: with both sides known,
 * a stated area must equal w×h and a stated perimeter must equal 2(w+h). With one side known, each
 * derived measure is turned into the other side it implies and compared with what was stated.
 */
function rectangleProblem(diagram: Extract<Drawing, { type: 'rectangle' }>): string | undefined {
  const width = isMeasurement(diagram.width) ? diagram.width as number : undefined;
  const height = isMeasurement(diagram.height) ? diagram.height as number : undefined;
  const area = isMeasurement(diagram.area) ? diagram.area as number : undefined;
  const perimeter = isMeasurement(diagram.perimeter) ? diagram.perimeter as number : undefined;
  const disagrees = (a: number, b: number) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-9) > 0.02;

  if (width !== undefined && height !== undefined) {
    if (area !== undefined && disagrees(area, width * height)) {
      return `width = ${trim(width, 4)}, height = ${trim(height, 4)} and area = ${trim(area, 4)} can't all be right`;
    }
    if (perimeter !== undefined && disagrees(perimeter, 2 * (width + height))) {
      return `width = ${trim(width, 4)}, height = ${trim(height, 4)} and perimeter = ${trim(perimeter, 4)} can't all be right`;
    }
    return undefined;
  }
  // One side plus a derived measure: convert the derived one into the missing side and compare.
  const known = width ?? height;
  const knownName = width !== undefined ? 'width' : 'height';
  if (known !== undefined && area !== undefined) {
    const implied = area / known;
    if (implied <= 0) return `area = ${trim(area, 4)} with ${knownName} = ${trim(known, 4)} gives an impossible side`;
  }
  if (known !== undefined && perimeter !== undefined) {
    const implied = perimeter / 2 - known;
    if (implied <= 0) return `perimeter = ${trim(perimeter, 4)} with ${knownName} = ${trim(known, 4)} gives an impossible side`;
  }
  return undefined;
}

/** Tells the reader whether they are looking at a measured figure or a sketch. */
function scaleNote(diagram: Drawing): string {
  switch (diagram.type) {
    case 'plot': return (diagram.curves ?? []).some(curve => 'expression' in curve)
      ? 'Exact curve · axes to scale'
      : 'Sampled points · axes to scale';
    case 'triangle': {
      const mesh = triangleMesh(diagram);
      // A figure whose own numbers disagree says so, rather than quietly dismissing one of them.
      if (mesh?.conflict) return `Check these measurements: ${mesh.conflict}`;
      if (!mesh) return 'No valid triangle from these measurements';
      return mesh.accurate ? 'Drawn to scale from the given measurements' : 'Schematic · not to scale';
    }
    case 'circle': {
      const stated = [diagram.radius, diagram.diameter, diagram.circumference, diagram.area];
      const problem = circleProblem(diagram);
      if (problem) return `Check these measurements: ${problem}`;
      return stated.some(isMeasurement) ? 'Drawn to scale from the given measurements' : 'Schematic · not to scale';
    }
    case 'rectangle': {
      const stated = [diagram.width, diagram.height, diagram.area, diagram.perimeter];
      const problem = rectangleProblem(diagram);
      if (problem) return `Check these measurements: ${problem}`;
      return stated.some(isMeasurement) ? 'Drawn to scale from the given measurements' : 'Schematic · not to scale';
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
      const y = d.yRange
        ? `y ${d.yRange.join(' to ')}`
        : (curves.some(curve => 'expression' in curve) ? 'y fitted to the curve' : 'y spanning the samples');
      const xRange = d.xRange ?? [-5, 5];
      return `Graph. ${d.xLabel || 'x'} from ${xRange[0]} to ${xRange[1]}; ${y}.`
        + (names.length ? ` Curves: ${names.join('; ')}.` : '');
    }
    case 'flowchart': return `Flowchart. Nodes: ${d.nodes.map(n => `${n.label}${n.shape === 'decision' ? ' (decision)' : ''}`).join('; ')}.`
      + ` Arrows: ${d.edges.map(e => `${e.from} to ${e.to}${e.label ? ': ' + e.label : ''}`).join('; ')}.`;
  }
}

/* ------------------------------------------------------------------ triangle */

/** The view box a triangle is drawn into, with room for labels outside the shape. */
const triangleBox = { width: 480, height: 380 };
/** Vertical room a triangle frame gives to labels and margins, above and below the figure. */
const TRIANGLE_CHROME = 170;
/** Tallest a triangle may be drawn, in view-box pixels; beyond this the scale shrinks it. */
const TRIANGLE_MAX_DRAWN = 600;

/** Drawn size of a triangle, in view-box pixels, from its shared-scale side lengths. */
function triangleSpan(diagram: Extract<Drawing, { type: 'triangle' }>) {
  const mesh = triangleMesh(diagram);
  if (!mesh) return undefined;
  const { A, B, C } = mesh.vertices;
  const scale = triangleScale(diagram);
  const px = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y) * scale;
  return {
    width: Math.max(px(A, B), px(B, C), px(A, C)),
    // Its drawn height, scaled like everything else — not the raw coordinate span.
    height: (Math.max(A.y, B.y, C.y) - Math.min(A.y, B.y, C.y)) * scale,
  };
}

/** Room a triangle needs in its frame: the figure, its side labels and the caption row below. */
function triangleHeight(diagram: Extract<Drawing, { type: 'triangle' }>): number {
  const span = triangleSpan(diagram);
  if (!span) return 330;
  /*
   * Room for the figure plus its labels above and below. The 170 of chrome is what the height ceiling
   * in `triangleScale` reserves, so the two numbers have to agree: sizing the frame from a different
   * allowance is how a 6-8-10 ended up drawn at 1.94x a 3-4-5 instead of 2x.
   */
  return Math.max(330, Math.round(span.height + TRIANGLE_CHROME));
}

/**
 * The scale a triangle is drawn at. The shared pixels-per-unit respects the longest side, but a
 * triangle's height can be larger than any of its sides relative to a short one — an equilateral
 * triangle of side 10 is 346 px tall — so the height ceiling is applied here as well.
 */
function triangleScale(diagram: Extract<Drawing, { type: 'triangle' }>): number {
  const mesh = triangleMesh(diagram);
  if (!mesh) return 1;
  const { a, b, c } = mesh.lengths;
  const shared = unitsScale([Math.max(a, b, c)]);
  const { A, B, C } = mesh.vertices;
  const height = Math.max(A.y, B.y, C.y) - Math.min(A.y, B.y, C.y);
  /*
   * The ceiling only has to stop a figure taller than the box can ever show; the frame grows to fit
   * what is actually drawn (see `triangleHeight`), so this is a limit on absurdity, not on ordinary
   * figures. Capping at the *frame* height instead shrank a 6-8-10 to 1.3x a 3-4-5 and broke the very
   * property the shared scale exists for.
   */
  const ceil = TRIANGLE_MAX_DRAWN / Math.max(height, 1e-9);
  return Math.min(shared, ceil);
}

function Triangle({ diagram }: { diagram: Extract<Drawing, { type: 'triangle' }> }) {
  const mesh = triangleMesh(diagram);
  if (!mesh) return <Unavailable diagram={diagram} />;
  // One pixels-per-unit for every figure: a 6-8-10 is drawn twice the size of a 3-4-5, which is what
  // a scale drawing has to mean. Sizes are capped so a very large figure still fits its box.
  const scale = triangleScale(diagram);
  /*
   * Centre in the frame the viewBox actually uses, not a fixed 380: a figure drawn taller than 380
   * was centred on a box shorter than itself, so its apex went negative and was clipped by the SVG
   * viewport.
   */
  const place = placeWithScale([mesh.vertices.A, mesh.vertices.B, mesh.vertices.C], scale, {
    width: triangleBox.width,
    height: triangleHeight(diagram),
  });
  const A = place(mesh.vertices.A);
  const B = place(mesh.vertices.B);
  const C = place(mesh.vertices.C);
  const centre = { x: (A.x + B.x + C.x) / 3, y: (A.y + B.y + C.y) / 3 };
  /** Pushes a label away from the shape's centre, so it sits outside the figure. */
  const outside = (from: { x: number; y: number }, to: { x: number; y: number }, gap = 24) => {
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const dx = mid.x - centre.x, dy = mid.y - centre.y;
    const length = Math.hypot(dx, dy) || 1;
    return { x: mid.x + (dx / length) * gap, y: mid.y + (dy / length) * gap };
  };
  // Side a is opposite vertex A, so it runs B→C. Getting these pairings from the angle the model
  // gave (angles are named after the opposite side) keeps every label on the edge it measures.
  const sideA = { from: B, to: C, label: mesh.labels.a };
  const sideB = { from: A, to: C, label: mesh.labels.b };
  const sideC = { from: A, to: B, label: mesh.labels.c };
  const sides = [sideA, sideB, sideC];
  const rightAt = mesh.rightAt ? { A, B, C }[mesh.rightAt] : undefined;
  return (
    <>
      <polygon className="triangle-face" points={[A, B, C].map(p => `${p.x},${p.y}`).join(' ')} />
      <path className="triangle-outline" d={`M ${A.x} ${A.y} L ${B.x} ${B.y} L ${C.x} ${C.y} Z`} />
      {sides.map(side => {
        const at = outside(side.from, side.to);
        return (
          <text key={side.label} {...fitLabel(side.label, 10, 90)} x={at.x} y={at.y} textAnchor="middle">{side.label}</text>
        );
      })}
      {mesh.right && rightAt && <RightAngleMarker at={rightAt} vertices={[A, B, C]} />}
      {/*
        The computed interior angles, printed inside each corner. This is what makes the figure
        checkable: a reader can see that the right angle really is 90 and the others really are the
        values the law of cosines give.

        Only for a figure drawn from real measurements. A label-only sketch has made-up proportions,
        so printing "60°" on it would be stating a fact the picture does not support.
      */}
      {mesh.accurate && [
        { vertex: A, angle: mesh.angles.A },
        { vertex: B, angle: mesh.angles.B },
        { vertex: C, angle: mesh.angles.C },
      ].map(({ vertex, angle }) => {
        const others = [A, B, C].filter(p => p !== vertex);
        const at = angleLabel(vertex, others[0], others[1], angle);
        return at ? <text className="triangle-angles" key={at.text} x={at.x} y={at.y} textAnchor="middle">{at.text}</text> : null;
      })}
    </>
  );
}

/**
 * Marks a right-angle corner with the usual small square.
 *
 * The two legs are the directions from the corner to the other two vertices, so the marker sits
 * inside the triangle regardless of which corner is the right angle.
 */
function RightAngleMarker({ at, vertices }: { at: { x: number; y: number }; vertices: { x: number; y: number }[] }) {
  const size = 16;
  const unit = (p: { x: number; y: number }) => {
    const dx = p.x - at.x, dy = p.y - at.y;
    const length = Math.hypot(dx, dy) || 1;
    return { x: (dx / length) * size, y: (dy / length) * size };
  };
  const legs = vertices.filter(vertex => Math.hypot(vertex.x - at.x, vertex.y - at.y) > 1e-6);
  if (legs.length < 2) return null;
  // Anchoring the sweep relative to the legs' actual directions keeps the square inside the corner
  // whichever vertex is the right angle.
  const u = unit(legs[0]);
  const v = unit(legs[1]);
  return (
    <path
      className="triangle-angle"
      d={`M ${at.x + u.x} ${at.y + u.y} L ${at.x + u.x + v.x} ${at.y + u.y + v.y} L ${at.x + v.x} ${at.y + v.y}`}
    />
  );
}

/** Writes the interior angle at a vertex, just inside the corner, when there is room for it. */
function angleLabel(vertex: { x: number; y: number }, first: { x: number; y: number }, second: { x: number; y: number }, degrees: number) {
  const unit = (p: { x: number; y: number }) => {
    const dx = p.x - vertex.x, dy = p.y - vertex.y;
    const length = Math.hypot(dx, dy) || 1;
    return { x: dx / length, y: dy / length };
  };
  const u = unit(first), v = unit(second);
  const bisector = { x: u.x + v.x, y: u.y + v.y };
  const length = Math.hypot(bisector.x, bisector.y);
  // A straight angle (or a degenerate corner) has no usable bisector.
  if (length < 1e-3) return undefined;
  return {
    x: vertex.x + (bisector.x / length) * 34,
    y: vertex.y + (bisector.y / length) * 34 + 5,
    text: `${trim(degrees)}°`,
  };
}

/* -------------------------------------------------------------------- circle */

/**
 * The drawn radius in pixels, at the shared pixels-per-unit.
 *
 * A circle's "longest side" is its diameter, which is what the shared scale is measured from. The
 * minimum keeps a tenth-of-a-unit circle visible; nothing else is clamped any more, because the view
 * box now grows to fit instead of cropping the circle.
 */
function circleDrawRadius(radius: number): number {
  return Math.max(8, radius * unitsScale([radius * 2]));
}

/** The radius a circle should be drawn at, from whichever single measure the model supplied. */
function circleRadius(diagram: Extract<Drawing, { type: 'circle' }>): number | undefined {
  if (isMeasurement(diagram.radius)) return diagram.radius;
  if (isMeasurement(diagram.diameter)) return diagram.diameter / 2;
  if (isMeasurement(diagram.circumference)) return diagram.circumference / (2 * Math.PI);
  if (isMeasurement(diagram.area)) return Math.sqrt(diagram.area / Math.PI);
  return undefined;
}

/** How tall a circle's frame has to be: room for the circle, its label and any derived measures. */
function circleHeight(diagram: Extract<Drawing, { type: 'circle' }>): number {
  const radius = circleRadius(diagram);
  if (radius === undefined) return 330;
  const r = circleDrawRadius(radius);
  // Circle, the label above it, and room for up to four derived lines below, plus a margin.
  return Math.max(330, Math.round(r * 2 + 150));
}

function Circle({ diagram }: { diagram: Extract<Drawing, { type: 'circle' }> }) {
  const radius = circleRadius(diagram);
  // Drawn to the same pixels-per-unit as every other figure, so radius 5 and radius 10 look it.
  const r = radius === undefined ? 100 : circleDrawRadius(radius);
  const cx = 240, cy = Math.max(150, Math.round(r + 60));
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
  /*
   * A perimeter fixes the other side only if it is long enough. `perimeter / 2 - side` can be zero
   * or negative, and a negative width/height is not a rectangle — it is an SVG attribute browsers
   * drop, which left the figure blank while the note said to check the measurements. Fall back to
   * the labelled schematic instead.
   */
  if (width && perimeter) {
    const height = perimeter / 2 - width;
    return height > 0 ? { width, height } : undefined;
  }
  if (height && perimeter) {
    const derivedWidth = perimeter / 2 - height;
    return derivedWidth > 0 ? { width: derivedWidth, height } : undefined;
  }
  // A square from area or perimeter alone is unambiguous.
  if (area) return { width: Math.sqrt(area), height: Math.sqrt(area) };
  if (perimeter) return { width: perimeter / 4, height: perimeter / 4 };
  return undefined;
}

/** Room a rectangle needs: its drawn height plus its two labels. */
function rectangleHeight(diagram: Extract<Drawing, { type: 'rectangle' }>): number {
  const size = rectangleSize(diagram);
  if (!size) return 330;
  const drawn = Math.max(size.width, size.height) === 0 ? 0 : size.height * unitsScale([Math.max(size.width, size.height)]);
  return Math.max(330, Math.round(drawn + 170));
}

function Rectangle({ diagram }: { diagram: Extract<Drawing, { type: 'rectangle' }> }) {
  const size = rectangleSize(diagram);
  const box = { width: 480, height: rectangleHeight(diagram) };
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
  // Draw to the shared scale: an 8x2 rectangle must look four times wider than it is tall, and half
  // the size of a 16x4 one.
  const scale = unitsScale([Math.max(size.width, size.height)]);
  const place = placeWithScale(
    [{ x: 0, y: 0 }, { x: size.width, y: size.height }],
    scale,
    { width: box.width, height: box.height - 40 },
  );
  const topLeft = place({ x: 0, y: size.height });
  const bottomRight = place({ x: size.width, y: 0 });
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

/**
 * Frame height for a graph: the plot box, the x-axis label below it, and — when more than one curve
 * is drawn — one legend line each. The legend has to be inside the frame or it is simply not there.
 */
function plotHeight(diagram: Extract<Drawing, { type: 'plot' }>): number {
  const legendLines = (diagram.curves ?? []).length > 1 ? (diagram.curves ?? []).length : 0;
  return Math.max(340, plotBox.bottom + 92 + legendLines * 18);
}

/** The union of two windows, ignoring either that is missing. */
function mergeRanges(a: [number, number] | undefined, b: [number, number] | undefined): [number, number] | undefined {
  if (!a) return b;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
}

function Plot({ diagram }: { diagram: Extract<Drawing, { type: 'plot' }> }) {
  const [xMin, xMax] = diagram.xRange ?? [-5, 5];
  // Curves are clipped to the frame: near an asymptote (`1/x`, `tan`) a sample can land far outside
  // the window, and an unclipped line would streak across the caption below the figure.
  const clip = `plot-clip-${useId().replace(/:/g, '')}`;
  /** One compiled evaluator per entry, aligned with `diagram.curves` (undefined for point samples). */
  const compiled = (diagram.curves ?? [])
    .map(curve => ('expression' in curve ? compileExpression(curve.expression) : undefined));
  const expressions = compiled.filter((value): value is NonNullable<typeof value> => Boolean(value));
  /** Every model-supplied sample, from the legacy top-level list and from `points` curves. */
  const samples: [number, number][] = [
    ...(diagram.points ?? []),
    ...(diagram.curves ?? []).flatMap(curve => ('expression' in curve ? [] : curve.points)),
  ];
  /*
   * The y-window has to cover the samples too. A point-only plot used to fall back to [-5, 5],
   * which put ordinary data off the top of the frame and drew the markers outside the viewBox.
   */
  const [yMin, yMax] = diagram.yRange
    ?? mergeRanges(autoYRange(expressions, xMin, xMax), samplesYRange(samples))
    ?? [-5, 5];
  const x = (v: number) => plotBox.left + ((v - xMin) / (xMax - xMin)) * (plotBox.right - plotBox.left);
  const y = (v: number) => plotBox.bottom - ((v - yMin) / (yMax - yMin)) * (plotBox.bottom - plotBox.top);

  /** Each sampled run, tagged with the curve it belongs to so it can be drawn in that curve's colour. */
  const segments: { points: CurveSegment; curve: number }[] = [];
  (diagram.curves ?? []).forEach((curve, index) => {
    if ('expression' in curve) {
      const expression = compiled[index];
      if (!expression) return;
      const from = typeof curve.from === 'number' ? Math.max(xMin, curve.from) : xMin;
      const to = typeof curve.to === 'number' ? Math.min(xMax, curve.to) : xMax;
      if (to > from) segments.push(...sampleCurve(expression, from, to, [yMin, yMax]).map(points => ({ points, curve: index })));
    } else {
      segments.push({ points: curve.points.map(([px, py]) => ({ x: px, y: py })), curve: index });
    }
  });
  // The legacy top-level list is data in its own right, not a fallback for when curves drew nothing.
  if (diagram.points) segments.push({ points: diagram.points.map(([px, py]) => ({ x: px, y: py })), curve: 0 });

  const xTicks = ticks(xMin, xMax);
  const yTicks = ticks(yMin, yMax);
  // Only label the origin when the axes actually cross inside the frame; otherwise x(0) is off-canvas.
  const showOrigin = xMin < 0 && xMax > 0 && yMin < 0 && yMax > 0;
  return (
    <>
      <defs>
        <clipPath id={clip}>
          <rect x={plotBox.left} y={plotBox.top} width={plotBox.right - plotBox.left} height={plotBox.bottom - plotBox.top} />
        </clipPath>
      </defs>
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
      <g clipPath={`url(#${clip})`}>
        {segments.map((segment, index) => (
          <polyline
            className={`plot-line plot-line-${segment.curve % 4}`}
            key={index}
            points={segment.points.map(p => `${x(p.x)},${y(p.y)}`).join(' ')}
          />
        ))}
      </g>
      {diagram.points && diagram.points.length <= 40 && diagram.points.map(([px, py], index) => (
        <circle className="diagram-dot" key={index} cx={x(px)} cy={y(py)} r="2.5" />
      ))}
      <text {...fitLabel(diagram.xLabel || 'x', 12, 160)} x={(plotBox.left + plotBox.right) / 2} y={plotBox.bottom + 44} textAnchor="middle">{diagram.xLabel || 'x'}</text>
      <text {...fitLabel(diagram.yLabel || 'y', 12, 160)} x={plotBox.left - 44} y={plotBox.top - 8}>{diagram.yLabel || 'y'}</text>
      {showOrigin && <text className="plot-tick" x={x(0) - 6} y={y(0) + 16} textAnchor="end">0</text>}
      {/*
        With two or more curves on one set of axes, a line with no name is not much use: they share a
        stroke colour, so the legend is the only thing telling them apart. Labels come from the
        model's `label`; curves without one are named by their expression.
      */}
      {(diagram.curves ?? []).length > 1 && listCurves(diagram).map((entry, index) => (
        <g key={entry}>
          <line
            className={`plot-legend-swatch plot-line-${index}`}
            x1={plotBox.left}
            y1={plotBox.bottom + 74 + index * 18 - 4}
            x2={plotBox.left + 18}
            y2={plotBox.bottom + 74 + index * 18 - 4}
          />
          <text className="plot-legend" x={plotBox.left + 26} y={plotBox.bottom + 74 + index * 18}>{entry}</text>
        </g>
      ))}
    </>
  );
}

/** One readable name per curve, for the legend under the axes. */
function listCurves(diagram: Extract<Drawing, { type: 'plot' }>): string[] {
  return (diagram.curves ?? []).map(curve => {
    if (!('expression' in curve)) return `${curve.points.length} sampled points`;
    if (curve.label) return curve.label;
    // Written the way a reader expects to see it, not as raw input.
    return `y = ${curve.expression.trim()}`;
  });
}

/* ----------------------------------------------------------------- flowchart */

const flowNode = { width: 236, height: 46, gap: 52, decisionHeight: 64 };

function flowchartHeight(diagram: Extract<Drawing, { type: 'flowchart' }>): number {
  if (diagram.direction === 'right') return 320;
  return Math.max(220, diagram.nodes.length * (flowNode.height + flowNode.gap) + 80);
}

type Box = { x: number; y: number; width: number; height: number };

/**
 * Lays a flowchart out on a grid and routes every edge clear of the nodes.
 *
 * The previous version put every node in one centre column and drew every edge down the same centre
 * line, so each branch ran straight through the nodes it skipped and every arrowhead met the same
 * x. Here each node owns a column, so a direct top-to-bottom connection is only used when the two
 * nodes really are consecutive in that column; everything else leaves the side of the source, runs
 * down a lane, and enters the side of the target. That keeps branches visibly off the boxes.
 */
function Flowchart({ diagram }: { diagram: Extract<Drawing, { type: 'flowchart' }> }) {
  const horizontal = diagram.direction === 'right';
  const boxes = new Map<string, Box>();
  const columnCount = diagram.nodes.length;

  diagram.nodes.forEach((node, index) => {
    const height = node.shape === 'decision' ? flowNode.decisionHeight : flowNode.height;
    if (horizontal) {
      // Left to right: one row, sized to fit however many nodes there are.
      const step = (480 - 60) / Math.max(1, columnCount);
      const width = Math.min(flowNode.width, step - 12);
      boxes.set(node.id, { x: 30 + step * index + (step - width) / 2, y: 150 - height / 2, width, height });
    } else {
      boxes.set(node.id, { x: 240 - flowNode.width / 2, y: 44 + index * (flowNode.height + flowNode.gap), width: flowNode.width, height });
    }
  });

  const indexOf = (id: string) => diagram.nodes.findIndex(node => node.id === id);
  const boxOf = (id: string) => boxes.get(id)!;
  /** True when `to` is the node immediately below `from` in the same column. */
  const consecutive = (from: string, to: string) => indexOf(to) === indexOf(from) + 1;

  return (
    <>
      {diagram.edges.map((edge, index) => {
        const from = boxOf(edge.from);
        const to = boxOf(edge.to);
        if (!from || !to) return null;
        const fromCentre = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
        const toCentre = { x: to.x + to.width / 2, y: to.y + to.height / 2 };

        if (!horizontal && consecutive(edge.from, edge.to)) {
          // A plain downward link between neighbouring nodes: straight down the middle.
          const startY = from.y + from.height;
          const endY = to.y;
          return (
            <g key={index}>
              <path d={`M ${fromCentre.x} ${startY} V ${endY - 8}`} />
              <path className="diagram-arrow" d={arrowHead(fromCentre.x, endY, 'down')} />
              {edge.label && (
                <text className="flow-edge-label" {...fitLabel(edge.label, 16, 150)} x={fromCentre.x + 9} y={(startY + endY) / 2 + 4}>
                  {edge.label}
                </text>
              )}
            </g>
          );
        }

        /*
         * A branch leaves the side of its source, runs along a lane clear of every box, then enters
         * the side of its target — so it never crosses a node it doesn't connect.
         *
         * Vertical charts run lanes in the gutters beside the column; horizontal charts run lanes in
         * the gutters above and below the single row, since the boxes are spread across the width.
         */
        if (horizontal) {
          /*
           * Rightward unless this is a back edge; lanes alternate above/below the row. The lane side
           * and the edges it connects must agree: choosing the lane from `from.y < 150` while the
           * endpoints came from the edge index sent odd paths out of the bottom edge and up to an
           * above-row lane, through the node they came from.
           */
          const rightward = toCentre.x > fromCentre.x;
          const above = index % 2 === 0;
          const lane = above
            ? from.y - 16 - Math.floor(index / 2) * 14
            : from.y + from.height + 16 + Math.floor(index / 2) * 14;
          const startX = rightward ? from.x + from.width : from.x;
          const endX = rightward ? to.x : to.x + to.width;
          const startY = above ? from.y : from.y + from.height;
          const endY = above ? to.y : to.y + to.height;
          const approachY = endY + (above ? -9 : 9);
          return (
            <g key={index}>
              <path d={`M ${startX} ${startY} V ${lane} H ${endX} V ${approachY}`} />
              {/* The head points along the final segment, into the edge it lands on. */}
              <path className="diagram-arrow" d={arrowHead(endX, endY, above ? 'down' : 'up')} />
              {edge.label && (
                <text
                  className="flow-edge-label"
                  {...fitLabel(edge.label, 14, 120)}
                  x={(startX + endX) / 2}
                  y={lane + (above ? -6 : 12)}
                  textAnchor="middle"
                >
                  {edge.label}
                </text>
              )}
            </g>
          );
        }

        /*
         * Vertical chart. Left/right alternates by edge rather than following geometry, because in a
         * single-column chart every target shares the same x: the first exit from a decision leaves
         * on the right labelled "yes", the second on the left labelled "no", as these read on paper.
         */
        const rightward = index % 2 === 0;
        const laneGap = flowNode.width / 2 + 14 + Math.floor(index / 2) * 14;
        const lane = 240 + (rightward ? laneGap : -laneGap);
        const startX = rightward ? from.x + from.width : from.x;
        const endX = rightward ? to.x + to.width : to.x;
        const startY = fromCentre.y;
        const endY = toCentre.y;
        // Enter the target's side, then step in far enough for the arrowhead to sit on the edge.
        const approachX = endX + (rightward ? 9 : -9);
        return (
          <g key={index}>
            <path d={`M ${startX} ${startY} H ${lane} V ${endY} H ${approachX}`} />
            <path className="diagram-arrow" d={arrowHead(endX, endY, rightward ? 'left' : 'right')} />
            {edge.label && (
              <text
                className="flow-edge-label"
                {...fitLabel(edge.label, 14, 120)}
                x={lane + (rightward ? 7 : -7)}
                y={(startY + endY) / 2 + 4}
                textAnchor={rightward ? 'start' : 'end'}
              >
                {edge.label}
              </text>
            )}
          </g>
        );
      })}
      {diagram.nodes.map(node => {
        const box = boxOf(node.id);
        const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const lines = nodeLines(node.label, node.shape === 'decision' ? 20 : 22);
        if (node.shape === 'decision') {
          const points = [
            `${centre.x},${box.y}`,
            `${box.x + box.width},${centre.y}`,
            `${centre.x},${box.y + box.height}`,
            `${box.x},${centre.y}`,
          ].join(' ');
          return (
            <g key={node.id}>
              <polygon className="flow-node flow-decision" points={points} />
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
            <rect className="flow-node" x={box.x} y={box.y} width={box.width} height={box.height} rx="10" />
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

/** A small open arrowhead pointing in `direction`, with its tip exactly at (x, y). */
function arrowHead(x: number, y: number, direction: 'up' | 'down' | 'left' | 'right'): string {
  const size = 7;
  const half = 4;
  switch (direction) {
    case 'down': return `M ${x - half} ${y - size * 1.4} L ${x} ${y} L ${x + half} ${y - size * 1.4}`;
    case 'up': return `M ${x - half} ${y + size * 1.4} L ${x} ${y} L ${x + half} ${y + size * 1.4}`;
    case 'left': return `M ${x + size * 1.4} ${y - half} L ${x} ${y} L ${x + size * 1.4} ${y + half}`;
    case 'right': return `M ${x - size * 1.4} ${y - half} L ${x} ${y} L ${x - size * 1.4} ${y + half}`;
  }
}

/**
 * Shown instead of a figure when a drawing is well-formed but geometrically impossible.
 *
 * The second line says *why* in the reader's numbers, rather than a flat "check the measurements":
 * a triangle whose sides break the triangle inequality can be named exactly.
 */
function Unavailable({ diagram }: { diagram: Drawing }) {
  const detail = impossibleReason(diagram);
  return (
    <>
      <text className="diagram-derived" x="240" y="150" textAnchor="middle">This figure can’t be drawn</text>
      {detail && <text className="diagram-derived" x="240" y="176" textAnchor="middle">{detail}</text>}
    </>
  );
}

/** A one-line explanation of why a figure has no valid shape, from its own numbers. */
function impossibleReason(diagram: Drawing): string | undefined {
  if (diagram.type === 'triangle') {
    const sides = [diagram.sides?.a, diagram.sides?.b, diagram.sides?.c].map(value => (isMeasurement(value) ? value : undefined));
    if (sides.every((value): value is number => value !== undefined)) {
      const sorted = [...sides].sort((x, y) => x - y);
      if (sorted[0] + sorted[1] <= sorted[2]) {
        return `${trim(sorted[0], 4)} + ${trim(sorted[1], 4)} is not longer than ${trim(sorted[2], 4)}`;
      }
    }
    const hypotenuseTooShort = (leg: number | undefined): boolean =>
      leg !== undefined && sides[2] !== undefined && leg >= sides[2];
    const claimsRight = diagram.right === true || diagram.angles?.C === 90;
    if (claimsRight && (hypotenuseTooShort(sides[0]) || hypotenuseTooShort(sides[1]))) {
      return 'the side marked as a hypotenuse is shorter than the other side';
    }
  }
  return undefined;
}
