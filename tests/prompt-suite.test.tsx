import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { drawingKind, withDiagramGuidance } from '../electron/diagram-guidance';
import { parseDrawing, type DiagramKind } from '../shared/drawing';
import { defaultPrompt } from '../shared/protocol';
import { Markdown } from '../src/Markdown';

const render = (value: unknown) => renderToStaticMarkup(<Markdown text={'```agila-diagram\n' + JSON.stringify(value) + '\n```'} />);
const prompts: [string, DiagramKind][] = [
  ['Draw a circle centered at (2, -3) with a radius of 5. Label the center and the points where it intersects the y-axis.', 'coordinate-circle'],
  ['Graph a triangle with vertices at A(0,0), B(6,0), and C(3,4). Inscribe a circle inside it and shade the area outside the circle but inside the triangle.', 'triangle-incircle'],
  ['Illustrate the Pythagorean theorem visually using a right triangle with legs of length 3 and 4, showing the squares built on each side.', 'right-triangle-squares'],
  ['Draw a 2D coordinate cross-section of a cylinder with a radius of 4 and height of 10 sliced diagonally from top-left to bottom-right.', 'cylinder-section'],
  ["Plot f(x) = x^2 - 4x + 3 and its derivative f'(x) on the same graph from x = -1 to x = 5. Shade the area between f(x) and the x-axis from x = 1 to x = 3, and mark the local minimum.", 'plot'],
  ['Graph the rational function y = (x^2 - 1)/(x - 2) from x = -5 to x = 8. Include dashed lines for any vertical or slant asymptotes and mark the x- and y-intercepts.', 'plot'],
  ['Plot a piecewise function where f(x) = -x for x < 0, f(x) = 2 for 0 <= x < 3, and f(x) = x - 1 for x >= 3. Clearly show open and closed circles at the boundary points.', 'plot'],
  ['Create a grouped bar chart comparing the monthly revenue of Product A ($12K, $15K, $18K, $22K) and Product B ($10K, $16K, $14K, $25K) across Q1, Q2, Q3, and Q4.', 'bar-chart'],
  ['Create a flowchart for a user password reset process. Include steps for entering an email, checking if the account exists, sending a reset link, and looping back if the verification code is expired.', 'flowchart'],
  ['Build a flowchart for an e-commerce checkout system. Branch based on whether the user is logged in, whether their payment succeeds or fails, and whether the item is in stock or backordered.', 'flowchart'],
  ['Draw a flowchart showing how a binary search algorithm finds a target number in a sorted array, including the base case where the number is not found.', 'flowchart'],
  ["Map out the lifecycle of a customer support ticket from 'New' to 'Assigned', 'In Progress', 'Pending Customer Reply' (which can loop back to 'In Progress'), and finally 'Resolved' or 'Closed'.", 'flowchart'],
];

