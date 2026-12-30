# Agila drawing catalog & gap analysis

What Agila can draw today, what a flexible math / geometry / diagram / chart / flowchart assistant
should be able to draw, and what is still missing. Based on the code in `shared/drawing.ts`,
`shared/geometry.ts`, `shared/expression.ts`, `electron/diagram-guidance.ts`, `src/Markdown.tsx`,
`src/components/Drawing.tsx`, and [docs/diagrams.md](diagrams.md).

---

## 1. How drawing works today

- **Markdown math:** `$…$` and `$$…$$` are typeset with KaTeX (`src/Markdown.tsx`, `trust: false`).
  GFM tables are supported. Inline LaTeX is display-only, not a drawing format.
- **Arithmetic tool:** `calculate` evaluates constant expressions locally through the same closed
  parser used by plots (`shared/expression.ts`); no `eval`.
- **Figures:** fenced `agila-diagram` JSON objects are validated against app-owned parsers and
  rendered as React-owned SVG (`src/components/Drawing.tsx`). The model supplies data only —
  never SVG, HTML, CSS, URLs, scripts, or paths. Each block is ≤ 12,000 characters; dangerous keys
  (`svg`, `href`, `style`, `on*`, `__proto__`, …) reject the block outright, and unknown harmless
  keys are ignored.
- **Routing / prompt size:** `defaultPrompt` contains no drawing schema. `electron/diagram-guidance.ts`
  picks the requested `DiagramKind`(s) from validated user turns (last 8, with topic inheritance for short
  continuations) and appends only those formats' compact instructions (plus `geometry` as an
  alternative for `plot`). `drawingKinds` handles explicit mixed-family requests; `drawingKind` remains
  the single-primary-kind compatibility API. **Settings → Diagrams** gates this: `request` (default), `auto`, `off`.
  "No diagrams" / "text only" always opts out. A turn asking for multiple families gets one schema per family.
- **Resilience & review:** incomplete streams show a placeholder; completed invalid fences show a
  validation reason plus copyable source. Recovery handles one stray letter before a closing fence,
  bounded `jsonrepair`, missing `type` inference for Cartesian geometry, unsupported polygon colors
  (dropped with notice), and graph-style `nodes`/`edges` geometry. Request-vs-figure checks warn
  about stated coordinates, triangle measurements, circle/rectangle contradictions, plot
  annotations, and flowchart decision branches. Every figure has **Expand diagram** with 50–300%
  zoom and local **Download SVG** / **Download PNG** actions; copy / Markdown export preserve the
  original structured text.

---

## 2. What Agila can draw right now (23 formats + 1 legacy)

