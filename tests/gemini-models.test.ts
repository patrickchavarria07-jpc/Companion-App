import { describe, expect, it } from 'vitest';
import { geminiModelOptions, models } from '../shared/protocol';

describe('Gemini model options', () => {
  it('offers the current models, newest first', () => {
    expect(geminiModelOptions).toEqual([
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
    ]);
  });

  it('includes the app default, so the listed options and the default cannot drift apart', () => {
    expect(geminiModelOptions).toContain(models.gemini);
  });

  it('lists no retired 2.x models', () => {
    expect(geminiModelOptions.some(model => model.startsWith('gemini-2.'))).toBe(false);
  });
});
