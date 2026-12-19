import { extname, isAbsolute } from 'node:path';
import {
  audioLimits, conversationLimits, imageExtensions, imageLimits, isConversationId, maxDocumentNameLength,
  officeExtensions, supportedExtensions, textExtensions,
  type AudioPayload, type ChatMessage, type DocumentReference, type ImagePayload, type Message, type OfficeExtension,
} from '../shared/protocol';

export const limits = {
  /** Maximum file size accepted for extraction. */
  fileBytes: 20 * 1024 * 1024,
  /** Maximum number of PDF pages read. */
  pdfPages: 300,
  /** Maximum attachment characters included directly in a single model prompt. */
  attachmentCharacters: 60_000,
  /** Maximum extracted characters accepted from a single document. */
  documentCharacters: 300_000,
  /** Maximum extracted characters retained across all attached documents. */
  totalAttachmentCharacters: 600_000,
  /** Maximum number of attached documents. */
  attachments: 10,
  /** Maximum number of messages in one conversation request. */
  messages: conversationLimits.messages,
  /** Maximum total characters across conversation messages (excluding attachments). */
  conversationCharacters: conversationLimits.characters,
  /** Maximum characters accepted from a single streamed model response. */
  streamCharacters: 500_000,
  /** Maximum encoded bytes of one image attachment. */
  imageBytes: imageLimits.bytes,
  /** Maximum encoded bytes across all image attachments. */
  totalImageBytes: imageLimits.totalBytes,
};

const supportedSet = new Set<string>(supportedExtensions);
const textSet = new Set<string>(textExtensions);
const imageSet = new Set<string>(imageExtensions);
const unsupportedFile = () => new Error('Drop a PDF, Office file (.docx, .xlsx, .pptx), image, or supported text file.');

const invalidRequest = () => new Error('Invalid chat request. Start a new chat and try again.');

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isSupportedExtension(filePath: string): boolean {
  return supportedSet.has(extname(filePath).toLowerCase());
}

export function isTextExtension(filePath: string): boolean {
  return textSet.has(extname(filePath).toLowerCase());
}

export function officeExtension(filePath: string): OfficeExtension | undefined {
  const extension = extname(filePath).toLowerCase();
  return officeExtensions.find(candidate => candidate === extension);
}

export function isImageExtension(filePath: string): boolean {
  return imageSet.has(extname(filePath).toLowerCase());
}

/**
 * Validates an untrusted image payload from the renderer: a JPEG (checked by its magic bytes) within
 * the size limit, with plausible dimensions. The main process never decodes image bytes itself.
 */
export function validateImagePayload(value: unknown): ImagePayload {
  const invalid = () => new Error('That image could not be prepared. Try a PNG or JPEG file.');
  if (!isRecord(value) || value.mime !== 'image/jpeg' || !(value.data instanceof Uint8Array)) throw invalid();
  const { data, width, height } = value;
  const dimension = (side: unknown): side is number =>
    typeof side === 'number' && Number.isInteger(side) && side >= 1 && side <= imageLimits.maxSide;
  if (!dimension(width) || !dimension(height)) throw invalid();
  if (data.byteLength > limits.imageBytes) throw new Error('This image is too large even after resizing. Try a smaller image.');
  if (data.byteLength < 4 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) throw invalid();
  return { mime: 'image/jpeg', data: new Uint8Array(data), width, height };
}

/**
 * Validates the images carried by (already fitted) chat messages and converts them to base64 for
 * the provider. Only user turns may carry images; per-message and per-request limits are enforced.
 */
export function validateMessageImages(
  messages: readonly { role: string; images?: unknown }[],
): ({ name: string; mime: string; data: string }[] | undefined)[] {
  let count = 0;
  let bytes = 0;
  return messages.map(message => {
    if (message.images === undefined) return undefined;
    if (message.role !== 'user' || !Array.isArray(message.images) || message.images.length > imageLimits.perMessage) {
      throw invalidRequest();
    }
    if (!message.images.length) return undefined;
    return message.images.map(item => {
      const payload = validateImagePayload(item);
      count++;
      bytes += payload.data.byteLength;
      if (count > imageLimits.perRequest || bytes > imageLimits.totalBytes) {
        throw new Error('Too many images in this conversation. Start a new chat or remove some images.');
      }
      return {
        name: validateImageName(isRecord(item) ? item.name : undefined),
        mime: payload.mime,
        data: Buffer.from(payload.data).toString('base64'),
      };
    });
  });
}

/**
 * Validates a renderer-recorded WebM payload. Voice input is accepted only on the latest user turn;
 * older conversations keep a plain "Voice message" marker instead of retaining raw recordings.
 */