| # | Type | What it draws | Key inputs & limits | Guidance trigger (simplified) |
|---|------|---------------|---------------------|-------------------------------|
| 1 | `triangle` | Triangle to scale from sides/angles, right-angle marker, computed interior angles, optional rotation; also legacy label-only sketch | `sides {a,b,c}` numbers or `"?"`, `angles {A,B,C}`, `right`, `orientation`, labels ≤16 | Triangle / Pythagorean / geometry topic |
| 2 | `right-triangle-squares` | Right triangle with squares on all three sides (Pythagorean theorem) | numeric legs `a`, `b`; optional hypotenuse `c` (must match Pythagoras within 0.5%) | Squares on the sides of a right triangle |
| 3 | `circle` | Circle to scale, radius line, derived measures printed below; contradiction check | one of `radius`, `diameter`, `circumference`, `area` as number or `"?"`; `radiusLabel` ≤24 | Circle in a geometry/measurement context |
| 4 | `coordinate-circle` | Circle on coordinate axes with computed center, cardinal points, x/y-axis intersections | `center [x,y]`, `radius` ≥0.001, `showXAxisIntersections`, `showYAxisIntersections`, `showCardinalPoints` | Circle with center coordinates/origin on axes |
| 5 | `rectangle` | Rectangle to scale (also solves a missing side or area/perimeter pair), derived values, contradiction check | `width`, `height`, `area`, `perimeter` as numbers or `"?"`; labels ≤24 | Rectangle / square (not "square root") |
| 6 | `polygon` | Polygon from ordered vertices on an equal-scale plane with vertex labels | 3–80 `[x,y]` pairs, labels ≤40, nonzero area | Polygon/vertices with coordinates |
| 7 | `polygon-reflection` | Original + reflected polygon with mirror line and reflected coordinates | 3–12 vertices, `reflectionLine` ∈ `x-axis`, `y-axis`, `y=x`, `y=-x`, labels ≤40 | Reflection across one of those four lines |
| 8 | `inscribed-square` | Square inscribed in a circle, optional shading of circle-minus-square | optional numeric/string `radius`, optional `center`, `shade` | Square inscribed in a circle |
| 9 | `triangle-incircle` | Triangle with computed incenter/inradius incircle, optional shading | 3 vertices, `labels`, `shade` | Circle inscribed in a triangle |
| 10 | `cylinder-section` | Axial side cross-section of a cylinder (rectangle with diagonal) | positive `radius`, `height` | Cylinder cross-section / slice |
| 11 | `geometry` | General Cartesian plane: polygons, segments, circles, points, standalone angles (rays + arc + computed degrees), optional viewport/grid/axes/literal colors, right-angle markers, computed interior angles of a single triangle, dashed lines, and bounded automatic constructions/transforms/unit circle | ≤12 polygons (3–80 vertices), ≤80 segments, ≤20 circles, ≤100 points, ≤80 angles; ≤8 constructions; labels ≤80; absolute value ≤10,000; also accepts `nodes`/`edges` graph-style input | Coordinate-based shapes, constructions, standalone angle requests ("draw a 40° angle") |
| 12 | `plot` | 2D function graph from expressions or sampled points, auto-fitted or fixed window, axes/ticks/grid/legend, piecewise endpoints, intersections, shading between curves or to the x-axis, extrema, intercepts, asymptotes, holes, asymptote estimation | 1–4 curves; expressions ≤200 chars with `+ - * / ^`, parentheses, `x`, `pi`, `e`, `tau`, implicit multiplication, `sin cos tan asin acos atan sinh cosh tanh sqrt cbrt abs exp ln log log10 log2 floor ceil`; `from`/`to` + `fromClosed`/`toClosed`; 2–80 points (1–80 with curves); `xRange`/`yRange`, `xLabel`/`yLabel` ≤16 displayed; annotation caps ≤8 | "plot/graph y = …", function/graph requests |
| 13 | `bar-chart` | Grouped, stacked, vertical or horizontal bars from a signed zero baseline; positive and negative stacks are separate | 1–8 categories (≤24), 1–4 series, finite signed values, `orientation`, `stacked`, `yLabel` ≤40 | Bar chart / bar graph, including horizontal and stacked requests |
| 14 | `line-chart` | Connected categorical series with optional highlighted category and signed values | 1–8 categories, 1–4 series, finite signed values, `yLabel`, `highlightCategory` | Line chart / line graph |
| 15 | `pie-chart` | Pie or donut wedges with app-computed angles and percentages | 1–12 labelled slices, finite nonnegative values, at least one positive, `donut` | Pie chart / donut chart |
| 16 | `number-line` | Number line with bounded/unbounded intervals, open/closed endpoints and isolated solutions | optional `range`, 1–8 intervals, 1–20 points | Number line / interval solution request |
| 17 | `inequality-graph` | Linear inequality boundaries and exact clipped feasible polygons; approximate nonlinear contours without shading | 1–6 `left`/`op`/`right` expressions in `x`,`y`, optional ranges/labels | Inequality / feasible-region request |
| 18 | `curve-plot` | Parametric `(x(t),y(t))`, polar `r=f(theta)`, and implicit `f(x,y)=0` contours | 1–4 curves; mode-specific expressions, optional parameter/viewport ranges and labels | Parametric, polar, or implicit curve request |
| 19 | `flowchart` | Directed graph with process, decision, terminator, I/O, database, subroutine and document shapes, swimlanes, labelled edges, Dagre layout, down or right direction, horizontal scroll | 1–24 nodes (unique id ≤16, label ≤240 accepted / ≤120 shown), 0–48 edges (label ≤16), self-loops; up to 8 lanes | Flowchart, lifecycle, generic "diagram of X" |
| 20 | `mind-map` | Mind map, concept map, organization/family chart, or hierarchical tree with app-computed Dagre layout | 1–24 nodes, 0–48 edges, optional root and down/right direction | Mind map / hierarchical tree request |
| 21 | `state-machine` | States with initial/final notation and labelled or guarded transitions | 1–24 states, existing initial ID, optional final ID, 0–48 transitions | Explicit state machine / statechart request |
| 22 | `sequence-diagram` | UML participant lifelines, synchronous/return messages, self-messages, optional note | 2–8 participants, 1–40 messages | UML sequence diagram request |
| 23 | `solid` | Projected prism, pyramid, cone, or sphere; polygonal variants, nets, and schematic section planes | Positive bounded dimensions, optional 3–8 sides, net/solid view and section plane | 3D solid / prism / pyramid / cone / sphere request |
| legacy | `agila-triangle` | Original label-only right-triangle schematic (kept for saved chats) | `a`, `b`, `c`, `caption` plain strings ≤16 | Deprecated; not emitted by current guidance |

