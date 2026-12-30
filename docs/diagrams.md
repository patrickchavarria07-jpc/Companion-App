# Declarative diagrams

Agila renders a fenced `agila-diagram` block containing a single JSON object. The model supplies data, not SVG, HTML, scripts, CSS, paths, URLs, or executable math. The renderer uses app-owned geometry and React-escaped text. Ordinary `json` blocks remain code unless the user explicitly requested a visual (not code or JSON) and the complete block strictly validates as a supported diagram.

## Prompt size and selection

There is no drawing schema in `defaultPrompt`. Before attachments and search results are added, `electron/diagram-guidance.ts` selects the requested format or formats using validated user turns only. The **Diagrams** setting gates that selection: **On request** (the default) injects a format only when the latest user turn explicitly asks to see one (draw, show, plot, sketch, graph, visualize, illustrate, build, map out, "with a diagram", …); short figure-tweaking continuations ("make it bigger") extend an explicit request, while ordinary follow-ups ("give me 3 quiz questions") cannot create one. **Automatic** keeps the older teaching heuristic, and **Off** disables both guidance and rendering. In every mode, `drawingKind` still selects the format from user turns alone. Brief recognized continuations may inherit a user-established topic (up to eight user turns); unrelated topics, definitions/translations, and no-diagram requests break inheritance. A generic diagram request ("can you make a simple diagram") follows the established topic when there is one and falls back to the flowchart schema when there is none; naming a subject ("a diagram of X") selects the flowchart directly. The gate is a conservative language heuristic, not a semantic classifier. An explicit diagram request can override the vocabulary exclusion, but never text-only/no-diagram instructions. Unsupported pictures such as portraits are not image-generated.

`shared/drawing.ts` stores a compact format per drawing family. Only the selected format or formats are appended for that request. The entire catalog and legacy triangle examples are never sent. Additive custom instructions remain last; replacement prompts receive no drawing guidance. Adding a renderer does not increase the permanent system prompt. When a turn explicitly names multiple families, `drawingKinds` selects each one and the guidance asks for a separate fenced object per family; `drawingKind` remains the compatibility API for callers that need one primary format. Markdown already preserves multiple diagram fences in one answer.

## Formats

Each object may include an optional plain-text `caption` (1–160 characters). Unknown fields are ignored rather than fatal, except a blocklist of markup, code and prototype names (`svg`, `on*`, `href`, `__proto__`, …), which rejects the figure. Labels must be nonempty strings with no angle brackets or control characters (geometry labels additionally allow line breaks, which are flattened to spaces). Each block is limited to 12,000 characters. Incomplete streamed diagram fences show a drawing placeholder. Completed invalid diagrams show a validation notice and expandable source with a Copy action; development builds log the validation reason.

### Triangle

```agila-diagram
{"type":"triangle","sides":{"a":3,"b":4,"c":"?"},"angles":{"C":90},"caption":"Find the hypotenuse."}
```

`sides` gives `a`, `b`, `c` as numbers in one unit (the figure is then drawn to scale) or as string labels for unknowns such as `"?"`. `a` is opposite angle `A`, and so on; `c` is the longest side in a right triangle. Optional `angles` gives interior angles in degrees as numbers or labels; they must agree with the sides. Optional `right:true` claims a right angle at `C`; the square marker is only drawn where the resolved sides actually make a 90° corner, and a label-only figure with `right:true` is sketched as a right triangle rather than an equilateral one. Optional `orientation` rotates the drawing. The legacy label-only form (`a`, `b`, `c` as strings, no `sides`) is still accepted and drawn as a schematic. Quiz unknowns should stay `?` unless solutions are requested.

### Circle

```agila-diagram
{"type":"circle","radius":5,"area":"?"}
```

Give one known measure as a number — `radius`, `diameter`, `circumference` or `area` — and the app computes and draws the rest to scale; further measures may be string labels such as `"?"`. Optional `radiusLabel` up to 24 characters. Measures that contradict each other are reported under the figure rather than silently resolved.

### Rectangle

```agila-diagram
{"type":"rectangle","width":8,"height":2}
```

