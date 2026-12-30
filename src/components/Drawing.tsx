import type { CSSProperties } from 'react';
import type { Drawing } from '../../shared/drawing';
import { fitLabel } from '../diagram-labels';
import { isMeasurement, placeWithScale, sideText, trim, triangleMesh, unitsScale } from '../diagram-geometry';
import { Flowchart } from './Flowchart';
import { SequenceDiagramView, SolidDiagram, StructuredDiagram } from './AdvancedDiagrams';
import { sequenceHeight, sequenceWidth, solidHeight } from './advanced-layout';
import { Plot } from './Plot';
import { Polygon } from './Polygon';
import { CoordinateCircle } from './CoordinateCircle';
import { Geometry } from './Geometry';
import { DiagramViewer } from './DiagramViewer';
import { PolygonReflection, LineChart } from './ComparisonDiagrams';
import { TriangleIncircle, CylinderSection, BarChart, PieChart } from './ExtendedDiagrams';
import { InscribedSquare } from './InscribedSquare';
import { RightTriangleSquares } from './RightTriangleSquares';
import { flowchartLayout, horizontalFlowchart, plotHeight, structuredLayout } from './drawing-layout';
import { plotFrame, plotWindow } from './plot-layout';
import { CurvePlot } from './CurvePlot';
import { NumberLine } from './NumberLine';
import { InequalityGraph } from './InequalityGraph';
import { barChartHeight, curvePlotHeight, inequalityGraphHeight, numberLineHeight, pieChartHeight } from './math-layout';