`inscribed-square` is directional: it means a square inside a circle. A circle inside a square is routed as one `geometry` figure containing both shapes, rather than separate `circle` and `rectangle` figures.

**Also covered by recovery, not a format of its own:** a valid diagram inside a plain `json` fence
for an explicit visual request; a `y = …` curve reconstructed from the user's request when the model
returned only geometry points; coordinate-circle correction from the request; solved hypotenuse when
the user explicitly asks for the answer.

---

## 3. Full "should be able to draw" checklist

Legend: ✅ supported · ⚠️ partial / constrained · ❌ missing

### 3.1 Math, algebra & calculus

| Capability | Status | Notes / gap |
|---|---|---|
| Typeset inline & display math (fractions, roots, sums, matrices) | ✅ | KaTeX via `remark-math` / `rehype-katex`, untrusted TeX only |
| Exact local arithmetic for answers | ✅ | `calculate` tool, closed expression grammar |
| 2D Cartesian graphs of explicit `y = f(x)` | ✅ | Up to 4 expressions, piecewise pieces, auto-fit y-window |
| Scatter / sampled point plots | ✅ | 2–80 pairs; 1–80 when mixed with curves |
| Multiple curves with legend | ✅ | Matching labels/expressions grouped into one entry |
| Intersections & shaded area between two curves | ✅ | Numeric; requires exactly two expression curves |
| Area under a curve between bounds | ✅ | `shadeToAxis` on one expression curve |
| Intercepts, local extrema, vertical/linear asymptotes, holes | ✅ | Numeric verification; heuristic pole detection; annotations require one expression curve |
| Axis labels, fixed windows, equal-scale option | ✅ | Labels ≤16 displayed |
| **Inequalities & linear-programming regions** (`y > 2x + 1`, half-planes, feasible region) | ✅ linear / ⚠️ nonlinear | `inequality-graph` clips affine feasible polygons exactly in the viewport; nonlinear boundaries are approximate and are not shaded |
| **Parametric curves** `(x(t), y(t))`, **polar plots** `r = f(θ)` | ✅ | `curve-plot` samples the closed grammar with `t`/`theta`, bounded domains and endpoint markers |
| **Implicit relations & conics from equations** (`x² + y² = 25`, ellipses, hyperbolas) | ⚠️ | `curve-plot` draws numerical marching-squares contours; no symbolic implicit solver or guaranteed tangency detection |
| **Number lines / interval notation / inequality solution sets** | ✅ | `number-line` supports bounded/unbounded intervals, open/closed endpoints and isolated points |
| **Function transformations & families** (`f(x) = a(x-h)² + k` sliders) | ❌ | Static figures only; no parameter sweep or animation |
| **3D surfaces, contour plots, vector/slope fields** | ❌ | 2D only |
| **Statistical plots** (normal/binomial distribution curves, histogram, box plot, QQ plot) | ❌ | Plot expression grammar has no `min`, `max`, `round`, `mod`, `factorial`, `sec/csc/cot`, `atan2`, `sign`; no random variables |
| **Logarithmic / polar axes, inverted axes, tick customization, curve-side labels** | ❌ | Linear ticks only; labels in legend only |
| **Step functions and discontinuity conventions** | ⚠️ | Piecewise `from`/`to` + open/closed endpoints exist, but no automatic detection of integer steps or symbolic jumps |

