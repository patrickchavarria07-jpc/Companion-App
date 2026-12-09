import { crc32, deflateRawSync } from 'node:zlib';

const base = 'http://schemas.openxmlformats.org/';
export const officeNamespaces = {
  word: base + 'wordprocessingml/2006/main',
  sheet: base + 'spreadsheetml/2006/main',
  slides: base + 'presentationml/2006/main',
  drawing: base + 'drawingml/2006/main',
  reference: base + 'officeDocument/2006/relationships',
};

export function officeRelationships(entries: [string, string, string][]): string {
  return '<Relationships xmlns="' + base + 'package/2006/relationships">'
    + entries.map(([id, type, target]) => `<Relationship Id="${id}" Type="${officeNamespaces.reference}/${type}" Target="${target}"/>`).join('')
    + '</Relationships>';
}

export function officePackage(mainPart: string, parts: Record<string, string>): Buffer {
  const entries = Object.entries({
    '_rels/.rels': officeRelationships([['main', 'officeDocument', mainPart]]),
    ...parts,
  });
  const local: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [path, xml] of entries) {
    const name = Buffer.from(path);
    const bytes = Buffer.from(xml);
    const data = deflateRawSync(bytes);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // Minimum ZIP version
    common.writeUInt16LE(8, 4); // Deflate
    common.writeUInt32LE(crc32(bytes), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(bytes.length, 18);
    common.writeUInt16LE(name.length, 22);

    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    common.copy(header, 4);
    local.push(header, name, data);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    common.copy(entry, 6);
    entry.writeUInt32LE(offset, 42);
    directory.push(entry, name);
    offset += header.length + name.length + data.length;
  }
  const index = Buffer.concat(directory);
  const footer = Buffer.alloc(22);
  footer.writeUInt32LE(0x06054b50);
  footer.writeUInt16LE(entries.length, 8);
  footer.writeUInt16LE(entries.length, 10);
  footer.writeUInt32LE(index.length, 12);
  footer.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, index, footer]);
}
