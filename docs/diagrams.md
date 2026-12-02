# Declarative diagrams

Agila renders a fenced `agila-diagram` block containing a single JSON object. The model supplies data, not SVG, HTML, scripts, CSS, paths, URLs, or executable math. The renderer uses app-owned geometry and React-escaped text. Ordinary `json` blocks do not become drawings.

## Prompt size and selection

There is no drawing schema in `defaultPrompt`. Before attachments and search results are added, `electron/diagram-guidance.ts` selects one format using validated user turns only. Brief recognized continuations may inherit a user-established topic (up to eight user turns); unrelated topics, definitions/translations, and no-diagram requests break inheritance. The gate is a conservative language heuristic, not a semantic classifier. An explicit diagram request can override the vocabulary exclusion, but never text-only/no-diagram instructions. Unsupported pictures such as portraits are not image-generated.

`shared/drawing.ts` stores a compact format per drawing family. Only the selected format is appended for that request. The entire catalog and legacy triangle examples are never sent. Additive custom instructions remain last; replacement prompts receive no drawing guidance. Adding a renderer does not increase the permanent system prompt. A turn requesting multiple families currently selects one; use separate turns for different types.

## Formats

Each object may include an optional plain-text `caption` (1–160 characters). Unknown fields are rejected at every level. Labels must be nonempty strings with no angle brackets or control characters. Each block is limited to 12,000 characters. Partial or invalid data remains a normal code block, including its Copy action.

### Triangle

```agila-diagram
{"type":"triangle","a":"3 cm","b":"4 cm","c":"?","right":true,"caption":"Find the hypotenuse."}
```

`a`, `b`, and `c` are required labels, each at most 16 characters. `a` is the left side, `b` the bottom side, `c` the right/sloping side. Optional `right:true` draws a right triangle with the right angle between `a` and `b`. Otherwise the renderer draws a general schematic triangle without a right-angle marker. Labels do not control angles or proportions. Quiz unknowns should stay `?` unless solutions are requested.

### Circle

```agila-diagram
{"type":"circle","radius":"r = 5 cm"}
```

Required `radius`: label up to 24 characters. The app draws a center dot and radius segment. The label does not control geometric size.

### Rectangle

```agila-diagram
{"type":"rectangle","width":"8 cm","height":"h = ?"}
```

Required `width` and `height`: labels up to 24 characters each. Geometry is schematic, independent of the labels.

### Sampled plot

```agila-diagram
{"type":"plot","points":[[-2,4],[-1,1],[0,0],[1,1],[2,4]],"xRange":[-2,2],"yRange":[0,4],"xLabel":"x","yLabel":"y","caption":"Samples of y = x²"}
```

Required `points`: 2–80 numeric `[x,y]` pairs in drawing order. Required `xRange` and `yRange`: ascending `[min,max]` pairs with spans at least 0.001. Every number must be finite with absolute value at most 10,000. All samples must lie within the supplied ranges. Optional axis labels are at most 16 characters each (defaults `x`, `y`).

The app scales numeric coordinates, draws labeled axes, and connects samples with straight lines. It does not evaluate expressions, compute model answers, enforce increasing x, or infer discontinuities. Use enough samples for a curve, and separate blocks for disconnected segments. Values in accessibility descriptions include all supplied samples.

### Flowchart

```agila-diagram
{"type":"flowchart","nodes":[{"id":"start","label":"Start"},{"id":"check","label":"Check results"},{"id":"end","label":"Finish"}],"edges":[{"from":"start","to":"check"},{"from":"check","to":"end","label":"Pass"},{"from":"check","to":"start","label":"Retry"}]}
```

Required `nodes`: 1–8 objects with unique `id` (1–16 letters, digits, underscores, or hyphens) and `label` (up to 32 characters). Node array order is top-to-bottom layout order. Required `edges`: 0–12 objects with `from` and `to` referencing existing distinct node IDs; optional `label` up to 16 characters. The app draws arrowheads locally, with side routes for backwards/nonadjacent edges. Best for small processes; complex or repeated links may overlap. There is no general graph-layout engine, model-defined positioning, or decision-node geometry.

## Compatibility and safety

- Historical `agila-triangle` blocks retain their strict parser and original right-triangle rendering, with no rewriting of saved conversations.
- Both formats work in Markdown lists alongside equations and citations.
- Invalid or incomplete blocks stay code; once a complete valid JSON object is present it can render while the remainder of a response streams.
- A narrowly scoped fence recovery fixes one stray letter before a matching closing fence only after validating the entire diagram body. It never applies to ordinary code, unsupported fields, or untrusted markup.
- Copy and Markdown Export keep the original structured text; diagrams make no network requests. Output quality still depends on the selected provider/model following the format. No image-generation endpoint or new dependency is required.