Give known `width`, `height`, `area` and `perimeter` as numbers; the app derives any missing side and draws the rectangle to scale. Unknowns are string labels such as `"w = ?"`, and optional `widthLabel`/`heightLabel` run up to 24 characters. If a stated perimeter cannot produce a positive missing side, the figure falls back to a labelled schematic and says so.

### Plot

```agila-diagram
{"type":"plot","xRange":[-2,6],"curves":[{"expression":"x^2 - 3x + 1","label":"y = x² - 3x + 1"}]}
```

`curves` (1–4) either evaluate an `expression` or supply `points`. In this original `plot` format, `expression` supports `+ - * / ^`, parentheses, the variable `x`, `pi`, `e`, `tau`, `sin cos tan asin acos atan sinh cosh tanh sqrt cbrt abs exp ln log log10 log2 floor ceil`, and implicit multiplication (`2x`, `3sin(x)`); it is a bounded grammar, never `eval`. The `curve-plot` formats below additionally use `y`, `t` and `theta` only in their explicitly declared modes. `from`/`to` restrict a curve to part of the window and `label` names it in the legend. The legacy top-level `points` list (2–80 pairs) and `{"points": [...]}` curves are still accepted.

`xRange` and `yRange` are ascending `[min,max]` pairs with spans at least 0.001. A missing `xRange` is derived from the curves' `from`/`to` or from the samples; a missing `yRange` is fitted to the evaluated curves and the samples, so a point-only plot is framed around its own data. Every number must be finite with absolute value at most 10,000, and when a `yRange` is supplied all samples must lie inside it. Optional axis labels are at most 16 characters each (defaults `x`, `y`).

The app draws labeled axes with round ticks and connects samples with straight lines. Identically written expression branches can share annotations while retaining their individual domains; matching labels share a legend entry and color. The check is conservative, not algebraic equivalence. It does not enforce increasing x or infer discontinuities; curves are clipped to the frame and asymptotes are broken rather than joined. Values in accessibility descriptions include the supplied samples.

Each rendered diagram has an **Expand diagram** button that opens a larger scrollable, themed view. Use the zoom buttons or Ctrl+scroll (Command+scroll on macOS) to zoom between 50% and 300%; close it with the Close button, Escape, or a click outside. **Download SVG** saves a self-contained, locally serialized vector figure; **Download PNG** rasterizes it locally at up to 2× resolution. Both use local object URLs and make no network requests.

### Bar, line, pie and donut charts

```agila-diagram
{"type":"bar-chart","categories":["Q1","Q2"],"series":[{"label":"Profit","values":[12,-3]},{"label":"Cost","values":[8,4]}],"orientation":"horizontal","stacked":true,"yLabel":"Amount"}
```

`bar-chart` accepts 1–8 categories and 1–4 named series, with one finite signed value per category. The default is grouped vertical bars. `orientation:"horizontal"` draws horizontal bars; `stacked:true` stacks positive values upward/rightward and negative values downward/leftward from zero separately. `line-chart` uses the same category/series shape, supports signed values, and optionally accepts `highlightCategory`. `yLabel` names the value axis. The app computes a zero-based domain including stacked totals and draws grid lines, value labels and a legend.

```agila-diagram
{"type":"pie-chart","slices":[{"label":"A","value":45},{"label":"B","value":30},{"label":"C","value":25}],"donut":true}
```

`pie-chart` accepts 1–12 slices with plain-text labels and finite nonnegative values; at least one slice must be positive. `donut:true` removes the center. The app computes wedge angles and percentages; zero-valued slices remain in the legend with 0%.

### Number lines

```agila-diagram
{"type":"number-line","range":[-5,5],"intervals":[{"from":2,"fromClosed":true},{"to":-1,"toClosed":false}],"points":[0]}
```

`number-line` draws intervals and isolated solution points. `range` is an optional ascending `[min,max]` viewport; when omitted, the app derives one from the supplied endpoints and points. There can be 1–8 intervals and 1–20 points. An interval's omitted `from` or `to` is unbounded. Finite endpoints use `fromClosed`/`toClosed` booleans: `true` draws a closed dot and `false` (the default) draws an open dot. Optional interval labels are plain text. At least one interval or point is required.

