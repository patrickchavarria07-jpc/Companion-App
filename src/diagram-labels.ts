/** Bound long/unbroken labels even when their glyphs are wide (including CJK). */
export function fitLabel(text: string, threshold: number, width: number) {
  return text.length > threshold ? { textLength: width, lengthAdjust: 'spacingAndGlyphs' as const } : {};
}

/** Two short lines fit the fixed-height flowchart node without clipping. */
export function nodeLines(text: string): string[] {
  const characters = Array.from(text);
  if (characters.length <= 16) return [text];
  return [characters.slice(0, 16).join(''), characters.slice(16).join('')];
}
