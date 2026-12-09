import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { extract } from '../electron/documents';
import { officeText } from '../electron/office';
import { officePackage, officeRelationships, officeNamespaces } from './helpers/office';

let dir: string;
const neverPdf = () => Promise.reject(new Error('PDF reader should not be called'));
const readers = { pdf: neverPdf, office: officeText };

beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'buddy-docs-')); });
afterAll(async () => { await rm(dir, { recursive: true, force: true }); });

async function file(name: string, data: string | Uint8Array) {
  const path = join(dir, name);
  await writeFile(path, data);
  return path;
}

describe('extract', () => {
  it('reads UTF-8 text and common research file extensions', async () => {
    expect(await extract(await file('notes.txt', '\uFEFF  Hello, wörld  \n'), readers))
      .toEqual({ name: 'notes.txt', text: 'Hello, wörld' });
    expect((await extract(await file('paper.md', '# Abstract\n\nBody'), readers)).text).toBe('# Abstract\n\nBody');
    expect((await extract(await file('data.csv', 'col1,col2\n1,2\n'), readers)).text).toBe('col1,col2\n1,2');
    expect((await extract(await file('refs.bib', '@article{k, title={T}}'), readers)).text).toBe('@article{k, title={T}}');
    expect((await extract(await file('draft.tex', '\\section{Intro}'), readers)).text).toBe('\\section{Intro}');
  });

  it('detects UTF-16 byte-order marks', async () => {
    const le = new Uint8Array([0xff, 0xfe, ...Buffer.from('Hi there', 'utf16le')]);
    expect((await extract(await file('le.txt', le), readers)).text).toBe('Hi there');
    const be = Buffer.from('Hi', 'utf16le').swap16();
    expect((await extract(await file('be.txt', new Uint8Array([0xfe, 0xff, ...be])), readers)).text).toBe('Hi');
  });

  it('rejects text that is not valid UTF-8', async () => {
    await expect(extract(await file('latin1.txt', new Uint8Array([0x63, 0x61, 0x66, 0xe9])), readers))
      .rejects.toThrow('Save the text file as UTF-8');
  });

  it('rejects unsupported extensions, missing files, and oversized files', async () => {
    await expect(extract(await file('archive.doc', 'PK..'), readers)).rejects.toThrow('Drop a PDF, Office file');
    // Images go through the renderer-encoded image path, never the PDF/text extractor.
    await expect(extract(await file('photo.png', 'PNG'), readers)).rejects.toThrow('Drop a PDF, Office file');
    await expect(extract(join(dir, 'missing.txt'), readers)).rejects.toThrow('Could not open that file.');
    const big = await file('big.txt', '');
    await truncate(big, 20 * 1024 * 1024 + 1);
    await expect(extract(big, readers)).rejects.toThrow('under 20 MB');
  });

  it('accepts documents over 60k up to 300k characters and rejects empty or >300k documents', async () => {
    await expect(extract(await file('blank.txt', '   \n'), readers)).rejects.toThrow('No readable text');
    const medium = await extract(await file('paper-80k.txt', 'a'.repeat(80_000)), readers);
    expect(medium.text.length).toBe(80_000);
    await expect(extract(await file('huge.txt', 'a'.repeat(300_001)), readers)).rejects.toThrow('exceeds 300,000 characters');
  });

  it('passes PDF bytes to the injected reader and respects AbortSignal', async () => {
    const readPdf = vi.fn(async (bytes: Uint8Array) => 'Page 1\n' + new TextDecoder().decode(bytes));
    const result = await extract(await file('Paper.PDF', 'pdf-bytes'), { ...readers, pdf: readPdf });
    expect(readPdf).toHaveBeenCalledOnce();
    expect(result).toEqual({ name: 'Paper.PDF', text: 'Page 1\npdf-bytes' });

    const aborted = new AbortController();
    aborted.abort();
    await expect(extract(await file('aborted.txt', 'text'), readers, aborted.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('Office attachments', () => {
  const { word, sheet, slides, drawing, reference } = officeNamespaces;

  it('extracts Word paragraphs, hyperlinks and table text', async () => {
    const part = 'word/document.xml';
    const path = await file('Report.DOCX', officePackage(part, {
      [part]: `<w:document xmlns:w="${word}"><w:body>
        <w:p><w:r><w:t>Résumé &amp; budget</w:t><w:tab/></w:r><w:hyperlink><w:r><w:t>Overview</w:t></w:r></w:hyperlink></w:p>
        <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Approved</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
      </w:body></w:document>`,
    }));
    await expect(extract(path, readers)).resolves.toEqual({ name: 'Report.DOCX', text: 'Résumé & budget\tOverview\n\nApproved' });
  });

  it('reads named Excel sheets in workbook order with cell addresses and formulas', async () => {
    const part = 'xl/workbook.xml';
    const worksheet = (rows: string) => `<worksheet xmlns="${sheet}"><sheetData>${rows}</sheetData></worksheet>`;
    const path = await file('Results.xlsx', officePackage(part, {
      [part]: `<workbook xmlns="${sheet}" xmlns:r="${reference}"><sheets>
        <sheet name="Forecast" sheetId="2" r:id="two"/><sheet name="Actual" sheetId="1" r:id="one"/>
      </sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': officeRelationships([
        ['one', 'worksheet', '/xl/worksheets/sheet1.xml'],
        ['two', 'worksheet', 'worksheets/sheet2.xml'],
        ['strings', 'sharedStrings', 'sharedStrings.xml'],
      ]),
      'xl/sharedStrings.xml': `<sst xmlns="${sheet}"><si><r><t>Net </t></r><r><t>income</t></r></si></sst>`,
      'xl/worksheets/sheet1.xml': worksheet('<row r="5"><c r="A5" t="inlineStr"><is><t>Actual income</t></is></c></row>'),
      'xl/worksheets/sheet2.xml': worksheet('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><f>SUM(3,4)</f><v>7</v></c><c r="D1" t="b"><v>1</v></c></row>'),
    }));
    await expect(extract(path, readers)).resolves.toMatchObject({
      text: 'Sheet: Forecast\nA1: Net income\tC1: =SUM(3,4) (saved: 7)\tD1: TRUE\n\nSheet: Actual\nA5: Actual income',
    });
  });

  it('reads PowerPoint slide text in presentation order', async () => {
    const part = 'ppt/presentation.xml';
    const slide = (text: string) => `<p:sld xmlns:p="${slides}" xmlns:a="${drawing}">
      <p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
    </p:sld>`;
    const path = await file('Brief.pptx', officePackage(part, {
      [part]: `<p:presentation xmlns:p="${slides}" xmlns:r="${reference}"><p:sldIdLst>
        <p:sldId id="257" r:id="two"/><p:sldId id="256" r:id="one"/>
      </p:sldIdLst></p:presentation>`,
      'ppt/_rels/presentation.xml.rels': officeRelationships([
        ['one', 'slide', 'slides/slide1.xml'], ['two', 'slide', 'slides/slide2.xml'],
      ]),
      'ppt/slides/slide1.xml': slide('Questions'),
      'ppt/slides/slide2.xml': slide('Intro &amp; agenda'),
    }));
    await expect(extract(path, readers)).resolves.toMatchObject({ text: 'Slide 1\nIntro & agenda\n\nSlide 2\nQuestions' });
  });

  it('handles unreadable, empty, and over-limit Office files', async () => {
    await expect(extract(await file('broken.docx', 'PK..'), readers)).rejects.toThrow('Could not read this Office file');
    const part = 'word/document.xml';
    const document = (text: string) => officePackage(part, {
      [part]: `<w:document xmlns:w="${word}"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
    });
    await expect(extract(await file('empty.docx', document('')), readers)).rejects.toThrow(/^No readable text found\.$/);
    await expect(extract(await file('max.docx', document('x'.repeat(300_000))), readers)).resolves.toHaveProperty('text.length', 300_000);
    await expect(extract(await file('long.docx', document('x'.repeat(300_001))), readers)).rejects.toThrow('exceeds 300,000 characters');
  });
});
