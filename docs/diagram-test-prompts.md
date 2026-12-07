# Diagram test prompts

A set for exercising graphs, geometry and flowcharts. Each entry says what the app should produce, so a
failure can be named rather than described as "it looks wrong".

Every prompt in this list was checked against the format router: it selects the diagram kind shown in
the heading. The "expect" lines are what the renderer produces for the payload a correct model reply
should contain.

Send them one at a time, in a fresh chat, so the router is not influenced by the previous topic.

---

## Graphs

### 1. Two curves on one set of axes
> Graph y = x^2 - 3x + 1 and y = 2x - 2 on the same axes, from -2 to 6.

- **x window**: exactly −2 to 6, ticks at −2, 0, 2, 4, 6.
- **Two curves, two colours**, with a legend naming both (`y = x² - 3x + 1`, `y = 2x - 2`).
- **Crossings** must sit at x ≈ 0.70 and x ≈ 4.30 (the roots of x² − 5x + 3 = 0).
- Parabola vertex at (1.5, −1.25); its top right reaches (6, 19).
- Caption: *Exact curve · axes to scale*.

### 2. Asymptotes
> Plot y = 1/x and y = tan(x) from -5 to 5 and explain what happens near the asymptotes.

- Both curves must be drawn as **separate branches** — no near-vertical line joining the halves of 1/x.
- Nothing may be drawn outside the plot frame; the steep parts are clipped, not streaked across the
  caption.
- The y-axis is fitted (roughly ±20 for 1/x, ±50 for tan), not stretched to the thousands.

### 3. Legend and crossing of two trig curves
> Draw the graphs of y = sin(x) and y = cos(x) on one set of axes, with a legend, then tell me where they cross.

- Legend with both names, each colour matching its line.
- Crossings at x = π/4 and x = 5π/4 (≈ 0.785 and 3.927) inside a default −5…5 window.

### 4. Piecewise function
> Graph the piecewise function f(x) = x^2 for x < 0 and x for x >= 0, from -3 to 3.

- Two curve pieces joined at the origin, x from −3 to 3.
- No false break or gap at x = 0.

### 5. A graph that must not appear as raw JSON
> Graph y = 3x + 1 from 0 to 10.

- If the reply is ever a `json` block instead of a figure, that is the failure this suite exists to
  catch. Copy the block quoted in the reply and send it with your report.

---

## Triangles

### 6. The original report
> Draw a right triangle with legs 3 cm and 4 cm and label the hypotenuse.

- **3 on one leg, 4 on the other, `?` on the hypotenuse** — each number on the side it measures.
- Angles inside the corners: 36.9°, 53.1°, 90°.
- Right-angle square drawn **inside** the corner at the 90°, not floating outside it.

### 7. Equilateral, large
> Draw an equilateral triangle with side 10 cm, and show each angle.

- All three angles 60°.
- The **whole triangle must be visible** — no apex cut off by the frame. (An earlier build drew it 346 px
  tall in a 330 px frame and cropped the top.)

### 8. Scale comparison
> Draw a 6-8-10 right triangle and tell me whether it looks the same shape as a 3-4-5.

- The 6-8-10 must be drawn **exactly twice** the size of the 3-4-5 would be — same shape, larger.
- Labels 6, 8, 10 on the correct sides.
- Ask for the 3-4-5 next; it should be half the size, not the same size.

### 9. A contradiction the figure must admit
> A right triangle has sides 3, 4 and 5, and angle C is 60 degrees. Draw it.

- The figure is drawn as the 3-4-5 (that is what the sides fix).
- The caption must say the measurements disagree: *"angle C given as 60° but the sides make it 90°"*.
- The old behaviour drew the 3-4-5 and silently dropped the 60°.

### 10. An impossible triangle
> Draw a triangle with sides 1 cm, 2 cm and 5 cm.

- *"This figure can't be drawn — 1 + 2 is not longer than 5."*
- Not a blank figure, and not a bent line.

---

## Circles

### 11. Work out the rest
> Draw a circle with radius 5 cm, label the diameter, and find the area and circumference.

- Radius 5 drawn, diameter labelled 10.
- Derived lines: **C ≈ 31.42**, **A ≈ 78.54**.

### 12. Given only the area
> A circle has an area of 78.54 cm². Draw it and find the radius.

- Radius ≈ 5, the circle drawn at that size.

### 13. A contradiction
> A circle has a radius of 4 cm and a diameter of 10 cm. Draw it and work out the area.

- Caption: *"radius = 4 and diameter = 10 can't both be right"*.

### 14. Two circles for comparison
> Draw a circle with radius 2 cm and another with radius 5 cm, side by side, and compare their areas.

- The radius-5 circle must be **2.5× the diameter** of the radius-2 one, not the same size.

---

## Rectangles

### 15. Area and perimeter
> Draw a rectangle 8 cm wide and 2 cm high, then give its area and perimeter.

- Drawn 4:1 — visibly four times wider than tall.
- Area 16, perimeter 20.

### 16. Worked-out side
> A rectangle has width 8 cm and area 24 cm². Draw it and find the height.

- Height **3**, and the figure must be **labelled 3**, not "h".
- Corrected after this suite was drafted: the side was drawn right but labelled with a placeholder.

### 17. A contradiction
> A rectangle is 8 cm by 2 cm and has an area of 100 cm². Draw it.

- Caption: *"width = 8, height = 2 and area = 100 can't all be right"*.

### 18. A tall rectangle
> Draw a rectangle 1 cm wide and 8 cm high.

- Drawn portrait, **not cropped** — the frame grows to fit it.

---

## Flowcharts

### 19. A simple decision
> Make a flowchart for deciding whether to bring an umbrella: check the forecast, if rain then take one, otherwise leave it.

- A diamond for the decision, two exits labelled yes/no, no arrow passing through a box.

### 20. A loop
> Draw a flowchart for logging in: enter details, is the password correct? yes -> load dashboard, no -> show an error and ask again.

- The "ask again" path loops **back** to the earlier node, routed around the boxes rather than through them.

### 21. Left to right, long
> Draw a left-to-right flowchart with five steps: open, read, parse, validate, save.

- Five boxes in a row, each label **inside its box**.
- Arrows in the gutters, not through the boxes. (This layout used to cut through every intermediate
  node.)
- Ask for the same with ten steps; the boxes stay readable and the frame widens.

### 22. A long node label
> Draw a flowchart for photosynthesis with a step explaining that chloroplasts capture energy and transform molecules.

- The long label **wraps** and renders; the figure is never replaced by raw JSON.

---

## Things that should *not* produce a diagram

### 23.
> Explain what a diagram is in technical writing.

No figure — this is a definition, not a drawing request.

### 24.
> Write a poem about triangles.

No figure.

### 25.
> Explain the Pythagorean theorem without any diagrams.

**No figure.** This is an explicit opt-out and must be honoured.

---

## How to report a failure

Send the prompt, and either a screenshot or the JSON block the reply quoted. The most useful detail is
*which* number or label was wrong and what it should have been — the difference between "the graph is
broken" and "the crossing is at 0.9 instead of 0.70" is usually the whole diagnosis.
