import { unzipSync, strFromU8 } from 'fflate';
import { XMLParser } from 'fast-xml-parser';
import { limits } from './validation';

/**
 * Office (`.docx`, `.xlsx`, `.pptx`) and EPUB (`.epub`) are ZIP archives of XML. This module turns
 * their bytes into plain text. It is pure (no Electron imports) so it can be unit-tested directly,
 * and is only ever run inside an isolated utility process — never in the privileged main process.
 * See office-process.ts / office-worker.ts, mirroring the PDF path.
 */

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false,
  ignoreDeclaration: true,
  ignorePiTags: true,
  allowBooleanAttributes: true,
});

const officeLimitMessage = 'This document exceeds 300,000 characters. Try a shorter excerpt.';

/** A ZIP entry table: entry name (lowercase) → raw bytes. */
type ZipEntries = Map<string, Uint8Array>;

function unzip(bytes: Uint8Array): ZipEntries {
  const files = unzipSync(bytes);
  const entries = new Map<string, Uint8Array>();
  for (const [name, data] of Object.entries(files)) entries.set(name.toLowerCase(), data);
  return entries;
}

function entryText(entries: ZipEntries, ...candidates: string[]): string | undefined {
  for (const candidate of candidates) {
    const data = entries.get(candidate.toLowerCase());
    if (data) return strFromU8(data);
  }
  return undefined;
}

/** Parses one XML document, returning `undefined` when the bytes are not well-formed XML. */
function parseXml(xml: string): unknown {
  try {
    return parser.parse(xml);
  } catch {
    return undefined;
  }
}

/**
 * Decodes XML/XHTML character and named entities. `fast-xml-parser` is left with
 * `processEntities: false` so this function controls decoding uniformly — it must handle the five
 * predefined XML entities, numeric character references, and common named HTML entities that
 * appear in EPUB XHTML content (which is not required to carry an entity DTD).
 */
export function decodeEntities(input: string): string {
  if (!input.includes('&')) return input;
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, body: string) => {
    if (body[0] === '#') {
      const isHex = body[1] === 'x' || body[1] === 'X';
      const code = Number.parseInt(body.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return match;
        }
      }
      return match;
    }
    const named = namedEntities[body];
    return named === undefined ? match : named;
  });
}

/** The five predefined XML entities plus common named entities found in Office/EPUB content. */
const namedEntities: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  nbsp: ' ', copy: '©', reg: '®', trade: '™', deg: '°',
  hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  times: '×', divide: '÷', plus: '+', minus: '−', middot: '·',
  bull: '•', sect: '§', para: '¶', pound: '£', euro: '€', yen: '¥', cent: '¢',
  frac12: '½', frac14: '¼', frac34: '¾', sup2: '²', sup3: '³', micro: 'µ',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', lambda: 'λ', mu: 'μ', pi: 'π', sigma: 'σ',
  omega: 'ω',
};

