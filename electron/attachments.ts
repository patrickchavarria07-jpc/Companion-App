import { randomUUID } from 'node:crypto';
import { extname, normalize } from 'node:path';
import type { Attachment } from '../shared/protocol';
import { limits } from './validation';

const canonicalSource = (source: string) => {
  const clean = normalize(source);
  return process.platform === 'win32' || process.platform === 'darwin' ? clean.toLowerCase() : clean;
};

/** In-memory store for extracted attachment text, owned by the main process. */
export class AttachmentStore {
  private readonly pending = new Map<string, { name: string; text: string; source: string }>();
  private readonly sent = new Map<string, { name: string; text: string }>();

  add(name: string, text: string, source: string): Attachment {
    const normalized = canonicalSource(source);
    const pending = [...this.pending.values()];
    if (pending.some(item => item.source === normalized)) {
      throw new Error('This document is already attached.');
    }
    if (this.pending.size >= limits.attachments ||
        text.length > limits.documentCharacters ||
        pending.reduce((total, item) => total + item.text.length, text.length) > limits.totalAttachmentCharacters) {
      throw new Error('Attachment limit reached. Remove a document before adding another.');
    }
    const unique = this.uniqueName(name);
    const id = randomUUID();
    this.pending.set(id, { name: unique, text, source: normalized });
    return { id, name: unique, characters: text.length, ...(text.length > limits.attachmentCharacters ? { excerpted: true } : {}) };
  }

  remove(id: string) { this.pending.delete(id); }
  clear() { this.pending.clear(); this.sent.clear(); }
  list() { return [...this.pending, ...this.sent].map(([id, { name, text }]) => ({ id, name, text })); }

  /** Keeps recent sent text available for follow-ups without using the composer's attachment quota. */
  markSent(ids: readonly string[]) {
    for (const id of ids) {
      const item = this.pending.get(id);
      if (!item) continue;
      this.pending.delete(id);
      this.sent.set(id, { name: item.name, text: item.text });
    }
    let characters = 0;
    for (const [index, [id, item]] of [...this.sent].reverse().entries()) {
      characters += item.text.length;
      if (index >= limits.attachments || characters > limits.totalAttachmentCharacters) this.sent.delete(id);
    }
  }

  private uniqueName(name: string) {
    const names = new Set([...this.pending.values()].map(item => item.name));
    if (!names.has(name)) return name;
    const extension = extname(name);
    const stem = name.slice(0, name.length - extension.length);
    let index = 2;
    while (names.has(`${stem} (${index})${extension}`)) index++;
    return `${stem} (${index})${extension}`;
  }
}
