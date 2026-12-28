import { app } from 'electron';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { isExternalUrl, isRecord, limits } from './validation';
import {
  conversationTitle, imageLimits, isConversationId, maxDocumentNameLength, maxTitleLength,
  type Attachment, type Conversation, type ConversationIndex, type ConversationSummary, type HistoryAttachment,
  type StoredImage, type StoredMessage, type WebSource,
} from '../shared/protocol';

/**
 * Saved conversations live in `<userData>/conversations/`: one `c-<id>.json` file per conversation
 * plus an `index.json` with summaries, so the list can be shown without reading every conversation.
 * The index is a cache: when it is missing or unreadable it is rebuilt from the conversation files.
 */
export const conversationsDir = () => join(app.getPath('userData'), 'conversations');
const indexPath = () => join(conversationsDir(), 'index.json');
const conversationPath = (id: string) => join(conversationsDir(), 'c-' + id + '.json');
/** The single-conversation file used before multiple conversations existed; migrated on first use. */
export const legacyHistoryPath = () => join(app.getPath('userData'), 'history.json');

const maxMessages = limits.messages;
const maxContent = limits.conversationCharacters;
const maxAttachments = limits.attachments;
const maxConversations = 1000;
const maxName = 256;

type StoredIndex = { version: 1; activeId?: string; conversations: ConversationSummary[] };

let queue: Promise<void> = Promise.resolve();
function withLock<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task);
  queue = next.then(() => undefined, () => undefined);
  return next;
}

/** Writes `content` atomically: a temp file is renamed into place so a crash mid-write leaves the old file intact. */
export async function atomicWrite(file: string, content: string) {
  await rm(file + '.tmp', { force: true }).catch(() => {});
  await writeFile(file + '.tmp', content, { mode: 0o600 });
  await rename(file + '.tmp', file);
}

const finiteTime = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;

function cleanTitle(value: unknown): string {
  if (typeof value !== 'string') return '';
  const title = value.replace(/\s+/g, ' ').trim();
  return title.length > maxTitleLength ? title.slice(0, maxTitleLength - 1).trimEnd() + '…' : title;
}

function parseMessage(value: unknown): StoredMessage | undefined {
  if (!isRecord(value)) return undefined;
  const { id, role, content, sources, images, documents, search } = value;
  if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string' ||
      content.length > (role === 'assistant' ? limits.streamCharacters : maxContent)) return undefined;
  const safeId = typeof id === 'string' && id.length <= 100 ? id : randomUUID();
  let safeSources: WebSource[] | undefined;
  if (Array.isArray(sources)) {
    safeSources = [];
    for (const item of sources) {
      if (isRecord(item) && typeof item.url === 'string' && item.url.length <= 2048 &&
          isExternalUrl(item.url) &&
          typeof item.title === 'string' && item.title.length <= 200) {
        safeSources.push({ url: item.url, title: item.title });
      }
    }
    if (!safeSources.length) safeSources = undefined;
  }
  const safeImages = role === 'user' ? parseImages(images) : undefined;
  const safeDocuments = role === 'user' && Array.isArray(documents)
    ? documents.map(parseMessageDocument).filter((item): item is Attachment => Boolean(item)).slice(0, maxAttachments)
    : [];
  return {
    id: safeId, role, content, ...(role === 'user' && search === true ? { search: true } : {}), ...(safeSources ? { sources: safeSources } : {}), ...(safeImages ? { images: safeImages } : {}),
    ...(safeDocuments.length ? { documents: safeDocuments } : {}),
  };
}

/** Image metadata saved with a user message (the picture itself is never written to disk). */
function parseImages(value: unknown): StoredImage[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const side = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= imageLimits.maxSide ? n : 1);
  const images = value
    .filter((item): item is Record<string, unknown> => isRecord(item) && typeof item.name === 'string' && Boolean(item.name.trim()))
    .slice(0, imageLimits.perMessage)
    .map(item => ({ name: String(item.name).trim().slice(0, maxName), width: side(item.width), height: side(item.height) }));
  return images.length ? images : undefined;
}

function parseAttachment(value: unknown, nameLimit = maxName): HistoryAttachment | undefined {
  if (!isRecord(value)) return undefined;
  const { name, characters, excerpted, kind } = value;
  // Images used to be listed as attachments; they now live on the message they were sent with.
  if (kind === 'image' || typeof name !== 'string' || !name.trim() || name.length > nameLimit) return undefined;
  const chars = typeof characters === 'number' && Number.isFinite(characters) && characters >= 0 ? Math.floor(characters) : 0;
  return { name: name.trim(), characters: chars, ...(excerpted === true ? { excerpted: true } : {}) };
}

function parseMessageDocument(value: unknown): Attachment | undefined {
  if (!isRecord(value) || !isConversationId(value.id)) return undefined;
  const document = parseAttachment(value, maxDocumentNameLength);
  return document && { ...document, id: value.id };
}