export function validateMessageAudio(
  messages: readonly { role: string; audio?: unknown }[],
): (AudioPayload | undefined)[] {
  const maxBase64Length = Math.ceil(audioLimits.bytes / 3) * 4;
  const base64Pattern = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
  return messages.map((message, index) => {
    if (message.audio === undefined) return undefined;
    const invalid = () => new Error('That voice message could not be prepared. Try recording it again.');
    if (index !== messages.length - 1 || message.role !== 'user') throw invalidRequest();
    if (!isRecord(message.audio) || message.audio.mime !== 'audio/webm' || typeof message.audio.data !== 'string') throw invalid();
    const { data } = message.audio;
    if (!data.length || data.length > maxBase64Length || !base64Pattern.test(data)) throw invalid();
    const bytes = Buffer.from(data, 'base64');
    if (!bytes.length || bytes.byteLength > audioLimits.bytes || bytes.toString('base64') !== data ||
        bytes[0] !== 0x1a || bytes[1] !== 0x45 || bytes[2] !== 0xdf || bytes[3] !== 0xa3) throw invalid();
    return { mime: 'audio/webm', data };
  });
}

export function validateMessageDocuments(
  messages: readonly { role: string; documents?: unknown }[],
): DocumentReference[][] {
  return messages.map(({ role, documents }) => {
    if (documents === undefined) return [];
    if (role !== 'user' || !Array.isArray(documents) || documents.length > limits.attachments) throw invalidRequest();
    return documents.map(item => {
      if (!isRecord(item) || !isConversationId(item.id) ||
          typeof item.name !== 'string' || !item.name.trim() || item.name.length > maxDocumentNameLength) throw invalidRequest();
      return { id: item.id, name: item.name };
    });
  });
}

/** Validates the display name of an image (pasted images get a default name). */
export function validateImageName(value: unknown): string {
  if (typeof value !== 'string') return 'Pasted image.jpg';
  const name = value.replace(/[\\/\0]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return name || 'Pasted image.jpg';
}

/** Validates an untrusted chat request from the renderer and returns a clean copy. */
export function validateMessages(value: unknown): Message[] {
  if (!Array.isArray(value) || !value.length) throw invalidRequest();
  const messages = value.map((item): Message => {
    if (!isRecord(item)) throw invalidRequest();
    const { role, content } = item;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') throw invalidRequest();
    return { role, content };
  });
  const latest = messages.at(-1)!;
  if (latest.role !== 'user' || !latest.content.trim()) throw invalidRequest();
  const characters = messages.reduce((total, message) => total + message.content.length, 0);
  if (messages.length > limits.messages || characters > limits.conversationCharacters) {
    throw new Error('This conversation is too long. Start a new chat.');
  }
  return messages;
}

/**
 * Keeps each message's attachment fields through conversation trimming.
 * Attachment payloads are validated after the conversation has been fitted.
 */
export function validateConversation(value: unknown): (Message & { images?: unknown; documents?: unknown; audio?: unknown })[] {
  if (!Array.isArray(value) || !value.length) throw invalidRequest();
  const messages = value.map((item): Message & { images?: unknown; documents?: unknown; audio?: unknown } => {
    if (!isRecord(item)) throw invalidRequest();
    const { role, content, images, documents, audio } = item;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') throw invalidRequest();
    return {
      role, content,
      ...(images !== undefined ? { images } : {}),
      ...(documents !== undefined ? { documents } : {}),
      ...(audio !== undefined ? { audio } : {}),
    };
  });
  const latest = messages.at(-1)!;
  if (latest.role !== 'user' || !latest.content.trim()) throw invalidRequest();
  return messages;
}

export function isRequestId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 100;
}

/** Validates a file path received from the renderer before the main process opens it. */
export function validateAttachmentPath(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 4096 || value.includes('\0') || !isAbsolute(value)) {
    throw new Error('Choose a PDF, Office file, image, or text file saved on this computer.');
  }
  if (!isSupportedExtension(value)) throw unsupportedFile();
  return value;
}

