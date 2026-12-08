/** Bound long/unbroken labels even when their glyphs are wide (including CJK). */
export function fitLabel(text: string, threshold: number, width: number) {
  // Code points, not UTF-16 units, so a label of surrogate-pair glyphs is measured by what it shows.
  return Array.from(text).length > threshold ? { textLength: width, lengthAdjust: 'spacingAndGlyphs' as const } : {};
}

/** Wraps a node label onto two lines at the given width, preferring a space to a hard split. */
export function nodeLines(text: string, width = 16): string[] {
  const characters = Array.from(text);
  if (characters.length <= width) return [text];
  // Break at the last space that keeps the first line within the width, if there is a reasonable one.
  const head = characters.slice(0, width).join('');
  const space = head.lastIndexOf(' ');
  if (space >= width * 0.5) {
    return [characters.slice(0, space).join(''), characters.slice(space + 1).join('')].map(line => line.trim());
  }
  return [characters.slice(0, width).join(''), characters.slice(width).join('')];
}