function parseContent(value: Record<string, unknown>) {
  const messages = Array.isArray(value.messages)
    ? value.messages.map(parseMessage).filter((message): message is StoredMessage => Boolean(message)).slice(-maxMessages)
    : [];
  const attachments = Array.isArray(value.attachments)
    ? value.attachments.map(item => parseAttachment(item)).filter((item): item is HistoryAttachment => Boolean(item)).slice(0, maxAttachments)
    : [];
  return { messages, attachments };
}

/**
 * Normalizes untrusted conversation JSON. Malformed fields are dropped or defaulted, and a
 * conversation without any messages is treated as "nothing to keep".
 */
export function parseConversation(value: unknown, now = Date.now()): Conversation | undefined {
  if (!isRecord(value) || value.version !== 2 || !isConversationId(value.id)) return undefined;
  const { messages, attachments } = parseContent(value);
  if (!messages.length) return undefined;
  const savedAt = finiteTime(value.savedAt, now);
  return {
    version: 2,
    id: value.id,
    ...(value.mode === 'agent' ? { mode: 'agent' as const } : {}),
    title: cleanTitle(value.title) || conversationTitle(messages),
    createdAt: finiteTime(value.createdAt, savedAt),
    savedAt,
    messages,
    attachments,
  };
}

/** Normalizes the single-conversation `history.json` (version 1) written by earlier releases. */
export function parseLegacyHistory(value: unknown, now = Date.now()): Conversation | undefined {
  if (!isRecord(value) || value.version !== 1) return undefined;
  const { messages, attachments } = parseContent(value);
  if (!messages.length) return undefined;
  const savedAt = finiteTime(value.savedAt, now);
  return {
    version: 2, id: randomUUID(), title: conversationTitle(messages), createdAt: savedAt, savedAt, messages, attachments,
  };
}

function summarize(conversation: Conversation): ConversationSummary {
  const { id, title, createdAt, savedAt, messages } = conversation;
  return { id, title, createdAt, savedAt, messageCount: messages.length,
    ...(conversation.mode === 'agent' ? { mode: 'agent' as const } : {}) };
}

function parseSummary(value: unknown): ConversationSummary | undefined {
  if (!isRecord(value) || !isConversationId(value.id)) return undefined;
  const savedAt = finiteTime(value.savedAt, 0);
  const count = value.messageCount;
  return {
    id: value.id,
    ...(value.mode === 'agent' ? { mode: 'agent' as const } : {}),
    title: cleanTitle(value.title) || 'New chat',
    createdAt: finiteTime(value.createdAt, savedAt),
    savedAt,
    messageCount: typeof count === 'number' && Number.isInteger(count) && count >= 0 ? count : 0,
  };
}

const byRecent = (a: ConversationSummary, b: ConversationSummary) => b.savedAt - a.savedAt;

function parseIndex(value: unknown): StoredIndex | undefined {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.conversations)) return undefined;
  const seen = new Set<string>();
  const conversations: ConversationSummary[] = [];
  for (const entry of value.conversations) {
    const summary = parseSummary(entry);
    if (!summary || seen.has(summary.id)) continue;
    seen.add(summary.id);
    conversations.push(summary);
  }
  conversations.sort(byRecent);
  const activeId = isConversationId(value.activeId) && seen.has(value.activeId) ? value.activeId : undefined;
  return { version: 1, ...(activeId ? { activeId } : {}), conversations: conversations.slice(0, maxConversations) };
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return undefined;
  }
}

async function readConversationUnlocked(id: string): Promise<Conversation | undefined> {
  const conversation = parseConversation(await readJson(conversationPath(id)));
  return conversation?.id === id ? conversation : undefined;
}

/** Rebuilds the index from conversation files when `index.json` is missing or unreadable. */
async function rebuildIndex(): Promise<StoredIndex> {
  let names: string[];
  try {
    names = await readdir(conversationsDir());
  } catch {
    names = [];
  }
  const conversations: ConversationSummary[] = [];
  for (const name of names) {
    const match = /^c-([A-Za-z0-9-]{1,64})\.json$/.exec(name);
    if (!match) continue;
    const conversation = await readConversationUnlocked(match[1]);
    if (conversation) conversations.push(summarize(conversation));
  }
  conversations.sort(byRecent);
  return { version: 1, conversations: conversations.slice(0, maxConversations) };
}

async function writeIndex(index: StoredIndex) {
  await mkdir(conversationsDir(), { recursive: true });
  await atomicWrite(indexPath(), JSON.stringify(index));
}

async function writeConversation(conversation: Conversation) {
  await mkdir(conversationsDir(), { recursive: true });
  await atomicWrite(conversationPath(conversation.id), JSON.stringify(conversation));
}

