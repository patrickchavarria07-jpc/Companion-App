import { posix } from 'node:path';
import { SaxesParser, type SaxesTagNS } from 'saxes';
import { fromBufferPromise, type Entry, type ZipFile } from 'yauzl';
import type { OfficeExtension } from '../shared/protocol';
import { limits } from './validation';

const maxXmlBytes = 16 * 1024 * 1024;
const maxTotalXmlBytes = 32 * 1024 * 1024;
const maxEntries = 10_000;

const transitional = 'http://schemas.openxmlformats.org/';
const strict = 'http://purl.oclc.org/ooxml/';
const namespaces = {
  word: [transitional + 'wordprocessingml/2006/main', strict + 'wordprocessingml/main'],
  sheet: [transitional + 'spreadsheetml/2006/main', strict + 'spreadsheetml/main'],
  slides: [transitional + 'presentationml/2006/main', strict + 'presentationml/main'],
  drawing: [transitional + 'drawingml/2006/main', strict + 'drawingml/main'],
  reference: [transitional + 'officeDocument/2006/relationships', strict + 'officeDocument/relationships'],
  package: [transitional + 'package/2006/relationships'],
};
type Namespace = keyof typeof namespaces;

interface XmlElement {
  tag: SaxesTagNS;
  children: XmlElement[];
  text: string;
}

function matches(node: XmlElement, namespace: Namespace, local: string): boolean {
  return node.tag.local === local && namespaces[namespace].includes(node.tag.uri);
}

function child(node: XmlElement, namespace: Namespace, local: string): XmlElement | undefined {
  return node.children.find(item => matches(item, namespace, local));
}

function attribute(node: XmlElement, local: string, namespace?: Namespace): string | undefined {
  return Object.values(node.tag.attributes).find(item =>
    item.local === local && (namespace ? namespaces[namespace].includes(item.uri) : item.uri === ''),
  )?.value;
}

function* descendants(node: XmlElement, namespace: Namespace, local: string): Generator<XmlElement> {
  for (const item of node.children) {
    if (matches(item, namespace, local)) yield item;
    yield* descendants(item, namespace, local);
  }
}

function parseXml(bytes: Buffer): XmlElement {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  const parser = new SaxesParser({ xmlns: true });
  const stack: XmlElement[] = [];
  let root: XmlElement | undefined;
  let elementCount = 0;
  parser.on('doctype', () => { throw new Error('Unexpected XML document type.'); });
  parser.on('opentag', tag => {
    if (stack.length >= 128 || ++elementCount > 200_000) throw tooComplex();
    const node: XmlElement = { tag, children: [], text: '' };
    const parent = stack.at(-1);
    if (parent) parent.children.push(node);
    else root = node;
    stack.push(node);
  });
  parser.on('closetag', () => { stack.pop(); });
  const addText = (text: string) => {
    const node = stack.at(-1);
    if (node) node.text += text;
  };
  parser.on('text', addText);
  parser.on('cdata', addText);
  parser.write(new TextDecoder(encoding, { fatal: true }).decode(bytes)).close();
  if (!root) throw new Error('Empty XML part.');
  return root;
}

class OfficeReadError extends Error {}

function tooComplex(): OfficeReadError {
  return new OfficeReadError('This Office file is too large or complex to read. Try a smaller file.');
}

class OfficePackage {
  private readonly entries = new Map<string, Entry>();
  private xmlBytes = 0;

  private constructor(private readonly zip: ZipFile) {}