### 3.2 Geometry & constructions

| Capability | Status | Notes / gap |
|---|---|---|
| Scaled triangles, right triangles, interior angles, rotation | ✅ | `triangle`, `right-triangle-squares` |
| Pythagoras squares-on-sides visual | ✅ | `right-triangle-squares` |
| Circle from any one measure + derived values + contradiction warnings | ✅ | `circle` |
| Circle on axes with intersections and cardinal points | ✅ | `coordinate-circle` |
| Rectangles, squares, area/perimeter solving | ✅ | `rectangle`, `inscribed-square` |
| Incircle / incenter computation | ✅ | `triangle-incircle` |
| Cylinder axial cross-section | ✅ | `cylinder-section` (one fixed orientation only) |
| Polygons from ordered coordinates, equal scale | ✅ | `polygon` |
| Reflection across x-axis, y-axis, y=x, y=-x | ✅ | `polygon-reflection` |
| General Cartesian primitives: polygons, segments, circles, points, angles, grid/axes, colors | ✅ | `geometry` |
| Right-angle markers & single-triangle interior angle computation | ✅ | Marker requires an unambiguous perpendicular pair |
| **Rotation, translation, dilation / similarity transforms** | ✅ | `geometry` constructions compute rotate/translate/dilate/similarity coordinates; fixed reflection types remain available |
| **Regular polygon / regular n-gon generator** | ✅ | `regular-polygon` construction supports 3–12 sides and optional rotation |
| **Derived triangle/quadrilateral features** (median, altitude, perpendicular bisector, angle bisector, centroid, orthocenter, circumcircle/circumcenter) | ⚠️ | Medians, perpendicular bisectors, and circumcircles/centers are computed; altitude, angle bisector, centroid, and orthocenter remain gaps |
| **Conic sections as geometric objects** (ellipse, parabola, hyperbola, foci, directrices) | ❌ | Only circles as primitives |
| **Arcs, sectors, annular regions, curved paths, arbitrary polygon sub-region shading** | ⚠️ | Arcs and sectors are constructed as app-owned primitives; annular regions, arbitrary curved paths, and sub-region shading remain gaps |
| **Arcs/angles in radians, unit circle with special angles** | ⚠️ | Unit-circle construction includes cardinal special-angle points; arbitrary radian labels and a full special-angle table remain gaps |
| **Tick marks for equal sides/angles, dimension arrows, parallel-line chevrons** | ❌ | Plain text labels only |
| **3D solids** (prism, pyramid, cone, sphere, nets, cross-sections other than the one cylinder) | ⚠️ | Basic projections, polygonal variants, nets, and schematic section planes are supported; CAD-exact solids and arbitrary oblique sections remain gaps |
| **Compass-and-straightedge construction steps / animated proofs** | ❌ | Static single figure |
| **Venn / Euler diagrams, set-operation visuals** | ❌ | No set-diagram type |

### 3.3 Charts & data visualization