/** Normalizes whitespace and trims, collapsing runs of spaces and tabs but preserving them as separators. */
function normalize(text: string): string {
  return text.replace(/[ ]+/g, ' ').replace(/\t+/g, '\t').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Returns every element named `tag` anywhere under `node`, in document order. Text-only leaves are
 * skipped so callers always receive element objects they can read attributes and children from.
 */
function findAll(node: unknown, tag: string): unknown[] {
  const out: unknown[] = [];
  const visit = (current: unknown) => {
    if (current == null) return;
    if (Array.isArray(current)) {
      for (const item of current) visit(item);
      return;
    }
    if (typeof current !== 'object') return;
    for (const [key, value] of Object.entries(current as Record<string, unknown>)) {
      if (key.startsWith('@_')) continue;
      if (key === tag) {
        if (Array.isArray(value)) out.push(...value.filter(isElement));
        else if (isElement(value)) out.push(value);
      }
      visit(value);
    }
  };
  visit(node);
  return out;
}

function isElement(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Returns the value of an attribute on a parsed element, or undefined. */
function attr(node: unknown, name: string): string | undefined {
  if (!isElement(node)) return undefined;
  const value = node[`@_${name}`];
  return typeof value === 'string' ? value : undefined;
}

/**
 * Returns the concatenated text of all string descendants under `node`, decoding entities and
 * skipping `<script>` and `<style>` content. Used for shared strings, inline strings, and XHTML.
 */
function elementText(node: unknown): string {
  const out: string[] = [];
  const visit = (current: unknown) => {
    if (current == null) return;
    if (typeof current === 'string') {
      out.push(decodeEntities(current));
      return;
    }
    if (Array.isArray(current)) {
      for (const item of current) visit(item);
      return;
    }
    if (typeof current === 'object') {
      for (const [key, value] of Object.entries(current as Record<string, unknown>)) {
        if (key.startsWith('@_')) continue;
        if (key === 'script' || key === 'style') continue;
        visit(value);
      }
    }
  };
  visit(node);
  return out.join('');
}

/** Word: one line per paragraph, joining the text of every run inside it. */
function docxText(entries: ZipEntries): string {
  const xml = entryText(entries, 'word/document.xml');
  if (!xml) throw new Error('This .docx file is missing its document content.');
  const root = parseXml(xml);
  if (!root) throw new Error('Could not read this .docx file.');
  const lines = findAll(root, 'w:p').map(paragraph => normalize(elementText(paragraph)));
  return normalize(lines.filter(Boolean).join('\n'));
}

/** Excel: one tab-separated row per line, resolving shared strings and inline strings. */
function xlsxText(entries: ZipEntries): string {
  const shared = readSharedStrings(entries);
  const sheets = [...entries.keys()]
    .filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort((a, b) => sheetNumber(a) - sheetNumber(b));
  const lines: string[] = [];
  for (const sheet of sheets) {
    const root = parseXml(strFromU8(entries.get(sheet)!));
    if (!root) continue;
    for (const row of findAll(root, 'row')) {
      const cells: string[] = [];
      for (const cell of findAll(row, 'c')) {
        const ref = attr(cell, 'r');
        const type = attr(cell, 't');
        const value = elementText(cell).trim();
        let rendered: string;
        if (type === 's' && value !== '') {
          rendered = shared[Number.parseInt(value, 10)] ?? '';
        } else {
          rendered = value;
        }
        cells.push((ref ? ref + ': ' : '') + rendered);
      }
      lines.push(cells.join('\t'));
    }
  }
  return normalize(lines.join('\n'));
}

function sheetNumber(name: string): number {
  const match = /sheet(\d+)\.xml$/.exec(name);
  return match ? Number.parseInt(match[1], 10) : 0;
}

function readSharedStrings(entries: ZipEntries): string[] {
  const xml = entryText(entries, 'xl/sharedStrings.xml');
  if (!xml) return [];
  const root = parseXml(xml);
  if (!root) return [];
  return findAll(root, 'si').map(item => normalize(elementText(item)));
}

/** PowerPoint: each slide's text prefixed with its number, slides separated by a blank line. */
function pptxText(entries: ZipEntries): string {
  const slides = [...entries.keys()]
    .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => slideNumber(a) - slideNumber(b));
  const parts: string[] = [];
  slides.forEach((name, index) => {
    const root = parseXml(strFromU8(entries.get(name)!));
    if (!root) return;
    const lines = findAll(root, 'a:p').map(paragraph => normalize(elementText(paragraph)));
    const body = lines.filter(Boolean).join('\n');
    if (body) parts.push(`Slide ${index + 1}\n${body}`);
  });
  return normalize(parts.join('\n\n'));
}

function slideNumber(name: string): number {
  const match = /slide(\d+)\.xml$/.exec(name);
  return match ? Number.parseInt(match[1], 10) : 0;
}

/**
 * EPUB: reads XHTML content documents in spine order from the OPF package document. Falls back to
 * alphabetical order of XHTML entries when no OPF/spine is present.
 */
function epubText(entries: ZipEntries): string {
  const opf = entryText(entries, 'content.opf', 'oebps/content.opf');
  const spine = opf ? readSpine(opf) : [];
  const ordered = spine.length
    ? spine.map(href => entries.get(href.toLowerCase())).filter((data): data is Uint8Array => Boolean(data))
    : [...entries.entries()]
        .filter(([name]) => /\.x?html?$/i.test(name))
        .map(([, data]) => data);
  const parts: string[] = [];
  for (const data of ordered) {
    const text = xhtmlText(strFromU8(data));
    if (text) parts.push(text);
  }
  if (!parts.length) throw new Error('No readable text found in this EPUB.');
  return normalize(parts.join('\n\n'));
}

/** Returns the ordered list of XHTML content hrefs from the OPF spine. */
function readSpine(opfXml: string): string[] {
  const root = parseXml(opfXml);
  if (!root) return [];
  const manifest = new Map<string, string>();
  for (const item of findAll(root, 'item')) {
    const id = attr(item, 'id');
    const href = attr(item, 'href');
    if (id && href) manifest.set(id, href);
  }
  const ids: string[] = [];
  for (const itemref of findAll(root, 'itemref')) {
    const idref = attr(itemref, 'idref');
    if (idref && manifest.has(idref)) ids.push(manifest.get(idref)!);
  }
  return ids;
}

/** Extracts the visible text of an XHTML/HTML document, dropping script/style and decoding entities. */
function xhtmlText(xml: string): string {
  const root = parseXml(xml);
  if (!root) return '';
  return normalize(elementText(root));
}

/**
 * Extracts plain text from Office (`.docx`, `.xlsx`, `.pptx`) or EPUB (`.epub`) bytes.
 * Runs inside the isolated utility process; never call it from the Electron main process.
 */
export function officeText(bytes: Uint8Array, extension: string): string {
  let entries: ZipEntries;
  try {
    entries = unzip(bytes);
  } catch {
    throw new Error('Could not read this document. The file may be corrupt or password-protected.');
  }
  let text: string;
  switch (extension.toLowerCase()) {
    case '.docx': text = docxText(entries); break;
    case '.xlsx': text = xlsxText(entries); break;
    case '.pptx': text = pptxText(entries); break;
    case '.epub': text = epubText(entries); break;
    default: throw new Error('Unsupported document format.');
  }
  if (!text) throw new Error('No readable text found.');
  if (text.length > limits.documentCharacters) throw new Error(officeLimitMessage);
  return text;
}