/** All geometry is computed by the app. Text is escaped by React; no model markup is used. */
export function Drawing({ diagram, estimatedAsymptotes = false, warning, showTriangleAngles = false }: { diagram: Drawing; estimatedAsymptotes?: boolean; warning?: string; showTriangleAngles?: boolean }) {
  const flowLayout = diagram.type === 'flowchart' ? flowchartLayout(diagram) : undefined;
  const structured = diagram.type === 'mind-map' || diagram.type === 'state-machine' ? structuredLayout(diagram) : undefined;
  const layout = flowLayout ?? structured;
  const height = layout ? layout.height
    : diagram.type === 'sequence-diagram' ? sequenceHeight(diagram)
    : diagram.type === 'solid' ? solidHeight(diagram)
    : diagram.type === 'plot' ? plotHeight(diagram)
    : diagram.type === 'curve-plot' ? curvePlotHeight(diagram)
    : diagram.type === 'number-line' ? numberLineHeight
    : diagram.type === 'inequality-graph' ? inequalityGraphHeight(diagram)
    : diagram.type === 'bar-chart' ? barChartHeight(diagram)
    : diagram.type === 'line-chart' ? Math.max(340, 320 + diagram.series.length * 19)
    : diagram.type === 'pie-chart' ? pieChartHeight(diagram)
    : diagram.type === 'circle' ? circleHeight(diagram)
    : diagram.type === 'triangle' ? triangleHeight(diagram)
    : diagram.type === 'rectangle' ? rectangleHeight(diagram)
    : 330;
  const description = describe(diagram);
  const sequence = diagram.type === 'sequence-diagram' ? diagram : undefined;
  const canvasWidth = layout?.width ?? (sequence ? sequenceWidth(sequence) : 480);
  const scrollable = !!layout || !!sequence;
  const graphic = (
      <div style={scrollable ? { '--diagram-natural-width': `${canvasWidth}px` } as CSSProperties : undefined} className={scrollable ? "flowchart-viewport" : undefined} role={scrollable ? "region" : undefined} aria-label={scrollable ? "Scrollable diagram" : undefined} tabIndex={scrollable ? 0 : undefined}><svg style={scrollable ? { width: canvasWidth, maxWidth: 'none' } : undefined} viewBox={`0 0 ${canvasWidth} ${height}`} role="img" aria-label={description}>
        <title>{description}</title>
        {diagram.type === 'geometry' && <Geometry diagram={diagram} showTriangleAngles={showTriangleAngles} />}
        {diagram.type === 'triangle' && <Triangle diagram={diagram} />}
        {diagram.type === 'right-triangle-squares' && <RightTriangleSquares diagram={diagram} />}
        {diagram.type === 'circle' && <Circle diagram={diagram} />}
        {diagram.type === 'coordinate-circle' && <CoordinateCircle diagram={diagram} />}
        {diagram.type === 'inscribed-square' && <InscribedSquare diagram={diagram} />}
        {diagram.type === 'rectangle' && <Rectangle diagram={diagram} />}
        {diagram.type === 'plot' && <Plot diagram={diagram} />}
        {diagram.type === 'curve-plot' && <CurvePlot diagram={diagram} />}
        {diagram.type === 'number-line' && <NumberLine diagram={diagram} />}
        {diagram.type === 'inequality-graph' && <InequalityGraph diagram={diagram} />}
        {diagram.type === 'polygon' && <Polygon diagram={diagram} />}
        {diagram.type === 'polygon-reflection' && <PolygonReflection diagram={diagram} />}
        {diagram.type === 'line-chart' && <LineChart diagram={diagram} />}
        {diagram.type === 'triangle-incircle' && <TriangleIncircle diagram={diagram} />}
        {diagram.type === 'cylinder-section' && <CylinderSection diagram={diagram} />}
        {diagram.type === 'bar-chart' && <BarChart diagram={diagram} />}
        {diagram.type === 'pie-chart' && <PieChart diagram={diagram} />}
        {flowLayout && <Flowchart layout={flowLayout} />}
        {(diagram.type === 'mind-map' || diagram.type === 'state-machine') && <StructuredDiagram diagram={diagram} />}
        {sequence && <SequenceDiagramView diagram={sequence} />}
        {diagram.type === 'solid' && <SolidDiagram diagram={diagram} />}
      </svg></div>
  );
  const note = scaleNote(diagram) + (estimatedAsymptotes && diagram.type === 'plot' ? ' · detected asymptotes may be incomplete' : '');
  return (
    <figure className="app-diagram">
      {graphic}
      <DiagramViewer graphic={graphic} figureClass="app-diagram" caption={diagram.caption} note={note} warning={warning} />
      {diagram.caption && <figcaption>{diagram.caption}</figcaption>}
      {warning && <p className="circle-answer-warning" role="status">{warning}</p>}
      <small>{note}</small>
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
  if (width === undefined && height === undefined && area !== undefined && perimeter !== undefined && perimeter * perimeter < 16 * area) {
    return 'the perimeter is too short for a rectangle with this area';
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
    case 'right-triangle-squares': return 'Squares on the sides · proportions to scale';
    case 'inscribed-square': return 'Square inscribed in circle · proportions to scale';
    case 'geometry': return 'Equal axis scale · coordinate geometry';
    case 'polygon-reflection': return 'Equal axis scale · reflected coordinates computed';
    case 'line-chart': return 'Connected data points · zero baseline · signed values supported';
    case 'triangle-incircle': return 'Equal axis scale · incenter computed from vertices';
    case 'cylinder-section': return 'Axial side view · proportions to scale';
    case 'bar-chart': return `${diagram.stacked ? 'Stacked' : 'Grouped'} ${diagram.orientation === 'horizontal' ? 'horizontal' : 'vertical'} values · zero baseline · signed values supported`;
    case 'coordinate-circle': return 'Equal axis scale · intersections rounded';
    case 'polygon': return 'Vertices drawn to scale';
    case 'plot': {
      const content = (diagram.curves ?? []).some(curve => 'expression' in curve) ? 'Exact curve' : 'Sampled points';
      return content + (plotFrame(plotWindow(diagram)).equalScale ? ' · equal axis scale' : ' · axes scaled independently')
        + (diagram.showIntersections || diagram.shadeBetween || diagram.shadeToAxis || diagram.extrema?.length ? ' · intersections and regions estimated numerically' : '')
        + (diagram.showIntercepts || diagram.asymptotes?.length || diagram.holes?.length ? ' · annotations checked numerically' : '');
    }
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
      const problem = rectangleProblem(diagram);
      if (problem) return `Check these measurements: ${problem}`;
      return rectangleSize(diagram) ? 'Drawn to scale from the given measurements' : 'Schematic · not to scale';
    }
    case 'pie-chart': return diagram.donut ? 'Donut chart · percentages computed from slice values' : 'Pie chart · percentages computed from slice values';
    case 'number-line': return 'Number line · interval endpoints and solution points';
    case 'inequality-graph': return 'Linear inequalities · feasible region clipped to the viewport';
    case 'curve-plot': return diagram.mode === 'implicit' ? 'Implicit curve · numerical contour approximation' : diagram.mode === 'polar' ? 'Polar curve · sampled from the closed expression grammar' : 'Parametric curve · sampled from the closed expression grammar';
    case 'flowchart': return diagram.direction === 'right' && !horizontalFlowchart(diagram) ? 'Vertical layout for readability' : 'Flowchart';
    case 'mind-map': return 'Hierarchical mind map / tree · app-computed layout';
    case 'state-machine': return 'State machine · initial and final notation · guarded transitions';
    case 'sequence-diagram': return 'UML sequence diagram · lifelines and messages';
    case 'solid': {
      if (diagram.view === 'net') {
        if (diagram.shape === 'sphere') return 'Sphere · no planar net';
        if (diagram.shape === 'prism') return 'Flat prism net · uniform scale within net · fitted to canvas';
        if (diagram.shape === 'pyramid') return 'Flat pyramid net · schematic · not to scale';
        return 'Flat cone net · schematic · not to scale';
      }
      return diagram.crossSection
        ? 'Projected 3D solid · schematic projection with section plane · not to scale'
        : 'Projected 3D solid · schematic projection · not to scale';
    }
  }
}