  static async read(bytes: Uint8Array, readContent: (archive: OfficePackage) => Promise<void>): Promise<void> {
    const zip = await fromBufferPromise(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
      lazyEntries: true,
      autoClose: false,
      strictFileNames: true,
    });
    try {
      if (zip.entryCount > maxEntries) throw tooComplex();
      const archive = new OfficePackage(zip);
      for await (const entry of zip.eachEntry()) {
        if (archive.entries.has(entry.fileName)) throw new Error('Duplicate ZIP entry.');
        archive.entries.set(entry.fileName, entry);
      }
      await readContent(archive);
    } finally {
      zip.close();
    }
  }

  async xml(path: string): Promise<XmlElement> {
    const entry = this.entries.get(path);
    if (!entry) throw new Error('Missing Office part.');
    if (entry.uncompressedSize > maxXmlBytes) throw tooComplex();
    const chunks: Buffer[] = [];
    let readBytes = 0;
    const stream = await this.zip.openReadStreamPromise(entry);
    // Enforce the cap on bytes actually produced while inflating, not only on the size declared
    // in the archive header: a forged header must not be able to expand without bound in memory.
    for await (const chunk of stream) {
      readBytes += chunk.length;
      this.xmlBytes += chunk.length;
      if (readBytes > maxXmlBytes || this.xmlBytes > maxTotalXmlBytes) throw tooComplex();
      chunks.push(chunk);
    }
    return parseXml(Buffer.concat(chunks));
  }

  async relationships(part: string): Promise<Relationship[]> {
    const path = posix.join(posix.dirname(part), '_rels', posix.basename(part) + '.rels');
    if (!this.entries.has(path)) return [];
    const root = await this.xml(path);
    return Array.from(descendants(root, 'package', 'Relationship'), node => ({
      id: attribute(node, 'Id'),
      type: attribute(node, 'Type'),
      target: attribute(node, 'TargetMode') === 'External' ? undefined : attribute(node, 'Target'),
    }));
  }
}

interface Relationship {
  id?: string;
  type?: string;
  target?: string;
}