| Capability | Status | Notes / gap |
|---|---|---|
| Grouped vertical bar charts | ✅ | 1–8 categories × 1–4 series, zero baseline, value labels, legend |
| Stacked bar/column charts | ✅ | `stacked:true`; positive and negative stacks grow separately from zero |
| Horizontal bar charts | ✅ | `orientation:"horizontal"` |
| Categorical line charts with optional highlight | ✅ | 1–8 categories × 1–4 series, including signed values |
| Numerical XY line/scatter plots | ✅ | `plot` with points or expressions |
| **Pie / donut charts** | ✅ | `pie-chart`, with computed angles and percentages |
| **100% stacked bars** | ❌ | Ordinary stacked bars exist; normalized 100% stacking is not implemented |
| **Negative values / diverging bars / signed axes in charts** | ✅ for bar/line charts | Signed bar and line values use a zero baseline; other chart families remain separate gaps |
| **Area charts / stacked area** | ❌ | Area shading in `plot` is curve-to-x-axis only |
| **Histograms & frequency polygons** | ❌ | No binned data support |
| **Box-and-whisker plots, stem-and-leaf** | ❌ | Missing |
| **Scatter plots with trend lines, bubble size, per-point labels** | ❌ | `plot` points are small unlabelled dots with tooltips only |
| **Dual y-axis / multiple scales** | ❌ | Single linear y-axis |
| **Pie-of-pie, funnel, waterfall, radar/spider, treemap, heatmap, Sankey** | ❌ | All missing |
| **Gantt charts / timelines / roadmaps** | ❌ | Missing |
| **Candlestick / OHLC / financial charts** | ❌ | Missing |
| **Custom axis formatting (currency, %, dates), rotatable category labels, font/color control, direct data-table coupling** | ❌ | `yLabel` and category strings only; theme-owned colors |

### 3.4 Diagrams, flowcharts & structured visuals

| Capability | Status | Notes / gap |
|---|---|---|
| Process / decision flowcharts with labelled arrows | ✅ | Dagre layout, down or right, 1–24 nodes, 0–48 edges, self-loops, horizontal scroll |
| "Diagram of X" generic fallback | ✅ | Routes to flowchart schema when no other topic matches |
| **Start/end terminators, I/O parallelograms, database cylinders, subroutine/predefined-process shapes, document shapes** | ✅ | Dedicated app-owned SVG notation and common aliases |
| **Swimlanes, partitions, nested subgraphs / grouped boxes** | ⚠️ | Up to eight flat swimlane clusters; nested subgraphs remain gaps |
| **Graph edges with bend points, edge styles (dashed/conditional), port-side control** | ❌ | Dagre-computed routes only; docs note complex graphs can overlap |
| **Larger graphs** (>10 nodes / >16 edges) | ✅ | Up to 24 nodes and 48 edges; no automatic decomposition into sub-diagrams |
| **UML sequence diagrams** (lifelines, actors, messages, alt/loop fragments) | ⚠️ | Lifelines, messages, returns, self-messages, and notes; alt/loop combined fragments remain gaps |
| **UML class / object / component / package diagrams** | ❌ | Missing |
| **State machine / statechart notation** (rounded states, initial/final markers, guarded transitions) | ✅ | Dedicated schema and renderer; complex hierarchical statecharts remain gaps |
| **Entity–relationship diagrams (ERD), crow's-foot notation** | ❌ | Missing |
| **Mind maps, concept maps, org charts, family trees, hierarchical tree layouts** | ✅ | Dedicated mind-map schema with app-computed hierarchical layout |
| **Network / system architecture / cloud topology diagrams** | ❌ | Missing |
| **Circuit / logic-gate diagrams** | ❌ | Missing |
| **Data-flow diagrams (DFD), BPMN, petri nets** | ❌ | Missing |
| **Decision trees & flowcharts from tabular/data input** | ⚠️ | Only hand-authored `nodes`/`edges`; no automatic derivation from data |
| **Logic verification of flowchart correctness** | ⚠️ | Structural checks and a login-lockout heuristic only; docs explicitly say model logic is not verified |

### 3.5 Cross-cutting flexibility & UX