function describe(d: Drawing): string {
  switch (d.type) {
    case 'geometry': return `Coordinate geometry: ${d.polygons?.length ?? 0} polygons, ${d.segments?.length ?? 0} segments, ${d.circles?.length ?? 0} circles, and ${d.points?.length ?? 0} points.`;
    case 'triangle': {
      const mesh = triangleMesh(d);
      if (!mesh) return 'Triangle. Not to scale.';
      const { A, B, C } = mesh.angles;
      return `Triangle drawn to scale. Side a: ${mesh.labels.a}; side b: ${mesh.labels.b}; side c: ${mesh.labels.c}.`
        + ` Angles: A ${trim(A)}°, B ${trim(B)}°, C ${trim(C)}°.`
        + (mesh.right ? ' One angle is a right angle.' : '');
    }
    case 'right-triangle-squares': return `Right triangle with legs ${trim(d.a)} and ${trim(d.b)}${d.c === undefined ? ', hypotenuse unknown' : ` and hypotenuse ${trim(d.c)}`}. Squares are attached outside all three sides.`;
    case 'polygon-reflection': return `Polygon reflected across ${d.reflectionLine}. Original vertices: ${d.polygon.map(p => `(${p.join(', ')})`).join(', ')}.`;
    case 'line-chart': return `Line chart: ${d.categories.join(', ')}. ${d.series.map(series => `${series.label}: ${series.values.join(', ')}`).join('; ')}.${d.highlightCategory ? ` Highlighted: ${d.highlightCategory}.` : ''} ${d.yLabel ?? ''}`;
    case 'triangle-incircle': return `Triangle with vertices ${d.vertices.map(p => `(${p.join(', ')})`).join(', ')} and its incircle.${d.shade ? ' The region inside the triangle and outside the circle is shaded.' : ''}`;
    case 'cylinder-section': return `Axial cross-section of cylinder, radius ${d.radius}, height ${d.height}, with a diagonal from top left to bottom right.`;
    case 'bar-chart': return `${d.stacked ? 'Stacked' : 'Grouped'} ${d.orientation === 'horizontal' ? 'horizontal' : 'vertical'} bar chart: ${d.categories.join(', ')}. ${d.series.map(series => `${series.label}: ${series.values.join(', ')}`).join('; ')}. ${d.yLabel ?? ''}`;
    case 'coordinate-circle': return `Circle centered at (${d.center.join(', ')}) with radius ${d.radius} on coordinate axes.`;
    case 'inscribed-square': return `Square inscribed in a circle${d.radius !== undefined ? ` of radius ${sideText(d.radius)}` : ''}${d.center ? ` centered at (${d.center.join(', ')})` : ''}.`
      + (d.shade ? ' The region inside the circle and outside the square is shaded.' : '');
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
    case 'polygon': return `Polygon. Vertices: ${d.vertices.map(([x, y], i) => `${d.labels?.[i] ?? `Vertex ${i + 1}`}: (${x}, ${y})`).join('; ')}.`;
    case 'pie-chart': return `${d.donut ? 'Donut' : 'Pie'} chart: ${d.slices.map(slice => `${slice.label}: ${slice.value}`).join(', ')}.`;
    case 'number-line': return `Number line${d.range ? ` from ${d.range[0]} to ${d.range[1]}` : ''}. ${(d.intervals ?? []).map(interval => `${interval.from ?? '-∞'} to ${interval.to ?? '∞'}${interval.label ? ` (${interval.label})` : ''}`).join('; ')}${(d.points ?? []).length ? `; points: ${d.points!.join(', ')}` : ''}.`;
    case 'inequality-graph': return `Inequality graph: ${d.inequalities.map(item => `${item.left} ${item.op} ${item.right}`).join('; ')}.`;
    case 'curve-plot': return d.mode === 'parametric' ? `Parametric curves: ${d.curves.map(curve => `x = ${curve.x}, y = ${curve.y}`).join('; ')}.` : d.mode === 'polar' ? `Polar curves: ${d.curves.map(curve => `r = ${curve.expression}`).join('; ')}.` : `Implicit curves: ${d.curves.map(curve => `${curve.expression} = 0`).join('; ')}.`;
    case 'flowchart': return `Flowchart. Nodes: ${d.nodes.map(n => `${n.label}${n.shape === 'decision' ? ' (decision)' : ''}`).join('; ')}.`
      + ` Arrows: ${d.edges.map(e => `${e.from} to ${e.to}${e.label ? ': ' + e.label : ''}`).join('; ')}.`;
    case 'mind-map': return `Mind map or tree. Nodes: ${d.nodes.map(node => node.label).join('; ')}.`;
    case 'state-machine': return `State machine. Initial state: ${d.initial}. States: ${d.states.map(state => state.label).join('; ')}. Transitions: ${d.transitions.map(transition => `${transition.from} to ${transition.to}`).join('; ')}.`;
    case 'sequence-diagram': return `UML sequence diagram. Participants: ${d.participants.map(participant => participant.label).join('; ')}. Messages: ${d.messages.map(message => `${message.from} to ${message.to}${message.label ? ': ' + message.label : ''}`).join('; ')}.`;
    case 'solid': {
      const shape = d.shape === 'prism'
        ? d.sides === undefined ? 'rectangular prism' : `${d.sides}-sided prism`
        : d.shape === 'pyramid'
          ? d.sides === undefined ? 'pyramid' : `${d.sides}-sided pyramid`
          : d.shape;
      const label = d.label?.trim();
      const subject = label
        ? label.toLowerCase().includes(d.shape) ? label : `${label} (${shape})`
        : shape;
      const dimensions = d.shape === 'cone'
        ? `radius ${trim(d.radius ?? 3)}, height ${trim(d.height ?? 6)}`
        : d.shape === 'sphere'
          ? `radius ${trim(d.radius ?? 3)}`
          : `width ${trim(d.width ?? 4)}, height ${trim(d.height ?? 6)}, depth ${trim(d.depth ?? 3)}`;
      const view = d.view === 'net'
        ? d.shape === 'sphere' ? 'no planar net' : 'flat net'
        : 'projected 3D view';
      const section = d.view !== 'net' && d.crossSection
        ? ` with a ${d.crossSection} schematic section plane at ${trim(d.at ?? 0.5)} of the height`
        : '';
      const scale = d.view === 'net'
        ? d.shape === 'sphere' ? '' : d.shape === 'prism' ? ' Uniform scale within the net.' : ' Schematic net, not to scale.'
        : ' Schematic projection, not to scale.';
      return `${subject.charAt(0).toUpperCase()}${subject.slice(1)} — ${view}; ${dimensions}${section}.${scale}`;
    }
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
  if (area && perimeter) {
    const sum = perimeter / 2;
    const discriminant = sum * sum - 4 * area;
    if (discriminant < 0) return undefined;
    const width = (sum + Math.sqrt(discriminant)) / 2;
    return { width, height: area / width };
  }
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
