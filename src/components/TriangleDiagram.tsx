import type { TriangleDiagram as Diagram } from '../../shared/diagrams';
import { fitLabel } from '../diagram-labels';
import { DiagramViewer } from './DiagramViewer';

/** App-owned geometry only. Model output is inserted exclusively as escaped text. */
export function TriangleDiagram({ diagram }: { diagram: Diagram }) {
  const description = `Right triangle: vertical leg a: ${diagram.a}; horizontal leg b: ${diagram.b}; hypotenuse c: ${diagram.c}. The angle between a and b is 90 degrees. Not to scale.`;
  const graphic = (
      <svg viewBox="0 0 480 310" role="img" aria-label={description}>
        <title>{description}</title>
        <path className="triangle-outline" d="M 180 40 L 180 245 L 340 245 Z" />
        <path className="triangle-angle" d="M 180 225 L 200 225 L 200 245" />
        <text {...fitLabel(diagram.a, 10, 140)} x="165" y="148" textAnchor="end">{diagram.a}</text>
        <text {...fitLabel(diagram.b, 12, 180)} x="260" y="280" textAnchor="middle">{diagram.b}</text>
        <text {...fitLabel(diagram.c, 12, 180)} x="275" y="135" textAnchor="start">{diagram.c}</text>
      </svg>
  );
  return (
    <figure className="triangle-diagram">
      {graphic}
      <DiagramViewer graphic={graphic} figureClass="triangle-diagram" caption={diagram.caption} note="Schematic · not to scale" />
      {diagram.caption && <figcaption>{diagram.caption}</figcaption>}
      <small>Schematic · not to scale</small>
    </figure>
  );
}
