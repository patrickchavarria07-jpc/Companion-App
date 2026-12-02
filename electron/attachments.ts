import { extname, normalize } from 'node:path';
import type { Attachment, ImagePayload } from '../shared/protocol';
import { limits } from './validation';

const canonicalSource = (source: string) => {
  const clean = normalize(source);
  return process.platform === 'win32' || process.platform === 'darwin' ? clean.toLowerCase() : clean;
};

/** An image ready to send: base64 is computed once when attached, not on every turn. */
export type StoredImage = { name: string; mime: string; data: string; bytes: number; width: number; height: number };

type Item =
  | { kind: 'document'; text: string; source: string }
  | { kind: 'image'; image: Omit<StoredImage, 'name'>; source: string };

/** In-memory store for extracted attachment text and images, owned by the main process. */
export class AttachmentStore {
  private readonly items = new Map<string, Item>();

  get size() { return this.items.size; }

  get characters() {
    return [...this.items.values()].reduce((total, item) => total + (item.kind === 'document' ? item.text.length : 0), 0);
  }

  get imageBytes() {
    return [...this.items.values()].reduce((total, item) => total + (item.kind === 'image' ? item.image.bytes : 0), 0);
  }

  /**
   * Adds a document. `source` identifies the file (its path) so the same file can't be attached twice;
   * different files that share a name get a numbered display name, e.g. `notes (2).txt`.
   */
  add(name: string, text: string, source: string): Attachment {
    this.assertNew(source, 'This document is already attached.');
    if (this.items.size >= limits.attachments ||
        text.length > limits.documentCharacters ||
        this.characters + text.length > limits.totalAttachmentCharacters) {
      throw new Error('Attachment limit reached. Remove a document before adding another.');
    }
    const unique = this.uniqueName(name);
    this.items.set(unique, { kind: 'document', text, source: canonicalSource(source) });
    return text.length > limits.attachmentCharacters
      ? { name: unique, characters: text.length, excerpted: true }
      : { name: unique, characters: text.length };
  }

  /** Adds an image. `source` is the file path, or a content hash for pasted images. */
  addImage(name: string, image: ImagePayload, source: string): Attachment {
    this.assertNew(source, 'This image is already attached.');
    if (this.items.size >= limits.attachments) {
      throw new Error('Attachment limit reached. Remove a file before adding another.');
    }
    if (image.data.byteLength > limits.imageBytes || this.imageBytes + image.data.byteLength > limits.totalImageBytes) {
      throw new Error('Image limit reached. Remove an image before adding another.');
    }
    const unique = this.uniqueName(name);
    const { mime, width, height } = image;
    this.items.set(unique, {
      kind: 'image',
      source: canonicalSource(source),
      image: { mime, width, height, bytes: image.data.byteLength, data: Buffer.from(image.data).toString('base64') },
    });
    return { name: unique, characters: 0, kind: 'image', width, height };
  }

  remove(name: string) { this.items.delete(name); }

  clear() { this.items.clear(); }

  /** Attached documents' text, in the order they were attached. */
  list() {
    return [...this.items].flatMap(([name, item]) => (item.kind === 'document' ? [{ name, text: item.text }] : []));
  }

  /** Attached images, in the order they were attached. */
  images(): StoredImage[] {
    return [...this.items].flatMap(([name, item]) => (item.kind === 'image' ? [{ name, ...item.image }] : []));
  }

  private assertNew(source: string, message: string) {
    const normalized = canonicalSource(source);
    if ([...this.items.values()].some(item => item.source === normalized)) throw new Error(message);
  }

  private uniqueName(name: string) {
    if (!this.items.has(name)) return name;
    const extension = extname(name);
    const stem = name.slice(0, name.length - extension.length);
    let index = 2;
    while (this.items.has(`${stem} (${index})${extension}`)) index++;
    return `${stem} (${index})${extension}`;
  }
}
