import type { Drawing } from '../../shared/drawing';
import { fitLabel } from '../diagram-labels';
import { flowLabelLines, flowNode, flowNodeHeight, horizontalFlowchart } from './drawing-layout';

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
export function Flowchart({ diagram }: { diagram: Extract<Drawing, { type: 'flowchart' }> }) {
  const horizontal = horizontalFlowchart(diagram);
  const boxes = new Map<string, Box>();
  const columnCount = diagram.nodes.length;

  let nextY = 44;
  diagram.nodes.forEach((node, index) => {
    const height = flowNodeHeight(node);
    if (horizontal) {
      // Left to right: one row, sized to fit however many nodes there are.
      const step = (480 - 60) / Math.max(1, columnCount);
      const width = Math.min(flowNode.width, step - 12);
      boxes.set(node.id, { x: 30 + step * index + (step - width) / 2, y: 150 - height / 2, width, height });
    } else {
      boxes.set(node.id, { x: 240 - flowNode.width / 2, y: nextY, width: flowNode.width, height });
      nextY += Math.max(flowNode.height + flowNode.gap, height + 34);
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
        // Keep labels on the canvas even for the outermost routing lanes.
        const labelAnchor = rightward ? (lane > 400 ? 'end' : 'start') : (lane < 80 ? 'start' : 'end');
        return (
          <g key={index}>
            <path d={`M ${startX} ${startY} H ${lane} V ${endY} H ${approachX}`} />
            <path className="diagram-arrow" d={arrowHead(endX, endY, rightward ? 'left' : 'right')} />
            {edge.label && (
              <text
                className="flow-edge-label"
                {...fitLabel(edge.label, 14, 120)}
                x={lane + (labelAnchor === 'start' ? 7 : -7)}
                y={(startY + endY) / 2 + 4}
                textAnchor={labelAnchor}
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
        const lines = flowLabelLines(node);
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
                  <tspan key={i} x={centre.x} y={centre.y + (i - (lines.length - 1) / 2) * 16 + 4}>{line}</tspan>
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
                <tspan key={i} x={centre.x} y={centre.y + (i - (lines.length - 1) / 2) * 16 + 4}>{line}</tspan>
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

