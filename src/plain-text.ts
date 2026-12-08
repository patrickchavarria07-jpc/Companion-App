/**
 * Turns a rendered reply into the plain text a reader sees.
 *
 * Copy used to write the raw Markdown source, so the clipboard carried `$…$` math delimiters,
 * `**` emphasis, and `#` headings that the renderer had already consumed. Walking the rendered
 * nodes instead keeps the copy faithful: KaTeX's visual spans are replaced by the TeX it was given
 * (the form a reader can actually read), and block elements become newlines.
 */

/** On-screen chrome that is not part of the reply. */
const SKIP = '.sr-only, button, script, style';
/** Blocks that stand on their own, separated from the next by a blank line. */
const PARAGRAPH = new Set(['blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'p', 'pre', 'table']);
/** Blocks that are only one line, such as list items and table rows. */
const LINE = new Set([
  'address', 'article', 'aside', 'dd', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure',
  'footer', 'form', 'header', 'li', 'main', 'nav', 'ol', 'section', 'tbody', 'td', 'tfoot', 'th',
  'thead', 'tr', 'ul',
]);
/** Whitespace is significant in code, so it is preserved there rather than collapsed. */
const PRESERVE = new Set(['pre', 'code', 'samp', 'kbd', 'tt']);

function walk(node: Node, preserve: boolean): string {
  if (node.nodeType === node.TEXT_NODE) {
    const value = node.nodeValue ?? '';
    if (preserve) return value;
    const collapsed = value.replace(/\s+/g, ' ');
    // Whitespace between two block elements is layout, not content.
    return collapsed.trim() === '' ? '' : collapsed;
  }
  if (node.nodeType !== node.ELEMENT_NODE) return '';
  const element = node as Element;
  /*
   * KaTeX renders math twice: hidden MathML for assistive tech and positioned spans for the eye.
   * The spans carry no spaces of their own (spacing is CSS), so reading them yields `a2+b2=c2`.
   * The MathML keeps the original TeX in an annotation, which is both readable and unambiguous.
   */
  if (element.matches('.katex')) {
    const annotation = element.querySelector('annotation[encoding="application/x-tex"]');
    return annotation?.textContent ?? '';
  }
  if (element.matches(SKIP)) return '';
  const tag = element.tagName.toLowerCase();
  const keep = preserve || PRESERVE.has(tag);
  const text = Array.from(element.childNodes).map(child => walk(child, keep)).join('');
  if (tag === 'br') return '\n';
  if (PARAGRAPH.has(tag)) return text + '\n\n';
  return LINE.has(tag) ? text + '\n' : text;
}

/** The visible text of a rendered reply, with block structure kept as newlines. */
export function renderedText(element: HTMLElement): string {
  const text = walk(element, false).replace(/[ \t]+\n/g, '\n');
  // A nested block (a paragraph inside a list item) can leave a run of blank lines; code blocks are
  // left alone, because their blank lines are content.
  const collapsed = element.querySelector('pre') ? text : text.replace(/\n{3,}/g, '\n\n');
  return collapsed.trim();
}
