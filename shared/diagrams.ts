/** Small, declarative diagram format. Never accept SVG, HTML, URLs, or executable code. */
export type TriangleDiagram = { a: string; b: string; c: string; caption?: string };

export const triangleLanguage = 'agila-triangle';
export const diagramInstructions = `Teaching diagrams:
When explaining the Pythagorean theorem or teaching right-triangle geometry, include a labeled right-triangle diagram automatically, unless the user asks for text only or no diagrams. For quizzes, include a separate diagram beside each relevant question, using the given lengths and ? for the unknown. Do not calculate or reveal an unknown side in the diagram or caption unless giving a worked solution or the user requests answers. Do not require the user to ask for a diagram.
The app renders a fenced code block with language ${triangleLanguage} and a JSON object. Only these fields are supported: a (vertical leg label), b (horizontal leg label), c (hypotenuse label), and optional caption. All labels must be nonempty plain strings of at most 16 characters, without LaTeX, HTML, or line breaks; captions may have up to 160 characters. Use labels such as "a", "b", "c", "a = 3 cm", or "c = ?". The right angle is always between a and b. Diagrams are schematic, not to scale. Put each diagram in its own fenced block, outside tables, near the relevant explanation or question. Never emit raw SVG, HTML, scripts, or image URLs to draw a diagram. Only right triangles are currently supported; do not use this format for other shapes.
Example lesson diagram:
\`\`\`${triangleLanguage}
{"a":"a","b":"b","c":"c","caption":"The legs a and b meet at 90°; c is the hypotenuse."}
\`\`\`
Example quiz diagram (leave the unknown unsolved):
\`\`\`${triangleLanguage}
{"a":"3 cm","b":"4 cm","c":"?","caption":"Find the hypotenuse."}
\`\`\``;

function validText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max &&
    !/[<>]/.test(value) && !Array.from(value).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}

/** Invalid or partially streamed blocks remain ordinary code; rendering must never throw. */
export function parseTriangleDiagram(source: string): TriangleDiagram | undefined {
  if (source.length > 2048) return undefined;
  try {
    const value: unknown = JSON.parse(source);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const record = value as Record<string, unknown>;
    if (Object.keys(record).some(key => !['a', 'b', 'c', 'caption'].includes(key))) return undefined;
    if (!validText(record.a, 16) || !validText(record.b, 16) || !validText(record.c, 16) ||
        (record.caption !== undefined && !validText(record.caption, 160))) return undefined;
    return { a: record.a.trim(), b: record.b.trim(), c: record.c.trim(), caption: record.caption?.trim() };
  } catch {
    return undefined;
  }
}