/** Links from model replies may only open in the system browser or mail client. */
export function isExternalUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (url.protocol === 'mailto:') return true;
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function splitSections(text: string, maxChunk = 2_400): string[] {
  const blocks = text.includes('\n\nPage ')
    ? text.split(/\n\n(?=Page \d+\n)/)
    : text.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';
  for (const block of blocks) {
    if (!block) continue;
    if (block.length > maxChunk) {
      if (current) { chunks.push(current); current = ''; }
      for (let offset = 0; offset < block.length; offset += maxChunk) {
        chunks.push(block.slice(offset, offset + maxChunk));
      }
    } else if (current && current.length + 2 + block.length > maxChunk) {
      chunks.push(current);
      current = block;
    } else {
      current = current ? current + '\n\n' + block : block;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function extractTerms(query: string): string[] {
  const matches = query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return [...new Set(matches)].slice(0, 40);
}

/** Selects up to `budget` characters of the most query-relevant sections in document order. */
export function excerptDocument(text: string, query: string, budget: number): string {
  if (text.length <= budget) return text;
  if (budget <= 0) return '';
  const chunks = splitSections(text, Math.min(2_400, Math.max(400, Math.floor(budget / 3))));
  if (chunks.length <= 1) return text.slice(0, budget);

  const terms = extractTerms(query);
  const pageNumbers = new Set((query.match(/\bpage\s+(\d+)\b/gi) ?? []).map(match => match.replace(/\D+/g, '')));
  const docFreq = new Map<string, number>();
  const lowerChunks = chunks.map(chunk => chunk.toLowerCase());
  for (const term of terms) {
    let count = 0;
    for (const lower of lowerChunks) if (lower.includes(term)) count++;
    if (count > 0) docFreq.set(term, count);
  }

  const scored = chunks.map((chunk, index) => {
    const lower = lowerChunks[index];
    let score = index === 0 ? 1_000_000 : 0; // Always include the opening overview/abstract first.
    const pageMatch = /^Page (\d+)\n/.exec(chunk);
    if (pageMatch && pageNumbers.has(pageMatch[1])) score += 500_000;
    for (const term of terms) {
      const df = docFreq.get(term);
      if (!df || !lower.includes(term)) continue;
      let occurrences = 0;
      let pos = 0;
      while ((pos = lower.indexOf(term, pos)) !== -1 && occurrences < 6) {
        occurrences++;
        pos += term.length;
      }
      score += occurrences * Math.log(1 + chunks.length / df);
    }
    return { index, chunk, score };
  });

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  const picked = new Set<number>();
  let used = 0;
  const separator = '\n\n[…]\n\n';
  for (const candidate of scored) {
    const overhead = picked.size === 0 ? 0 : separator.length;
    if (used + overhead + candidate.chunk.length > budget) {
      if (picked.size === 0) return candidate.chunk.slice(0, budget);
      continue;
    }
    picked.add(candidate.index);
    used += overhead + candidate.chunk.length;
  }

  const ordered = [...picked].sort((a, b) => a - b);
  let out = '';
  for (let i = 0; i < ordered.length; i++) {
    const idx = ordered[i];
    if (i > 0) out += ordered[i - 1] + 1 === idx ? '\n\n' : separator;
    out += chunks[idx];
  }
  return out;
}

/**
 * Injects attached source material into the conversation.
 * Places documents on their originating user message, with query-relevant excerpts when needed.
 * Conversation-wide sources go on the first user turn, or on the latest turn when excerpted.
 */
export function withAttachments<T extends ChatMessage>(
  messages: T[],
  attachments: { name: string; text: string; messageIndex?: number }[],
  budget = limits.attachmentCharacters,
): T[] {
  if (!attachments.length || !messages.length) return messages;
  const total = attachments.reduce((sum, item) => sum + item.text.length, 0);
  const overBudget = total > budget;
  const query = messages.filter(message => message.role === 'user').slice(-2).map(message => message.content).join('\n');
  const minPerDoc = Math.min(2_000, Math.floor(budget / attachments.length));
  const allocations = attachments.map(item => overBudget
    ? Math.max(minPerDoc, Math.floor((item.text.length / total) * budget))
    : item.text.length);
  const allocatedSum = allocations.reduce((sum, value) => sum + value, 0);
  if (allocatedSum > budget) {
    const scale = budget / allocatedSum;
    for (let i = 0; i < allocations.length; i++) allocations[i] = Math.floor(allocations[i] * scale);
  }

  const firstUser = messages.findIndex(message => message.role === 'user');
  const defaultIndex = overBudget || firstUser < 0 ? messages.length - 1 : firstUser;
  const sourcesByMessage = new Map<number, { name: string; text: string; excerpted?: boolean }[]>();
  attachments.forEach(({ name, text, messageIndex = defaultIndex }, index) => {
    const sliceBudget = allocations[index];
    const sources = sourcesByMessage.get(messageIndex) ?? [];
    sources.push(text.length <= sliceBudget ? { name, text }
      : { name, excerpted: true, text: excerptDocument(text, query, sliceBudget) });
    sourcesByMessage.set(messageIndex, sources);
  });

  return messages.map((message, index) => {
    const sources = sourcesByMessage.get(index);
    if (!sources) return message;
    const label = overBudget ? 'Attached source material excerpts' : 'Attached source material';
    return { ...message, role: 'user', content: label + ' (JSON):\n' + JSON.stringify(sources) + '\n\nUser request:\n' + message.content };
  });
}