### Inequality graphs and feasible regions

```agila-diagram
{"type":"inequality-graph","xRange":[-5,5],"yRange":[-5,5],"inequalities":[{"left":"y","op":">","right":"2*x+1"},{"left":"x","op":">=","right":"0"}]}
```

`inequality-graph` accepts 1–6 inequalities. Each has `left` and `right` expressions in `x` and `y`, plus `op` one of `<`, `<=`, `>`, `>=`; an optional `label` names its legend entry. The common shorthand `{"expression":"y > 2*x+1"}` and `lhs`/`rhs`/`operator` aliases are also validated and normalized. Ranges are optional ascending pairs and default to `[-5,5]` on each axis.

For expressions the closed parser proves are affine in `x` and `y`, the app derives the boundary coefficients and clips the viewport with half-plane intersection, so a system's feasible polygon is drawn within the chosen window. Strict boundaries are dashed. Nonlinear boundaries are rendered as approximate contours, but the app deliberately does **not** shade a nonlinear feasible region or claim an exact intersection.

### Parametric, polar and implicit curves

```agila-diagram
{"type":"curve-plot","mode":"parametric","parameterRange":[0,6.283185307179586],"curves":[{"x":"cos(t)","y":"sin(t)","label":"Unit circle"}]}
```

`curve-plot` has three modes, with 1–4 curves:

- `mode:"parametric"`: each curve supplies `x` and `y` expressions in `t` (or `theta`). `parameterRange` defaults to `[0,2π]`; optional per-curve `from`/`to` restrict the sampled domain, and `fromClosed`/`toClosed` mark endpoints.
- `mode:"polar"`: each curve supplies an `expression` for `r` in `theta` or `t`. The app evaluates `x=r*cos(theta)`, `y=r*sin(theta)`; negative radii follow the usual polar convention.
- `mode:"implicit"`: each curve supplies an `expression` in `x` and `y` equal to zero, such as `x^2+y^2-4`. Optional `xRange`/`yRange` default to `[-5,5]`; `parameterRange` is not used.

All modes use the same bounded closed expression grammar as other plots—never `eval`. Parametric and polar curves are sampled with discontinuity/gap handling. Implicit curves use a fixed-grid marching-squares contour (80×60 cells), so they are numerical approximations and may miss tangencies or fine detail. Optional axis labels and legends are supported.

### Flowchart

```agila-diagram
{"type":"flowchart","nodes":[{"id":"start","label":"Start"},{"id":"check","label":"Check results"},{"id":"end","label":"Finish"}],"edges":[{"from":"start","to":"check"},{"from":"check","to":"end","label":"Pass"},{"from":"check","to":"start","label":"Retry"}]}
```

Required `nodes`: 1–24 objects with unique `id` (1–16 letters, digits, underscores, or hyphens; reserved prototype names are rejected) and `label` (up to 240 characters, wrapped and shortened for display). Required `edges`: 0–48 objects with `from` and `to` referencing existing node IDs (self-loops are allowed); optional `label` up to 16 characters. More than 16 copies of one identical edge are rejected as redundant overflow. Shapes include `process`, `decision`, `terminator`, `input-output`, `database`, `subroutine`, and `document`; common aliases such as `start`, `end`, `io`, and `predefined-process` are normalized. Optional `lanes` declares up to eight swimlanes, and a node's `lane` assigns it to one. Dagre assigns node positions and edge routes from the graph; the app renders them with themed SVG and local arrowheads. A compact `direction:"right"` chart is horizontal; crowded or lane-based ones fall back to vertical for readability. Wide graphs scroll horizontally rather than shrinking labels. Complex or repeated links and labels can still overlap; the app checks the structure and can flag some decision-branch issues, but does not verify all model-supplied logic.

### Mind maps, state machines, and sequence diagrams