| Capability | Status | Notes / gap |
|---|---|---|
| On-demand figures with no schema in the permanent system prompt | ✅ | One or more compact formats appended only for the relevant request |
| Diagram modes (On request / Automatic / Off) and text-only opt-out | ✅ | `Settings → Diagrams` |
| Error tolerance (jsonrepair, fence typo, type inference, color sanitization, node/edge conversion) | ✅ | Completed fences only, revalidated against strict parsers |
| Consistency warnings against the user's stated numbers | ✅ | Geometry points, triangles, circles, rectangles, plot annotations, flowcharts |
| Expand + zoom viewer, copy / Markdown export of source | ✅ | Source preserved; local SVG and PNG downloads also available |
| **Mermaid / DOT / TikZ / ASCII-art / SVG input from the model** | ❌ | By security design: data-only JSON protocol, no markup or executable drawing code |
| **Multiple drawing families in one turn** (e.g. a bar chart + a flowchart + a geometry figure) | ✅ | `drawingKinds` selects each explicitly requested family and guidance requests separate fences |
| **Composite figures / subplots / multi-panel layouts** | ❌ | Separate fences are preserved, but there is still one SVG figure per fence and no true multi-panel layout |
| **General-purpose visual intent routing** | ⚠️ | Regex heuristics cover the 23 formats; unrecognized requests such as Venn diagrams still need explicit support |
| **Image generation / freehand illustration / portraits** | ❌ | Explicitly out of scope; vision-capable models can *read* attachments, not produce pictures |
| **Interactive / editable diagrams** (click to move nodes, edit numbers, regenerate just the figure, slider parameters) | ❌ | Figures are static read-only SVG; continuations ask the model for a brand-new diagram |
| **Export to SVG / PNG / PDF file** | ⚠️ | Local SVG and PNG downloads are implemented; PDF export remains a gap |
| **Accessibility descriptions, titles, tooltips** | ✅ | Every SVG has an `<title>` + `aria-label`; bars/dots/points carry `<title>` values |
| **Labels may overlap; layout not guaranteed** | ⚠️ | Documented limitation for geometry labels, plot annotations, and complex flowcharts |

---

## 4. Priority order for the remaining gaps

1. ✅ **First chart batch implemented:** pie/donut, stacked and horizontal bars, signed bar values,
   and signed line-chart values. Next chart work includes labelled scatter/bubbles, histograms,
   100% stacked bars, and dual-axis charts.
2. ✅ **First math batch implemented:** number lines/intervals, affine inequality feasible regions,
   parametric and polar curves, and numerical implicit contours. The expression grammar now has
   named `x`, `y`, `t`, and `theta` variables without `eval`. Next math work includes nonlinear
   feasible shading, function sliders, 3D fields, and additional safe functions such as `min`,
   `max`, `round`, `mod`, and `atan2`.
3. ✅ **Richer flowcharts & common diagram families implemented:** terminator / I/O / database shapes,
   swimlanes, 24-node/48-edge graphs, plus dedicated mind-map/tree, state-machine, and UML-sequence
   schemas. Basic sequence messages are supported; alt/loop combined fragments remain separate work.
4. ✅ **Geometry breadth implemented:** automatic construction helpers (regular polygons, medians,
   perpendicular bisectors, circumcircle, arcs/sectors), rotation/translation/dilation/similarity,
   unit circle, and projected/net 3D solids with schematic sections. CAD-exact and animated constructions
   remain separate work.
5. ✅ **Flexibility across families implemented:** the guidance selector can choose *multiple* formats
   for one turn and request several `agila-diagram` fences in one answer; local SVG/PNG export is
   available. Interactive parameter editing remains separate optional work.
6. **Keep the guardrails:** any new type must stay declarative JSON with app-owned geometry,
   React-escaped text, strict numeric/field bounds, dangerous-key rejection, and request-vs-figure
   checks — the existing safety model is why these figures can be rendered offline without `eval`
   or remote image generation.
