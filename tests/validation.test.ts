import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AttachmentStore } from '../electron/attachments';
import {
  excerptDocument, isExternalUrl, isRequestId, validateAttachmentPath, validateConversation, validateImageName,
  validateImagePayload, validateMessageAudio, validateMessageImages, validateMessages, withAttachments,
} from '../electron/validation';
import { fitConversation } from '../shared/protocol';

describe('validateMessages', () => {
  it('returns a clean copy of valid messages', () => {
    const input = [{ role: 'user', content: 'Hi', extra: true }, { role: 'assistant', content: 'Hello' }, { role: 'user', content: 'Q' }];
    expect(validateMessages(input)).toEqual([
      { role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello' }, { role: 'user', content: 'Q' },
    ]);
  });

  it.each([
    ['not an array', 'hello'],
    ['empty', []],
    ['null entry', [null]],
    ['bad role', [{ role: 'system', content: 'x' }]],
    ['non-string content', [{ role: 'user', content: 5 }]],
    ['blank latest message', [{ role: 'user', content: '   ' }]],
    ['last message from assistant', [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]],
  ])('rejects malformed input: %s', (_label, input) => {
    expect(() => validateMessages(input)).toThrow('Invalid chat request');
  });

  it('rejects conversations over the message or character limits', () => {
    const many = Array.from({ length: 101 }, () => ({ role: 'user', content: 'x' }));
    expect(() => validateMessages(many)).toThrow('too long');
    expect(() => validateMessages([{ role: 'user', content: 'x'.repeat(100_001) }])).toThrow('too long');
  });
});

describe('validateConversation', () => {
  it('returns valid messages and keeps their raw images so they survive trimming', () => {
    const images = [{ name: 'chart.png', mime: 'image/jpeg', data: new Uint8Array([0xff, 0xd8, 0xff]) }];
    const input = [
      { role: 'user', content: 'What is this?', images },
      { role: 'assistant', content: 'A trend.' },
      { role: 'user', content: 'And now?' },
    ];
    expect(validateConversation(input)).toEqual(input);
  });

  it.each([
    ['not an array', 'hello'],
    ['empty', []],
    ['null entry', [null]],
    ['bad role', [{ role: 'system', content: 'x' }]],
    ['non-string content', [{ role: 'user', content: 5 }]],
    ['blank latest message', [{ role: 'user', content: '   ' }]],
    ['last message from assistant', [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]],
  ])('rejects malformed input: %s', (_label, input) => {
    expect(() => validateConversation(input)).toThrow('Invalid chat request');
  });

  it('accepts conversations over the limits (fitConversation trims them instead)', () => {
    const many = Array.from({ length: 150 }, () => ({ role: 'user', content: 'x' }));
    expect(validateConversation(many)).toHaveLength(150);
  });
});

describe('fitConversation', () => {
  it('keeps recent turns starting on a user message when limits are exceeded', () => {
    const turns = Array.from({ length: 104 }, (_, idx) => ({
      role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `msg-${idx}`,
    }));
    // Append a final user turn (total 105 messages).
    turns.push({ role: 'user', content: 'latest' });
    const fitted = fitConversation(turns);
    expect(fitted.messages.length).toBeLessThanOrEqual(100);
    expect(fitted.messages[0].role).toBe('user');
    expect(fitted.messages.at(-1)?.content).toBe('latest');
    expect(fitted.trimmed).toBeGreaterThan(0);
  });

  it('rejects a single message exceeding 100,000 characters', () => {
    expect(() => fitConversation([{ role: 'user', content: 'x'.repeat(100_001) }]))
      .toThrow('under 100,000 characters');
  });
});

describe('request helpers', () => {
  it('validates request ids', () => {
    expect(isRequestId('abc')).toBe(true);
    expect(isRequestId('')).toBe(false);
    expect(isRequestId(42)).toBe(false);
    expect(isRequestId('x'.repeat(101))).toBe(false);
  });

  it('accepts absolute PDF, Office and supported plain-text research paths', () => {
    for (const name of ['paper.pdf', 'notes.txt', 'study.md', 'results.csv', 'refs.bib', 'draft.tex', 'data.json', 'letter.DOCX', 'book.xlsx', 'slides.pptx']) {
      const path = resolve(name);
      expect(validateAttachmentPath(path)).toBe(path);
    }
    expect(() => validateAttachmentPath('paper.pdf')).toThrow('saved on this computer');
    expect(() => validateAttachmentPath(42)).toThrow('saved on this computer');
    expect(() => validateAttachmentPath(resolve('a\0.txt'))).toThrow('saved on this computer');
    expect(() => validateAttachmentPath(resolve('notes.doc'))).toThrow('Drop a PDF, Office file');
  });

  it('allows only web and mail links to open externally', () => {
    expect(isExternalUrl('https://example.com/paper?id=1')).toBe(true);
    expect(isExternalUrl('http://example.com')).toBe(true);
    expect(isExternalUrl('mailto:someone@example.com')).toBe(true);
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'ms-settings:', 'https://user:pw@example.com', 'not a url', 42, 'https://' + 'a'.repeat(2050)]) {
      expect(isExternalUrl(url)).toBe(false);
    }
  });

  it('places <=60k attachments on the first user message so multi-turn prefixes stay cacheable', () => {
    const turn1 = [{ role: 'user' as const, content: 'First' }];
    const turn2 = [...turn1, { role: 'assistant' as const, content: 'Ok' }, { role: 'user' as const, content: 'Summarize' }];
    const docs = [{ name: 'a.txt', text: 'Body' }];

    expect(withAttachments(turn2, [])).toBe(turn2);
    const req1 = withAttachments(turn1, docs);
    const req2 = withAttachments(turn2, docs);
    expect(req1[0].content).toBe('Attached source material (JSON):\n[{"name":"a.txt","text":"Body"}]\n\nUser request:\nFirst');
    expect(req2[0]).toEqual(req1[0]);
    expect(req2.slice(1)).toEqual(turn2.slice(1));
  });

  it('selects query-relevant excerpts in document order when attachments exceed the prompt budget', () => {
    const pages = Array.from({ length: 10 }, (_, idx) =>
      `Page ${idx + 1}\n` + (idx === 7 ? 'mitochondrial biogenesis findings '.repeat(30) : 'background filler text '.repeat(40)),
    ).join('\n\n');
    const excerpt = excerptDocument(pages, 'What are the mitochondrial biogenesis findings?', 3_000);
    expect(excerpt.length).toBeLessThanOrEqual(3_000);
    expect(excerpt).toContain('Page 1\n');
    expect(excerpt).toContain('Page 8\n');
    expect(excerpt.indexOf('Page 1\n')).toBeLessThan(excerpt.indexOf('Page 8\n'));

    const messages = [{ role: 'user' as const, content: 'mitochondrial biogenesis' }];
    const withExcerpts = withAttachments(messages, [{ name: 'big.pdf', text: pages }], 3_000);
    expect(withExcerpts[0].content).toContain('"excerpted":true');
    expect(withExcerpts[0].content).toContain('Page 8');
  });
});