`mind-map` accepts 1–24 uniquely identified nodes and 0–48 edges, with an optional `root` and `direction:"right"` (default) or `"down"`. It is the dedicated format for mind maps, concept maps, organization charts, family trees, and other hierarchical trees; Dagre computes the layout.

`state-machine` accepts 1–24 states, an existing `initial` ID, an optional `final` ID, and 0–48 transitions. States may be `normal` or `final`; transitions have optional `label` and `guard` plain text. The app draws the initial marker, final-state ring, and guarded arrows.

`sequence-diagram` accepts 2–8 participants and 1–40 messages. Messages reference participant IDs, may be synchronous or `kind:"return"` (dashed), and may be self-messages. An optional plain-text `note` is drawn below the lifelines. Alt/loop combined fragments are not yet a separate schema.

### 3D solids

`solid` supports projected `prism`, `pyramid`, `cone`, and `sphere` schematics. Prisms and pyramids require positive `width`, `height`, and `depth`; cones require positive `radius` and `height`; spheres require positive `radius`. Optional `sides` (3–8) produces polygonal prism/pyramid projections and nets. Prism nets include every lateral face and both congruent bases. `view:"net"` draws a flat net where meaningful; a sphere explicitly reports that it has no planar net. On a projected solid, `crossSection:"horizontal"` or `"vertical"` with `at` from 0 to 1 adds a schematic section plane (section planes are not applied to flat nets). The figure note and SVG accessibility description distinguish uniformly scaled prism nets from schematic nets and projections. All geometry is computed by the app; these are explanatory projections, not CAD or exact engineering drawings.

## Compatibility and safety

- Historical `agila-triangle` blocks retain their strict parser and original right-triangle rendering, with no rewriting of saved conversations.
- All diagram formats work in Markdown lists alongside equations and citations. A supported, valid diagram in a plain `json` fence can also render for an explicit visual request; ordinary code, unsupported or invalid JSON remains code.
- If an explicit single `y = …` plot request receives only geometry points, the renderer can reconstruct a safely parsed curve from the request and check a supplied vertex numerically; it discloses the reconstruction. Ambiguous or unsupported expressions are not guessed.
- Incomplete streamed `agila-diagram` fences show a placeholder until the closing fence arrives; completed invalid diagrams show an inline notice. Legacy `agila-triangle` fallback remains code.
- A narrowly scoped fence recovery fixes one stray letter before a matching closing fence only after validating the entire diagram body. It never applies to ordinary code, unsupported fields, or untrusted markup.
- A completed, structurally balanced `agila-diagram` fence that fails strict parsing may undergo bounded `jsonrepair`, then is revalidated by the same semantic and security checks. The rendered figure warns when syntax was repaired. Unterminated blocks and missing essential geometry are never filled in by defaults. This is not a provider retry and cannot guarantee the model's intended meaning.
- If a completed `agila-diagram` contains unambiguous Cartesian geometry fields and omits `type`, the app infers `geometry`, validates the result, and displays a notice.
- Unsupported optional geometry polygon colors are discarded rather than rendered, with a notice; URLs, paint servers and arbitrary CSS are never applied. Essential fields and dangerous keys remain subject to strict validation. Zod is used for this optional-style fallback, while existing type-specific validators remain authoritative.
- Plot mapping uses D3 linear scales; existing sampling, discontinuity checks, axis-fit behavior, and math annotations are retained. Parametric/polar sampling and implicit marching-squares contours use the same app-owned SVG and theme variables. Error boundaries catch unexpected client-side rendering failures but cannot guarantee correctness.
- Request-vs-figure checks compare a completed figure against numbers the user actually stated. For `geometry`, labelled points (`A(0, 0)`), bare coordinate pairs, and stated circle centers are compared with the drawn points (tolerance ≈ 1e-6 relative); a mismatch shows a visible warning, never a silent fix. For `triangle`, a requested right triangle whose sides are not right, and stated legs that disagree with accurately resolved sides, warn the same way. These checks read only explicitly stated coordinates and triangle measurements — never prose side lengths or angles — and say nothing when the mesh is still a proportional sketch.
- A common model variant of `geometry` — graph-style `nodes` with ids plus `edges` referencing them — is converted to `points` and `segments` when every node has finite coordinates, every edge endpoint resolves, and labels are plain text; the rendered figure notes the conversion. An unresolvable or oversized variant keeps the strict inline error, and existing `polygons`/`segments`/`circles`/`points` data is never rewritten.
- Copy and Markdown Export keep the original structured text; diagrams make no network requests. Output quality still depends on the selected provider/model following the format. No image-generation endpoint is required.

