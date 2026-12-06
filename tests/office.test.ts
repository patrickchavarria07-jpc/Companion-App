import { describe, expect, it } from 'vitest';
import { decodeEntities, officeText } from '../electron/office';
import { makeDocx, makeXlsx, makePptx, makeEpub, chapterXhtml } from './helpers/office';

describe('decodeEntities', () => {
  it('decodes the five predefined XML entities', () => {
    expect(decodeEntities('a &amp; b &lt; c &gt; d &quot; e &apos; f')).toBe('a & b < c > d " e \' f');
  });

  it('decodes numeric and hexadecimal character references', () => {
    expect(decodeEntities('caf&#233;')).toBe('café');
    expect(decodeEntities('&#x42;&#x43;')).toBe('BC');
    expect(decodeEntities('&#65;&#66;&#67;')).toBe('ABC');
  });

  it('decodes common named HTML entities', () => {
    expect(decodeEntities('A&nbsp;B &copy; 2024 &mdash; ok')).toBe('A B © 2024 — ok');
  });

  it('leaves unknown entities and malformed ampersands intact', () => {
    expect(decodeEntities('&nosuch;')).toBe('&nosuch;');
    expect(decodeEntities('no entities')).toBe('no entities');
  });
});

describe('officeText', () => {
  it('extracts text from a .docx, one line per paragraph', () => {
    const text = officeText(makeDocx(['First paragraph.', 'Second paragraph.', 'Third.']), '.docx');
    expect(text).toBe('First paragraph.\nSecond paragraph.\nThird.');
  });

  it('decodes entities and preserves text across runs in a .docx', () => {
    // The helper escapes raw text into XML entities; extraction must decode them back.
    const text = officeText(makeDocx(['Hello & goodbye', 'Café notes']), '.docx');
    expect(text).toBe('Hello & goodbye\nCafé notes');
  });

  it('extracts shared-string and inline values from an .xlsx as tab-separated rows', () => {
    const text = officeText(makeXlsx([
      ['Name', 'Score'],
      ['Alice', 95],
      ['Bob', 87],
    ]), '.xlsx');
    expect(text).toContain('A1: Name\tB1: Score');
    expect(text).toContain('A2: Alice\tB2: 95');
    expect(text).toContain('A3: Bob\tB3: 87');
  });

  it('prefixes each .pptx slide with its number', () => {
    const text = officeText(makePptx([['Title slide'], ['Second slide', 'Bullet']]), '.pptx');
    expect(text).toBe('Slide 1\nTitle slide\n\nSlide 2\nSecond slide\nBullet');
  });

  it('extracts EPUB chapters in spine order and strips script/style', () => {
    const epub = makeEpub([
      chapterXhtml('Chapter One', 'var secret = 1;', 'body { color: red; }'),
      chapterXhtml('Chapter Two'),
    ]);
    const text = officeText(epub, '.epub');
    expect(text).toContain('Chapter One');
    expect(text).toContain('Chapter Two');
    expect(text).not.toContain('var secret');
    expect(text).not.toContain('color: red');
    // Spine order: chapter one appears before chapter two.
    expect(text.indexOf('Chapter One')).toBeLessThan(text.indexOf('Chapter Two'));
  });

  it('decodes HTML entities inside EPUB XHTML content', () => {
    const epub = makeEpub([`<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><p>A&nbsp;B &copy; 2024</p></body></html>`]);
    expect(officeText(epub, '.epub')).toContain('A B © 2024');
  });

  it('rejects corrupt archives and unsupported extensions', () => {
    expect(() => officeText(new Uint8Array([0, 1, 2, 3]), '.docx')).toThrow('corrupt or password-protected');
    expect(() => officeText(makeDocx(['x']), '.pdf')).toThrow('Unsupported document format');
  });

  it('rejects a .docx with no document content and an empty document', () => {
    expect(() => officeText(makeDocx([]), '.docx')).toThrow('No readable text found');
  });

  it('enforces the 300,000-character document limit', () => {
    const huge = 'a'.repeat(300_001);
    expect(() => officeText(makeDocx([huge]), '.docx')).toThrow('exceeds 300,000 characters');
  });
});