describe('AttachmentStore', () => {
  it('enforces count and character limits and flags >60k documents as excerpted', () => {
    const store = new AttachmentStore();
    expect(store.add('a.txt', 'x'.repeat(50_000), '/docs/a.txt')).toMatchObject({ name: 'a.txt', characters: 50_000 });
    expect(store.add('large.pdf', 'y'.repeat(80_000), '/docs/large.pdf'))
      .toMatchObject({ name: 'large.pdf', characters: 80_000, excerpted: true });
    expect(() => store.add('too-big.pdf', 'z'.repeat(300_001), '/docs/too-big.pdf')).toThrow('limit reached');
    store.clear();
    for (let index = 0; index < 10; index++) store.add(index + '.txt', 'z', '/docs/' + index + '.txt');
    expect(() => store.add('extra.txt', 'z', '/docs/extra.txt')).toThrow('limit reached');
    expect(store.list()).toHaveLength(10);
    store.clear();
    expect(store.list()).toEqual([]);
  });

  it('rejects the same file twice but numbers different files that share a name', () => {
    const store = new AttachmentStore();
    store.add('notes.txt', 'one', '/a/notes.txt');
    expect(() => store.add('notes.txt', 'again', '/a/notes.txt')).toThrow('already attached');
    const second = store.add('notes.txt', 'two', '/b/notes.txt');
    expect(second.name).toBe('notes (2).txt');
    expect(store.add('notes.txt', 'three', '/c/notes.txt').name).toBe('notes (3).txt');
    store.remove(second.id);
    expect(store.add('notes.txt', 'four', '/d/notes.txt').name).toBe('notes (2).txt');
    expect(store.add('README', 'x', '/a/README').name).toBe('README');
    expect(store.add('README', 'y', '/b/README').name).toBe('README (2)');
    expect(store.list().map(item => item.name)).toEqual(['notes.txt', 'notes (3).txt', 'notes (2).txt', 'README', 'README (2)']);
  });

  it('releases pending capacity and retains recent sent text under its original ID', () => {
    const store = new AttachmentStore();
    const first = store.add('notes.txt', 'original', '/a/notes.txt');
    store.markSent([first.id]);
    const second = store.add('notes.txt', 'updated', '/a/notes.txt');
    expect(second.name).toBe(first.name);
    expect(second.id).not.toBe(first.id);
    expect(store.list()).toContainEqual({ id: first.id, name: first.name, text: 'original' });

    for (let index = 0; index < 10; index++) {
      const next = store.add('next.txt', 'z', '/docs/next.txt');
      store.markSent([next.id]);
    }
    expect(store.list().some(item => item.id === first.id)).toBe(false);
    expect(store.list()).toContainEqual({ id: second.id, name: second.name, text: 'updated' });
  });
});

