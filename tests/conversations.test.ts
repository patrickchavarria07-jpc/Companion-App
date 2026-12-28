import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Conversation } from '../shared/protocol';
import { limits } from '../electron/validation';

const state = vi.hoisted(() => ({ dir: '' }));
vi.mock('electron', () => ({ app: { getPath: () => state.dir } }));

const {
  deleteConversation, listConversations, loadConversation, parseConversation, parseLegacyHistory,
  renameConversation, saveConversation, setActiveConversation,
} = await import('../electron/conversations');

const dir = () => join(state.dir, 'conversations');
const id1 = '11111111-1111-4111-8111-111111111111';
const id2 = '22222222-2222-4222-8222-222222222222';

function conversation(id: string, overrides: Partial<Conversation> = {}): Conversation {
  return {
    version: 2,
    id,
    title: '',
    createdAt: 1000,
    savedAt: 1000,
    messages: [
      { id: 'u1', role: 'user', content: 'What does the paper conclude?' },
      { id: 'a1', role: 'assistant', content: 'Answer.', sources: [{ title: 'Src', url: 'https://example.com' }] },
    ],
    attachments: [{ name: 'paper.pdf', characters: 1200 }],
    ...overrides,
  };
}

beforeEach(async () => { state.dir = await mkdtemp(join(tmpdir(), 'buddy-conversations-')); });
afterEach(async () => {
  vi.useRealTimers();
  await rm(state.dir, { recursive: true, force: true });
});

