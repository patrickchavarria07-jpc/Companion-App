import { describe, expect, it } from 'vitest';
import { toStored } from '../src/format';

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