const jpeg = (length = 100) => {
  const data = new Uint8Array(length);
  data.set([0xff, 0xd8, 0xff, 0xe0]);
  return data;
};
const image = (overrides: Record<string, unknown> = {}) => ({ mime: 'image/jpeg', data: jpeg(), width: 640, height: 480, ...overrides });

describe('image attachments', () => {
  it('accepts image paths and validates renderer-encoded JPEG payloads', () => {
    expect(validateAttachmentPath(resolve('/photos/chart.PNG'))).toBe(resolve('/photos/chart.PNG'));
    expect(validateImagePayload(image())).toMatchObject({ mime: 'image/jpeg', width: 640, height: 480 });
    expect(() => validateImagePayload(image({ mime: 'image/png' }))).toThrow('could not be prepared');
    expect(() => validateImagePayload(image({ data: 'not bytes' }))).toThrow('could not be prepared');
    expect(() => validateImagePayload(image({ data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0]) }))).toThrow('could not be prepared');
    expect(() => validateImagePayload(image({ width: 5000 }))).toThrow('could not be prepared');
    expect(() => validateImagePayload(image({ height: 1.5 }))).toThrow('could not be prepared');
    expect(() => validateImagePayload(image({ data: jpeg(3 * 1024 * 1024 + 1) }))).toThrow('too large');
    expect(() => validateImagePayload(null)).toThrow('could not be prepared');
  });

  it('cleans names of pasted images', () => {
    expect(validateImageName('  Pasted   image.jpg ')).toBe('Pasted image.jpg');
    expect(validateImageName('../../evil/name.jpg')).toBe('....evilname.jpg');
    expect(validateImageName('')).toBe('Pasted image.jpg');
    expect(validateImageName(42)).toBe('Pasted image.jpg');
  });

  it('keeps images on the user turn they were sent with, within per-message and per-request limits', () => {
    const named = (name: string, data = jpeg()) => ({ ...image({ data }), name });
    expect(validateMessageImages([
      { role: 'user', images: [named('chart.png')] },
      { role: 'assistant' },
      { role: 'user', images: [] },
      { role: 'user', images: [named('../a/b.jpg'), image()] },
    ])).toEqual([
      [{ name: 'chart.png', mime: 'image/jpeg', data: Buffer.from(jpeg()).toString('base64') }],
      undefined,
      undefined,
      [expect.objectContaining({ name: '..ab.jpg' }), expect.objectContaining({ name: 'Pasted image.jpg' })],
    ]);
    expect(() => validateMessageImages([{ role: 'assistant', images: [named('a.jpg')] }])).toThrow('Invalid chat request');
    expect(() => validateMessageImages([{ role: 'user', images: 'nope' }])).toThrow('Invalid chat request');
    expect(() => validateMessageImages([{ role: 'user', images: Array.from({ length: 11 }, () => image()) }])).toThrow('Invalid chat request');
    expect(() => validateMessageImages([{ role: 'user', images: [{ ...image(), mime: 'image/png' }] }])).toThrow('could not be prepared');

    const many = Array.from({ length: 6 }, () => ({ role: 'user', images: [image(), image()] }));
    expect(() => validateMessageImages(many)).toThrow('Too many images');
    const big = Array.from({ length: 5 }, () => ({ role: 'user', images: [image({ data: jpeg(3 * 1024 * 1024) })] }));
    expect(() => validateMessageImages(big)).toThrow('Too many images');
    expect(validateMessageImages(big.slice(1))).toHaveLength(4);
  });
});

describe('audio input', () => {
  const data = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01]).toString('base64');
  const payload = { mime: 'audio/webm', data };

  it('accepts one WebM audio payload on the latest user turn', () => {
    expect(validateMessageAudio([{ role: 'user', audio: payload }])).toEqual([payload]);
    expect(validateMessageAudio([{ role: 'user' }])).toEqual([undefined]);
    expect(validateConversation([{ role: 'user', content: 'Voice message', audio: payload }])).toEqual([
      { role: 'user', content: 'Voice message', audio: payload },
    ]);
  });

  it('rejects audio on assistant or earlier turns, malformed base64, wrong MIME, and oversized payloads', () => {
    expect(() => validateMessageAudio([{ role: 'assistant', audio: payload }])).toThrow('Invalid chat request');
    expect(() => validateMessageAudio([{ role: 'user', audio: payload }, { role: 'user' }])).toThrow('Invalid chat request');
    expect(() => validateMessageAudio([{ role: 'user', audio: { ...payload, mime: 'audio/ogg' } }])).toThrow('could not be prepared');
    expect(() => validateMessageAudio([{ role: 'user', audio: { ...payload, data: 'not base64' } }])).toThrow('could not be prepared');
    expect(() => validateMessageAudio([{ role: 'user', audio: { ...payload, data: Buffer.from('not webm').toString('base64') } }]))
      .toThrow('could not be prepared');
    expect(() => validateMessageAudio([{ role: 'user', audio: { ...payload, data: 'A'.repeat(21 * 1024 * 1024) } }]))
      .toThrow('could not be prepared');
  });
});
