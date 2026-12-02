import type { TriangleDiagram as Diagram } from '../../shared/diagrams';

/** App-owned geometry only. Model output is inserted exclusively as escaped text. */
export function TriangleDiagram({ diagram }: { diagram: Diagram }) {
  const description = `Right triangle: vertical leg a: ${diagram.a}; horizontal leg b: ${diagram.b}; hypotenuse c: ${diagram.c}. The angle between a and b is 90 degrees. Not to scale.`;
  return (
    <figure className="triangle-diagram">
      <svg viewBox="0 0 480 310" role="img" aria-label={description}>
        <title>{description}</title>
        <path className="triangle-outline" d="M 180 40 L 180 245 L 340 245 Z" />
        <path className="triangle-angle" d="M 180 225 L 200 225 L 200 245" />
        <text x="165" y="148" textAnchor="end">{diagram.a}</text>
        <text x="260" y="280" textAnchor="middle">{diagram.b}</text>
        <text x="275" y="135" textAnchor="start">{diagram.c}</text>
      </svg>
      {diagram.caption && <figcaption>{diagram.caption}</figcaption>}
      <small>Schematic · not to scale</small>
    </figure>
  );
}