## Cartesian geometry

`type: "geometry"` combines polygons, segments, circles, points and standalone angles on the same coordinate plane. Request routing keeps `inscribed-square` directional: it means a square inside a circle. A circle inside a square instead uses one `geometry` figure containing both shapes, not separate circle and rectangle figures. Example:

```agila-diagram
{"type":"geometry","polygons":[{"vertices":[[0,0],[4,0],[0,3]],"fill":"#eeeeee"}],"segments":[{"from":[0,0],"to":[4,0],"rightAngle":true},{"from":[0,0],"to":[0,3]}],"points":[{"x":0,"y":0,"label":"A"}],"angles":[{"vertex":[10,0],"from":[14,0],"to":[13,2]}]}
```

Coordinates accept `[x,y]` or `{x,y}`, including numeric strings. A viewport can specify `xMin`, `xMax`, `yMin`, `yMax`, `showAxes` and `showGrid`; otherwise all primitives are fitted with 15% padding. Axes default on and grid off. The renderer preserves equal scale and positive y points up; an explicit viewport clips shapes outside it. Polygons accept 3–80 vertices, optional label, fill and stroke. Segments accept `from`, `to`, optional label, dashed and rightAngle. Circles accept center, radius, optional label and dashed; points accept x, y and label. Angles accept `vertex`, `from`, `to` (two non-collinear rays) and an optional label; the app draws the rays and the arc, and computes the angle from the coordinates when `label` is omitted. A standalone angle request ("draw an acute angle", "draw a 40 degree angle") selects this format. A right-angle marker is drawn only when the marked segment has exactly one identifiable perpendicular neighboring segment or polygon side at an endpoint; otherwise a notice appears.

Limits: 12 polygons, 80 segments, 20 circles, 100 points and 80 angles; numeric magnitudes at most 10,000. Geometry labels are plain text up to 80 characters, and blank labels are omitted; line breaks are flattened to spaces, while other control characters are rejected. Colors are basic named colors, 3/4/6/8-digit hex, `transparent`, or comma-separated `rgb`/`rgba` with integer channels from 0–255 and alpha from 0–1, plus `none` for fill; arbitrary CSS and paint servers are rejected. When interior angles are requested for a single triangular polygon, the renderer computes them from the vertices and corrects numeric angle labels at those points. Labels may overlap. Existing specialized diagrams remain supported.

For automatic constructions, add `constructions` (1–8 operations). `regular-polygon` computes a centered polygon from `radius`, `sides`, and optional `rotation`; `median` computes from three non-collinear `vertices` and an optional vertex index; `perpendicular-bisector` computes from two distinct endpoints; `circumcircle` computes center and radius; `arc` and `sector` use center, radius, and degree `startAngle`/`endAngle`; `transform` supports `rotate`, `translate`, `dilate`, and `similarity`; and `unit-circle` adds a unit circle, axes, and optional special-angle points. Constructions append to explicit primitives and use the same finite-coordinate, label, dangerous-key, and combined-primitive limits. They are static app-owned geometry, not compass-step animation or interactive editing.

When the request explicitly asks to display interior angles and a geometry diagram contains exactly one triangular polygon, the app computes and labels its angles from the vertices (unless the request is a quiz or asks for unknown angles). Existing point labels containing angle values are left unchanged. Other configurations are not automatically annotated.

When asymptotes are requested, candidate poles and a requested zero horizontal asymptote may be detected numerically. Branch domains are respected: finite or gapped domains do not justify an asymptote outside them. These checks are heuristic and may miss valid lines; they are not symbolic proofs.
