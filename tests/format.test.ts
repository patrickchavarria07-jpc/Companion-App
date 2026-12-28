import { describe, expect, it } from 'vitest';
import { formatMarkdownExport, toStored } from '../src/format';

const recording = 'GQBAAAAA';

describe('stored conversation messages', () => {
  it('persists the voice-message marker without persisting the audio payload', () => {
    const stored = toStored({
      id: 'voice-turn',
      role: 'user',
      content: 'Voice message',
      audio: { mime: 'audio/webm', data: recording },
    });

    expect(stored).toEqual({ id: 'voice-turn', role: 'user', content: 'Voice message' });
    expect(JSON.stringify(stored)).not.toContain(recording);
  });
});

describe('markdown export', () => {
  it('never writes non-http(s)/mailto source links into the exported file', () => {
    const markdown = formatMarkdownExport([
      { id: 'a', role: 'assistant', content: 'answer', sources: [
        { title: 'Good', url: 'https://example.com/a' },
        { title: 'Bad', url: 'javascript:alert(1)' },
        { title: 'Data', url: 'data:text/html,hi' },
        { title: 'Mail', url: 'mailto:team@example.com' },
      ] },
    ] as never);
    expect(markdown).toContain('1. [Good](https://example.com/a)');
    expect(markdown).toContain('2. [Mail](mailto:team@example.com)');
    expect(markdown).not.toContain('javascript:');
    expect(markdown).not.toContain('data:text');
  });
});
