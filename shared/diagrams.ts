import { drawingLanguage, drawingLimit, parseDrawing } from './drawing';

/** Small, declarative diagram format. Never accept SVG, HTML, URLs, or executable code. */
export type TriangleDiagram = { a: string; b: string; c: string; caption?: string };

export const triangleLanguage = 'agila-triangle';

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

/**
 * Recover a narrowly defined model typo: one stray letter before a closing fence.
 * Only repair after a complete, validated diagram. Ordinary code and invalid data
 * are untouched, and no HTML/code is evaluated. Run before Markdown parsing so
 * following lesson prose is not swallowed into an unclosed code block.
 */
export function normalizeDiagramFences(text: string): string {
  const lines = text.split('\n');
  let fence: { marker: string; size: number; diagram: string; indent: string } | undefined;
  let body = '';
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].replace(/\r$/, '');
    if (!fence) {
      const opening = /^( {0,3})(`{3,}|~{3,})([^`]*)$/.exec(line);
      if (opening) {
        fence = {
          marker: opening[2][0], size: opening[2].length,
          diagram: [triangleLanguage, drawingLanguage].includes(opening[3].trim()) ? opening[3].trim() : '', indent: opening[1],
        };
        body = '';
      }
      continue;
    }
    const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
    if (closing && closing[1][0] === fence.marker && closing[1].length >= fence.size) {
      fence = undefined;
      continue;
    }
    if (!fence.diagram) continue;
    const typo = /^ {0,3}\p{L}(`{3,}|~{3,})[ \t]*$/u.exec(line);
    if (typo && typo[1][0] === fence.marker && typo[1].length >= fence.size && (fence.diagram === triangleLanguage ? parseTriangleDiagram(body) : parseDrawing(body))) {
      lines[index] = fence.indent + typo[1] + (lines[index].endsWith('\r') ? '\r' : '');
      fence = undefined;
      continue;
    }
    // Stop buffering once over the parser limit, but keep tracking the fence.
    if (body.length <= drawingLimit) body += line + '\n';
  }
  return lines.join('\n');
}