describe('user-provided diagram acceptance suite', () => {
  it.each(prompts)('selects %s', (text, kind) => {
    expect(drawingKind([{ role: 'user', content: text }])).toBe(kind);
    expect(withDiagramGuidance(defaultPrompt, [{ role: 'user', content: text }])).toContain(`"type":"${kind}"`);
  });

  it('computes the incircle tangent to each side and shades the triangle minus the circle', () => {
    const diagram = { type: 'triangle-incircle', vertices: [[0, 0], [6, 0], [3, 4]], labels: ['A', 'B', 'C'], shade: true };
    expect(parseDrawing(JSON.stringify(diagram))).toEqual(diagram);
    const html = render(diagram);
    expect(html).toContain('Inradius ≈ 1.5 · incenter ≈ (3, 1.5)');
    expect(html).toContain('class="inscribed-shade"');
    expect(html).toContain('fill-rule="evenodd"');
    expect(html).toContain('A (0, 0)');
    expect(html).toContain('C (3, 4)');
    const circle = /class="triangle-incircle" cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/.exec(html)!;
    expect(circle).not.toBeNull();
    expect(Number(circle[3])).toBeGreaterThan(0);
    expect(render({ ...diagram, shade: false })).not.toContain('class="inscribed-shade"');
  });

  it('renders the requested cylinder axial view with 8 by 10 dimensions and correct diagonal', () => {
    const html = render({ type: 'cylinder-section', radius: 4, height: 10 });
    expect(html).toContain('Diameter = 8');
    expect(html).toContain('Height = 10');
    expect(html).toContain('(0, 10)');
    expect(html).toContain('(8, 0)');
    expect(html).toContain('class="cylinder-diagonal"');
    expect(html).toContain('axial side view');
  });

  it('renders a zero-based grouped bar chart with all quarterly values', () => {
    const chart = { type: 'bar-chart', categories: ['Q1', 'Q2', 'Q3', 'Q4'], series: [{ label: 'Product A', values: [12, 15, 18, 22] }, { label: 'Product B', values: [10, 16, 14, 25] }], yLabel: 'Revenue ($K)' };
    expect(parseDrawing(JSON.stringify(chart))).toEqual(chart);
    const html = render(chart);
    expect(html.match(/class="chart-bar chart-bar-[01]"/g)).toHaveLength(10);
    expect(html).toContain('Product B, Q4: 25');
    expect(html).toContain('Product A, Q1: 12');
    expect(html).toContain('axis starts at zero');
    expect(html).toContain('Revenue ($K)');
  });

  it('shades only the specified interval to the x-axis and verifies the minimum', () => {
    const diagram = { type: 'plot', xRange: [-1, 5], curves: [{ expression: 'x^2-4*x+3', label: 'f(x)' }, { expression: '2*x-4', label: "f'(x)" }], shadeToAxis: { curve: 0, from: 1, to: 3 }, extrema: [{ curve: 0, x: 2, kind: 'minimum' }] };
    expect(parseDrawing(JSON.stringify(diagram))).toEqual(diagram);
    const html = render(diagram);
    expect(html).toContain('class="plot-region"');
    expect(html).toContain('Local minimum ≈ (2, -1)');
    expect(html).toContain('minimum ≈ (2, -1)');
    expect(html).not.toContain('could not be verified');
    expect(render({ ...diagram, extrema: [{ curve: 0, x: 1.5, kind: 'minimum' }] })).toContain('Some extrema could not be verified');
    expect(render({ ...diagram, curves: [{ expression: '1/(x-2)' }], extrema: [] })).toContain('Could not safely shade');
  });

  it('plots piece domains and distinguishes open and closed boundary points', () => {
    const diagram = { type: 'plot', xRange: [-4, 6], curves: [
      { expression: '-x', to: 0, toClosed: false },
      { expression: '2', from: 0, to: 3, fromClosed: true, toClosed: false },
      { expression: 'x-1', from: 3, fromClosed: true },
    ] };
    expect(parseDrawing(JSON.stringify(diagram))).toEqual(diagram);
    const html = render(diagram);
    expect(html.match(/class="plot-endpoint-open"/g)).toHaveLength(2);
    expect(html.match(/class="plot-endpoint-closed"/g)).toHaveLength(2);
    expect(html).toContain('Open endpoint (0, 0)');
    expect(html).toContain('Closed endpoint (0, 2)');
    expect(html).toContain('Open endpoint (3, 2)');
    expect(html).toContain('Closed endpoint (3, 2)');
  });

  it('renders each flowchart scenario with its decision branches and return loop', () => {
    const scenarios = [
      { nodes: [
        { id: 'email', label: 'Enter email' }, { id: 'account', label: 'Account exists?', shape: 'decision' },
        { id: 'link', label: 'Send reset link' }, { id: 'code', label: 'Enter verification code' },
        { id: 'expired', label: 'Code expired?', shape: 'decision' }, { id: 'reset', label: 'Reset password' }, { id: 'notfound', label: 'Account not found' },
      ], edges: [{ from: 'email', to: 'account' }, { from: 'account', to: 'link', label: 'yes' }, { from: 'account', to: 'notfound', label: 'no' }, { from: 'link', to: 'code' }, { from: 'code', to: 'expired' }, { from: 'expired', to: 'link', label: 'yes' }, { from: 'expired', to: 'reset', label: 'no' }] },
      { nodes: [
        { id: 'login', label: 'Logged in?', shape: 'decision' }, { id: 'signin', label: 'Sign in' },
        { id: 'stock', label: 'In stock?', shape: 'decision' }, { id: 'back', label: 'Backordered' },
        { id: 'pay', label: 'Submit payment' }, { id: 'success', label: 'Payment succeeds?', shape: 'decision' }, { id: 'done', label: 'Order confirmed' }, { id: 'fail', label: 'Payment failed' },
      ], edges: [{ from: 'login', to: 'stock', label: 'yes' }, { from: 'login', to: 'signin', label: 'no' }, { from: 'signin', to: 'stock' }, { from: 'stock', to: 'pay', label: 'yes' }, { from: 'stock', to: 'back', label: 'no' }, { from: 'pay', to: 'success' }, { from: 'success', to: 'done', label: 'yes' }, { from: 'success', to: 'fail', label: 'no' }] },
      { nodes: [
        { id: 'init', label: 'Set low and high' }, { id: 'bounds', label: 'Low <= high?', shape: 'decision' },
        { id: 'mid', label: 'Compute midpoint' }, { id: 'equal', label: 'Target equals midpoint?', shape: 'decision' },
        { id: 'found', label: 'Found' }, { id: 'compare', label: 'Target smaller?', shape: 'decision' }, { id: 'low', label: 'Raise low' }, { id: 'high', label: 'Lower high' }, { id: 'missing', label: 'Not found' },
      ], edges: [{ from: 'init', to: 'bounds' }, { from: 'bounds', to: 'mid', label: 'yes' }, { from: 'bounds', to: 'missing', label: 'no' }, { from: 'mid', to: 'equal' }, { from: 'equal', to: 'found', label: 'yes' }, { from: 'equal', to: 'compare', label: 'no' }, { from: 'compare', to: 'high', label: 'yes' }, { from: 'compare', to: 'low', label: 'no' }, { from: 'high', to: 'bounds' }, { from: 'low', to: 'bounds' }] },
      { nodes: [{ id: 'new', label: 'New' }, { id: 'assigned', label: 'Assigned' }, { id: 'progress', label: 'In Progress' }, { id: 'pending', label: 'Pending Customer Reply' }, { id: 'resolved', label: 'Resolved' }, { id: 'closed', label: 'Closed' }],
        edges: [{ from: 'new', to: 'assigned' }, { from: 'assigned', to: 'progress' }, { from: 'progress', to: 'pending' }, { from: 'pending', to: 'progress' }, { from: 'progress', to: 'resolved' }, { from: 'resolved', to: 'closed' }] },
    ];
    for (const item of scenarios) {
      const diagram = { type: 'flowchart', ...item };
      expect(parseDrawing(JSON.stringify(diagram))).toBeDefined();
      const html = render(diagram);
      expect(html).not.toContain('<pre>');
      expect(html.match(/class="diagram-arrow"/g)).toHaveLength(item.edges.length);
      for (const edge of item.edges) expect(html).toContain(`${edge.from} to ${edge.to}`);
    }
  });

  it.each([
    { type: 'triangle-incircle', vertices: [[0, 0], [1, 1], [2, 2]] },
    { type: 'triangle-incircle', vertices: [[0, 0], [6, 0], [3, 4]], shade: 'yes' },
    { type: 'cylinder-section', radius: 0, height: 10 },
    { type: 'bar-chart', categories: ['Q1'], series: [{ label: 'A', values: [1, 2] }] },
    { type: 'bar-chart', categories: ['Q1'], series: [{ label: 'A', values: [-1] }] },
    { type: 'plot', xRange: [0, 5], curves: [{ expression: 'x', to: 2, toClosed: 'true' }] },
  ])('rejects invalid input %#', value => expect(parseDrawing(JSON.stringify(value))).toBeUndefined());
});