describe('conversation store', () => {
  it('starts empty', async () => {
    expect(await listConversations()).toEqual({ conversations: [] });
  });

  it('saves, lists newest first, and reloads conversations', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(5000);
    const first = await saveConversation(conversation(id1));
    vi.setSystemTime(6000);
    await saveConversation(conversation(id2, { title: 'Second chat' }));

    expect(first).toEqual({ id: id1, title: 'What does the paper conclude?', createdAt: 1000, savedAt: 5000, messageCount: 2 });
    const index = await listConversations();
    expect(index.activeId).toBe(id2);
    expect(index.conversations.map(item => [item.id, item.title])).toEqual([[id2, 'Second chat'], [id1, 'What does the paper conclude?']]);

    const loaded = await loadConversation(id1);
    expect(loaded?.messages).toHaveLength(2);
    expect(loaded?.attachments).toEqual([{ name: 'paper.pdf', characters: 1200 }]);
    expect((await listConversations()).activeId).toBe(id1);

    const files = await readdir(dir());
    expect(files.sort()).toEqual(['c-' + id1 + '.json', 'c-' + id2 + '.json', 'index.json']);
  });

  it('preserves Agent mode through saving, listing, renaming, loading, and index recovery', async () => {
    await saveConversation(conversation(id1));
    expect(await saveConversation(conversation(id2, { mode: 'agent' }))).toMatchObject({ mode: 'agent' });
    expect((await listConversations()).conversations.find(item => item.id === id2)?.mode).toBe('agent');
    expect(await renameConversation(id2, 'Repository review')).toMatchObject({ mode: 'agent' });
    expect(await loadConversation(id2)).toMatchObject({ mode: 'agent', title: 'Repository review' });
    await rm(join(dir(), 'index.json'));
    const index = await listConversations();
    expect(index.conversations.find(item => item.id === id2)?.mode).toBe('agent');
    expect(index.conversations.find(item => item.id === id1)?.mode).toBeUndefined();
  });

  it('deletes a conversation instead of saving one without messages', async () => {
    await saveConversation(conversation(id1));
    expect(await saveConversation(conversation(id1, { messages: [] }))).toBeNull();
    expect((await listConversations()).conversations).toEqual([]);
    expect(await loadConversation(id1)).toBeNull();
  });

  it('restores document metadata on the user turn that sent it', async () => {
    const document = { id: id2, name: 'report.pdf', characters: 90_000, excerpted: true };
    const saved = conversation(id1, {
      attachments: [],
      messages: [
        { id: 'u1', role: 'user', content: '', documents: [document] },
        { id: 'a1', role: 'assistant', content: 'Summary.' },
      ],
    });
    await saveConversation(saved);
    expect(await loadConversation(id1)).toMatchObject({ title: 'report.pdf', messages: saved.messages, attachments: [] });
  });

  it('renames without reordering and falls back to the first question for a blank title', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(5000);
    await saveConversation(conversation(id1));
    vi.setSystemTime(6000);
    await saveConversation(conversation(id2));

    const renamed = await renameConversation(id1, '  Literature   review  ');
    expect(renamed?.title).toBe('Literature review');
    expect(renamed?.savedAt).toBe(5000);
    expect((await listConversations()).conversations.map(item => item.id)).toEqual([id2, id1]);
    expect((await loadConversation(id1))?.title).toBe('Literature review');

    expect((await renameConversation(id1, '   '))?.title).toBe('What does the paper conclude?');
    expect(await renameConversation('33333333-3333-4333-8333-333333333333', 'x')).toBeNull();
  });

  it('deletes conversations and clears the active one', async () => {
    await saveConversation(conversation(id1));
    await deleteConversation(id1);
    expect(await listConversations()).toEqual({ conversations: [] });
    expect(await readdir(dir())).toEqual(['index.json']);
  });

  it('tracks the open conversation, ignoring unknown ids', async () => {
    await saveConversation(conversation(id1));
    await setActiveConversation(null);
    expect((await listConversations()).activeId).toBeUndefined();
    await setActiveConversation(id2);
    expect((await listConversations()).activeId).toBeUndefined();
    await setActiveConversation(id1);
    expect((await listConversations()).activeId).toBe(id1);
  });

  it('rejects ids that are not safe file names', async () => {
    await expect(loadConversation('../settings')).rejects.toThrow('Invalid conversation');
    await expect(saveConversation(conversation('../../evil'))).rejects.toThrow('Invalid conversation');
    await expect(deleteConversation('a/b')).rejects.toThrow('Invalid conversation');
    await expect(renameConversation(id1, 7)).rejects.toThrow('Invalid conversation');
    await expect(setActiveConversation('..')).rejects.toThrow('Invalid conversation');
  });

  it('rebuilds a missing or corrupt index from conversation files', async () => {
    await saveConversation(conversation(id1));
    await saveConversation(conversation(id2));
    await writeFile(join(dir(), 'index.json'), '{ broken');
    const index = await listConversations();
    expect(index.conversations.map(item => item.id).sort()).toEqual([id1, id2]);
    const stored = JSON.parse(await readFile(join(dir(), 'index.json'), 'utf8'));
    expect(stored.conversations).toHaveLength(2);
  });

  it('drops index entries whose conversation file has disappeared', async () => {
    await saveConversation(conversation(id1));
    await rm(join(dir(), 'c-' + id1 + '.json'));
    expect(await loadConversation(id1)).toBeNull();
    expect(await listConversations()).toEqual({ conversations: [] });
  });

  it('migrates the single history.json from earlier releases', async () => {
    await writeFile(join(state.dir, 'history.json'), JSON.stringify({
      version: 1,
      savedAt: 1234,
      messages: [{ id: 'u', role: 'user', content: 'Old question' }, { id: 'a', role: 'assistant', content: 'Old answer' }],
      attachments: [{ name: 'notes.pdf', characters: 900 }],
    }));
    const index = await listConversations();
    expect(index.conversations).toHaveLength(1);
    expect(index.conversations[0]).toMatchObject({ title: 'Old question', savedAt: 1234, messageCount: 2 });
    expect(index.activeId).toBe(index.conversations[0].id);
    const loaded = await loadConversation(index.activeId!);
    expect(loaded?.attachments).toEqual([{ name: 'notes.pdf', characters: 900 }]);
    expect((await readdir(state.dir)).includes('history.json')).toBe(false);
  });

  it('keeps legacy history when its index write fails and migrates once on retry', async () => {
    const legacy = join(state.dir, 'history.json');
    const blockedTemp = join(dir(), 'index.json.tmp');
    await saveConversation(conversation(id2));
    await writeFile(legacy, JSON.stringify({ ...conversation(id1), version: 1 }));
    await mkdir(blockedTemp);
    expect((await listConversations()).conversations.map(item => item.id)).toEqual([id2]);
    expect((await loadConversation(id2))?.id).toBe(id2);
    await expect(readFile(legacy, 'utf8')).resolves.toContain('What does the paper conclude?');
    await rm(blockedTemp, { recursive: true });
    const recovered = await listConversations();
    expect(recovered.conversations).toHaveLength(2);
    expect((await listConversations()).conversations).toEqual(recovered.conversations);
  });

  it('preserves the web-search flag on saved user turns', async () => {
    const chat = conversation(id1);
    chat.messages[0].search = true;
    await saveConversation(chat);
    expect((await loadConversation(id1))?.messages[0].search).toBe(true);
  });

  it('serializes concurrent writes', async () => {
    await Promise.all([
      saveConversation(conversation(id1)),
      saveConversation(conversation(id2)),
      renameConversation(id1, 'Renamed'),
      deleteConversation(id2),
    ]);
    const index = await listConversations();
    expect(index.conversations.map(item => [item.id, item.title])).toEqual([[id1, 'Renamed']]);
  });

  it('ignores stray files in the conversations folder', async () => {
    await mkdir(dir(), { recursive: true });
    await writeFile(join(dir(), 'c-' + id1 + '.json'), JSON.stringify(conversation(id2)));
    await writeFile(join(dir(), 'notes.txt'), 'hello');
    expect((await listConversations()).conversations).toEqual([]);
  });
});