/** Moves a conversation saved by an earlier single-conversation release into the conversation store. */
async function migrateLegacy(index: StoredIndex): Promise<void> {
  const file = legacyHistoryPath();
  const raw = await readJson(file);
  if (raw === undefined) return;
  const conversation = parseLegacyHistory(raw);
  if (conversation) {
    conversation.id = createHash('sha256').update(JSON.stringify(raw)).digest('hex');
    if (!index.conversations.some(item => item.id === conversation.id)) {
      await writeConversation(conversation);
      index.conversations = [summarize(conversation), ...index.conversations].sort(byRecent).slice(0, maxConversations);
      index.activeId = conversation.id;
    } else if (!index.activeId) {
      index.activeId = conversation.id;
    }
    await writeIndex(index);
  }
  await rm(file, { force: true }).catch(() => {});
}

async function loadIndexUnlocked(): Promise<StoredIndex> {
  const stored = parseIndex(await readJson(indexPath()));
  const index = stored ?? await rebuildIndex();
  if (!stored) await writeIndex(index).catch(() => {});
  const migrated = { ...index };
  try {
    await migrateLegacy(migrated);
    return migrated;
  } catch (error) {
    // Keep the current index usable and leave history.json in place for the next attempt.
    console.warn('Agila: could not migrate legacy chat history.', error);
    return index;
  }
}

function publicIndex(index: StoredIndex): ConversationIndex {
  return { ...(index.activeId ? { activeId: index.activeId } : {}), conversations: index.conversations };
}

/** Lists saved conversations, newest first, plus the one that was open last. */
export function listConversations(): Promise<ConversationIndex> {
  return withLock(async () => publicIndex(await loadIndexUnlocked()));
}

/** Loads a conversation and marks it as open. A missing or unreadable conversation is dropped from the index. */
export function loadConversation(id: unknown): Promise<Conversation | null> {
  return withLock(async () => {
    if (!isConversationId(id)) throw new Error('Invalid conversation.');
    const index = await loadIndexUnlocked();
    const conversation = await readConversationUnlocked(id);
    if (!conversation) {
      index.conversations = index.conversations.filter(item => item.id !== id);
      if (index.activeId === id) delete index.activeId;
      await writeIndex(index).catch(() => {});
      return null;
    }
    if (index.activeId !== id) {
      index.activeId = id;
      await writeIndex(index).catch(() => {});
    }
    return conversation;
  });
}

async function deleteUnlocked(index: StoredIndex, id: string) {
  await rm(conversationPath(id), { force: true });
  index.conversations = index.conversations.filter(item => item.id !== id);
  if (index.activeId === id) delete index.activeId;
  await writeIndex(index);
}

/**
 * Saves a conversation (stamping `savedAt`) and marks it as open. A conversation without messages
 * is deleted instead, so empty chats never clutter the list.
 */
export function saveConversation(input: unknown): Promise<ConversationSummary | null> {
  return withLock(async () => {
    if (!isRecord(input) || input.version !== 2 || !isConversationId(input.id) || !Array.isArray(input.messages)) {
      throw new Error('Invalid conversation.');
    }
    const index = await loadIndexUnlocked();
    const now = Date.now();
    const conversation = parseConversation({ ...input, savedAt: now }, now);
    if (!conversation) {
      if (input.messages.length) throw new Error('Invalid conversation messages.');
      await deleteUnlocked(index, input.id);
      return null;
    }
    await writeConversation(conversation);
    const summary = summarize(conversation);
    index.conversations = [summary, ...index.conversations.filter(item => item.id !== conversation.id)]
      .sort(byRecent)
      .slice(0, maxConversations);
    index.activeId = conversation.id;
    await writeIndex(index);
    return summary;
  });
}

/** Renames a saved conversation without moving it in the list. A blank title falls back to the first question. */
export function renameConversation(id: unknown, title: unknown): Promise<ConversationSummary | null> {
  return withLock(async () => {
    if (!isConversationId(id) || typeof title !== 'string' || title.length > 1000) throw new Error('Invalid conversation.');
    const index = await loadIndexUnlocked();
    const conversation = await readConversationUnlocked(id);
    if (!conversation) return null;
    conversation.title = cleanTitle(title) || conversationTitle(conversation.messages);
    await writeConversation(conversation);
    const summary = summarize(conversation);
    index.conversations = index.conversations.map(item => (item.id === id ? summary : item));
    await writeIndex(index);
    return summary;
  });
}

/** Permanently deletes a saved conversation. */
export function deleteConversation(id: unknown): Promise<void> {
  return withLock(async () => {
    if (!isConversationId(id)) throw new Error('Invalid conversation.');
    await deleteUnlocked(await loadIndexUnlocked(), id);
  });
}

/** Records which conversation is open, or `null` for a new chat that hasn't been saved yet. */
export function setActiveConversation(id: unknown): Promise<void> {
  return withLock(async () => {
    if (id !== null && !isConversationId(id)) throw new Error('Invalid conversation.');
    const index = await loadIndexUnlocked();
    const next = id && index.conversations.some(item => item.id === id) ? id : undefined;
    if (index.activeId === next) return;
    if (next) index.activeId = next;
    else delete index.activeId;
    await writeIndex(index);
  });
}
