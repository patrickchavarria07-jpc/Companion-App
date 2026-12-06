import { zipSync, strToU8 } from 'fflate';

/** Builds a minimal `.docx` with the given paragraph texts. */
export function makeDocx(paragraphs: string[]): Uint8Array {
  const body = paragraphs
    .map(text => `<w:p xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`)
    .join('');
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
  return zipSync({ 'word/document.xml': strToU8(document), '[Content_Types].xml': strToU8(contentTypes) });
}

/** Builds a minimal `.xlsx` with one sheet and the given rows (arrays of cell values). */
export function makeXlsx(rows: (string | number)[][]): Uint8Array {
  const shared: string[] = [];
  const sharedIndex = new Map<string, number>();
  const sheetRows = rows.map((row, rowIndex) => {
    const cells = row.map((value, colIndex) => {
      const ref = `${String.fromCharCode(65 + colIndex)}${rowIndex + 1}`;
      const text = String(value);
      if (typeof value === 'string' && !sharedIndex.has(text)) {
        sharedIndex.set(text, shared.length);
        shared.push(text);
      }
      const index = sharedIndex.get(text);
      if (index !== undefined) {
        return `<c r="${ref}" t="s"><v>${index}</v></c>`;
      }
      return `<c r="${ref}"><v>${text}</v></c>`;
    });
    return `<row r="${rowIndex + 1}">${cells.join('')}</row>`;
  });
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows.join('')}</sheetData></worksheet>`;
  const sharedXml = shared.length
    ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${shared.map(text => `<si><t>${escapeXml(text)}</t></si>`).join('')}</sst>`
    : '';
  const files: Record<string, Uint8Array> = {
    'xl/worksheets/sheet1.xml': strToU8(sheet),
    '[Content_Types].xml': strToU8(`<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`),
  };
  if (sharedXml) files['xl/sharedStrings.xml'] = strToU8(sharedXml);
  return zipSync(files);
}

/** Builds a minimal `.pptx` with the given slide texts (each slide's paragraphs). */
export function makePptx(slides: string[][]): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`),
  };
  slides.forEach((paragraphs, index) => {
    const body = paragraphs
      .map(text => `<a:p><a:r><a:t>${escapeXml(text)}</a:t></a:r></a:p>`)
      .join('');
    const slide = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody>${body}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
    files[`ppt/slides/slide${index + 1}.xml`] = strToU8(slide);
  });
  return zipSync(files);
}

/** Builds a minimal EPUB with the given chapter XHTML texts, in spine order. */
export function makeEpub(chapters: string[]): Uint8Array {
  const manifest = chapters
    .map((_, index) => `<item id="ch${index + 1}" href="chapter${index + 1}.xhtml" media-type="application/xhtml+xml"/>`)
    .join('');
  const spine = chapters.map((_, index) => `<itemref idref="ch${index + 1}"/>`).join('');
  const opf = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Test</dc:title></metadata>
<manifest>${manifest}</manifest>
<spine>${spine}</spine>
</package>`;
  const files: Record<string, Uint8Array> = {
    'mimetype': strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`),
    'content.opf': strToU8(opf),
  };
  chapters.forEach((html, index) => {
    files[`chapter${index + 1}.xhtml`] = strToU8(html);
  });
  return zipSync(files);
}

/** Builds an XHTML chapter document with the given text and optional script/style content. */
export function chapterXhtml(text: string, script = '', style = ''): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter</title>${style ? `<style>${style}</style>` : ''}${script ? `<script>${script}</script>` : ''}</head><body><h1>${escapeXml(text)}</h1><p>Body &amp; more.</p></body></html>`;
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