describe('parseConversation', () => {
  it('drops restored web sources whose URL is not http(s) or mailto', () => {
    const parsed = parseConversation({
      ...conversation(id1),
      messages: [{ id: 'a', role: 'assistant', content: 'x', sources: [
        { title: 'Javascript', url: 'javascript:alert(1)' },
        { title: 'File', url: 'file:///etc/passwd' },
        { title: 'Ok', url: 'https://example.com' },
      ] }],
    });
    expect(parsed?.messages[0]).toMatchObject({ sources: [{ title: 'Ok', url: 'https://example.com' }] });
  });

  it('normalizes untrusted conversations and drops malformed fields', () => {
    expect(parseConversation(null)).toBeUndefined();
    expect(parseConversation({ ...conversation(id1), version: 1 })).toBeUndefined();
    expect(parseConversation({ ...conversation(id1), id: '../x' })).toBeUndefined();
    expect(parseConversation({ ...conversation(id1), messages: 'nope' })).toBeUndefined();

    const parsed = parseConversation({
      version: 2,
      id: id1,
      title: 'x'.repeat(500),
      createdAt: 'yesterday',
      savedAt: 50,
      messages: [
        { id: 5, role: 'user', content: 'ok' },
        { role: 'wizard', content: 'bad role' },
        { role: 'assistant', content: 'a'.repeat(limits.streamCharacters + 1) },
        { id: 'a', role: 'assistant', content: 'good', sources: [{ title: 'T', url: 'https://e.com' }, { title: 'bad' }] },
      ],
      attachments: [{ name: 'x.pdf' }, { name: 'y'.repeat(999), characters: 10 }, 'junk', { name: 'z.pdf', characters: 5 }],
    });
    expect(parsed?.title).toHaveLength(80);
    expect(parsed?.createdAt).toBe(50);
    expect(parsed?.messages).toEqual([
      { id: expect.any(String), role: 'user', content: 'ok' },
      { id: 'a', role: 'assistant', content: 'good', sources: [{ title: 'T', url: 'https://e.com' }] },
    ]);
    expect(parsed?.attachments).toEqual([{ name: 'x.pdf', characters: 0 }, { name: 'z.pdf', characters: 5 }]);
  });

  it('keeps image names and sizes on user messages, never the picture itself', () => {
    const parsed = parseConversation({
      ...conversation(id1),
      messages: [
        {
          id: 'u1', role: 'user', content: '',
          images: [{ name: ' chart.png ', width: 640, height: 480, data: 'BASE64' }, { name: '' }, 'junk', { name: 'b.jpg', width: -3 }],
        },
        { id: 'a1', role: 'assistant', content: 'A chart.', images: [{ name: 'x.png', width: 1, height: 1 }] },
        { id: 'u2', role: 'user', content: 'More?', images: [] },
      ],
      attachments: [{ name: 'shot.jpg', characters: 0, kind: 'image', width: 10, height: 10 }, { name: 'paper.pdf', characters: 9 }],
    });
    expect(parsed?.messages).toEqual([
      { id: 'u1', role: 'user', content: '', images: [{ name: 'chart.png', width: 640, height: 480 }, { name: 'b.jpg', width: 1, height: 1 }] },
      { id: 'a1', role: 'assistant', content: 'A chart.' },
      { id: 'u2', role: 'user', content: 'More?' },
    ]);
    // Images attached the old way (as session attachments) are dropped.
    expect(parsed?.attachments).toEqual([{ name: 'paper.pdf', characters: 9 }]);
  });

  it('keeps at most the last 100 messages', () => {
    const messages = Array.from({ length: 120 }, (_, i) => ({ id: 'm' + i, role: i % 2 === 0 ? 'user' : 'assistant', content: 'm' + i }));
    const parsed = parseConversation({ ...conversation(id1), messages });
    expect(parsed?.messages).toHaveLength(100);
    expect(parsed?.messages[0].content).toBe('m20');
  });

  it('parses legacy history only when it has messages', () => {
    expect(parseLegacyHistory({ version: 1, messages: [], attachments: [] })).toBeUndefined();
    expect(parseLegacyHistory({ version: 2, messages: [{ role: 'user', content: 'x' }] })).toBeUndefined();
    expect(parseLegacyHistory({ version: 1, messages: [{ role: 'user', content: 'x' }] })?.title).toBe('x');
  });
});