function relationshipPart(relationships: Relationship[], part: string, type: string, id?: string): string | undefined {
  const target = relationships.find(rel =>
    (id === undefined || rel.id === id) && namespaces.reference.some(uri => rel.type === uri + '/' + type),
  )?.target;
  if (!target) return undefined;
  const decoded = decodeURIComponent(target);
  if (/[:?#\\]/.test(decoded) || decoded.includes('\0')) return undefined;
  const path = decoded.startsWith('/') ? posix.normalize(decoded).slice(1) : posix.join(posix.dirname(part), decoded);
  return path === '..' || path.startsWith('../') ? undefined : path;
}

class DocumentText {
  private readonly pieces: string[] = [];
  private length = 0;

  add(text: string, separator: string): void {
    const piece = this.length ? separator + text : text;
    this.length += piece.length;
    if (this.length > limits.documentCharacters) {
      throw new OfficeReadError('This document exceeds 300,000 characters. Try a shorter excerpt.');
    }
    this.pieces.push(piece);
  }

  toString(): string {
    return this.pieces.join('').trim();
  }
}

async function readWord(archive: OfficePackage, part: string, output: DocumentText): Promise<void> {
  const root = await archive.xml(part);
  const body = child(root, 'word', 'body');
  if (!matches(root, 'word', 'document') || !body) throw new Error('Missing Word document body.');

  function paragraphText(node: XmlElement): string {
    if (matches(node, 'word', 't')) return node.text;
    if (matches(node, 'word', 'tab')) return '\t';
    if (matches(node, 'word', 'br') || matches(node, 'word', 'cr')) return '\n';
    if (matches(node, 'word', 'p')) return '';
    return node.children.map(paragraphText).join('');
  }

  for (const paragraph of descendants(body, 'word', 'p')) {
    const text = paragraph.children.map(paragraphText).join('').trim();
    if (text) output.add(text, '\n\n');
  }
}

function sheetString(node: XmlElement | undefined): string {
  if (!node) return '';
  return node.children.map(item =>
    matches(item, 'sheet', 't') ? item.text : matches(item, 'sheet', 'r') ? child(item, 'sheet', 't')?.text ?? '' : '',
  ).join('').replace(/_x([\da-f]{4})_/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

function cellText(cell: XmlElement, sharedStrings: string[]): string {
  const raw = child(cell, 'sheet', 'v')?.text ?? '';
  const type = attribute(cell, 't');
  let value = raw;
  if (type === 's') {
    if (!/^\d+$/.test(raw) || sharedStrings[Number(raw)] === undefined) throw new Error('Invalid shared string.');
    value = sharedStrings[Number(raw)];
  } else if (type === 'inlineStr') {
    value = sheetString(child(cell, 'sheet', 'is'));
  } else if (type === 'b' && raw) {
    value = raw === '1' ? 'TRUE' : 'FALSE';
  }
  const formula = child(cell, 'sheet', 'f')?.text;
  if (formula) return value ? `=${formula} (saved: ${value})` : '=' + formula;
  return value;
}

async function readExcel(archive: OfficePackage, part: string, output: DocumentText): Promise<void> {
  const workbook = await archive.xml(part);
  if (!matches(workbook, 'sheet', 'workbook')) throw new Error('Invalid Excel workbook.');
  const relationships = await archive.relationships(part);
  const stringsPath = relationshipPart(relationships, part, 'sharedStrings');
  const sharedStrings = stringsPath
    ? Array.from(descendants(await archive.xml(stringsPath), 'sheet', 'si'), sheetString)
    : [];
  for (const sheet of descendants(workbook, 'sheet', 'sheet')) {
    const id = attribute(sheet, 'id', 'reference');
    const path = id && relationshipPart(relationships, part, 'worksheet', id);
    if (!path) continue;
    const name = attribute(sheet, 'name') ?? 'Untitled';
    const worksheet = await archive.xml(path);
    const data = child(worksheet, 'sheet', 'sheetData');
    if (!matches(worksheet, 'sheet', 'worksheet') || !data) throw new Error('Invalid Excel worksheet.');
    let started = false;
    let rowNumber = 0;
    for (const row of data.children) {
      if (!matches(row, 'sheet', 'row')) continue;
      rowNumber = Number(attribute(row, 'r') ?? rowNumber + 1);
      let column = 0;
      let hasCells = false;
      for (const cell of row.children) {
        if (!matches(cell, 'sheet', 'c')) continue;
        column++;
        const value = cellText(cell, sharedStrings);
        if (!value) continue;
        if (!started) output.add(`Sheet: ${name}`, '\n\n');
        const address = attribute(cell, 'r') ?? `row ${rowNumber}, column ${column}`;
        const singleLine = value.replace(/[\t\r\n]/g, character => JSON.stringify(character).slice(1, -1));
        output.add(address + ': ' + singleLine, hasCells ? '\t' : '\n');
        hasCells = true;
        started = true;
      }
    }
  }
}

async function readPowerPoint(archive: OfficePackage, part: string, output: DocumentText): Promise<void> {
  const presentation = await archive.xml(part);
  if (!matches(presentation, 'slides', 'presentation')) throw new Error('Invalid PowerPoint presentation.');
  const relationships = await archive.relationships(part);
  let slideNumber = 0;
  for (const slideId of descendants(presentation, 'slides', 'sldId')) {
    slideNumber++;
    const id = attribute(slideId, 'id', 'reference');
    const path = id && relationshipPart(relationships, part, 'slide', id);
    if (!path) throw new Error('Missing PowerPoint slide.');
    const slide = await archive.xml(path);
    if (!matches(slide, 'slides', 'sld')) throw new Error('Invalid PowerPoint slide.');
    let started = false;
    for (const paragraph of descendants(slide, 'drawing', 'p')) {
      const text = paragraph.children.map(item =>
        matches(item, 'drawing', 'br') ? '\n' : child(item, 'drawing', 't')?.text ?? '',
      ).join('').trim();
      if (!text) continue;
      if (!started) output.add(`Slide ${slideNumber}`, '\n\n');
      started = true;
      output.add(text, '\n');
    }
  }
}

const readers = { '.docx': readWord, '.xlsx': readExcel, '.pptx': readPowerPoint };

export async function officeText(bytes: Uint8Array, extension: OfficeExtension): Promise<string> {
  const output = new DocumentText();
  try {
    await OfficePackage.read(bytes, async archive => {
      const part = relationshipPart(await archive.relationships(''), '', 'officeDocument');
      if (!part) throw new Error('Missing Office document relationship.');
      await readers[extension](archive, part, output);
    });
  } catch (error) {
    if (error instanceof OfficeReadError) throw error;
    throw new Error(`Could not read this Office file. Check that it opens as ${extension} and is free of password protection.`, { cause: error });
  }
  return output.toString();
}
