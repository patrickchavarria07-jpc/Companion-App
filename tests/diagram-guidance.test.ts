import { describe, expect, it } from 'vitest';
import { drawingKind, withDiagramGuidance } from '../electron/diagram-guidance';
import { drawingInstructions } from '../shared/drawing';
import { composeSystemPrompt, defaultPrompt, type Message } from '../shared/protocol';

const diagramInstructions = drawingInstructions('triangle');

const user = (content: string): Message => ({ role: 'user', content });
const assistant = (content: string): Message => ({ role: 'assistant', content });
const lesson = user('Make a lesson about the Pythagorean theorem.');

describe('topical triangle guidance', () => {
  it.each([
    'Make a lesson about the Pythagorean theorem.',
    'Give me 3 Pythagorean theorem quiz questions without answers.',
    'Explain right triangles.',
    'Draw a right-angled triangle with legs 3 and 4.',
    'Help me find the hypotenuse.',
    'Explain a² + b² = c².',
    'Explain a^2 + b^2 = c^2.',
    'Define hypotenuse with a diagram.',
  ])('enables guidance for a directly relevant geometry request: %s', text => {
    expect(Boolean(drawingKind([user(text)]))).toBe(true);
  });

  it.each([
    'What is the meaning of need?',
    'What does "relationship" mean?',
    'Define quantity.',
    'What is a prerequisite?',
    'Translate problem into Tagalog.',
    'Ano ang ibig sabihin ng requirement?',
    'Ano meaning ng need?',
    'How do relationships work?',
    'Write a friendly email.',
    'Give me 3 quiz questions about history.',
    'Write a poem about the Pythagorean theorem.',
    'Tell me a short story about a right triangle.',
    'What does "need" mean in this Pythagorean lesson?',
    'Define hypotenuse.',
  ])('does not inject diagrams for unrelated requests or vocabulary: %s', text => {
    expect(Boolean(drawingKind([user(text)]))).toBe(false);
    expect(Boolean(drawingKind([lesson, assistant('A triangle example.'), user(text)]))).toBe(false);
  });

  it.each([
    'Give me 3 quiz questions.',
    'Can you give me three quiz questions without answers?',
    '3 questions',
    'Give me a quiz',
    'Test me',
    'One more example please.',
    'Explain it again.',
    'Make it easier.',
    'Show a diagram.',
    'Why do we take the square root?',
    'Find c.',
    'Please give me more problems about this.',
    'Give me 3 quiz questions do not show answers',
  ])('keeps clear follow-ups within a user-established geometry lesson: %s', text => {
    expect(Boolean(drawingKind([lesson, assistant('Lesson'), user(text)]))).toBe(true);
  });

  it.each([
    'Explain the Pythagorean theorem, text only.',
    'Explain right triangles without diagrams.',
    'Give me Pythagorean quiz questions, no pictures.',
    'Explain right triangles but do not include a diagram.',
  ])('honors a current opt-out: %s', text => {
    expect(Boolean(drawingKind([user(text)]))).toBe(false);
  });

  it('does not let assistant-generated geometry establish the topic', () => {
    const messages = [user('What does need mean?'), assistant('Let us connect this to the Pythagorean theorem. ```agila-triangle'), user('Give me another example.')];
    expect(Boolean(drawingKind(messages))).toBe(false);
  });

  it('stops inheriting the old lesson after a real topic change', () => {
    const messages = [lesson, assistant('Lesson'), user('What does need mean?'), assistant('Need means require.'), user('Give me 3 examples.')];
    expect(Boolean(drawingKind(messages))).toBe(false);
    expect(Boolean(drawingKind([...messages, user('Return to the Pythagorean theorem.')]))).toBe(true);
  });

  it('supports chained follow-ups and preserves the lesson opt-out', () => {
    const followUps = [user('Give me 3 quiz questions.'), assistant('Questions'), user('One more example.')];
    expect(Boolean(drawingKind([lesson, ...followUps]))).toBe(true);
    expect(Boolean(drawingKind([user('Teach the Pythagorean theorem without diagrams.'), ...followUps]))).toBe(false);
  });

  it('requires user geometry context for generic quizzes and diagrams', () => {
    expect(Boolean(drawingKind([user('Give me 3 quiz questions.')]))).toBe(false);
    expect(Boolean(drawingKind([user('Show a diagram.')]))).toBe(false);
    expect(Boolean(drawingKind([assistant('Pythagorean theorem'), user('Show a diagram.')]))).toBe(false);
  });

  it('adds schema only to relevant built-in turns, preserving additive and replacement prompts', () => {
    expect(withDiagramGuidance(defaultPrompt, [lesson])).toContain(diagramInstructions);
    expect(withDiagramGuidance(defaultPrompt, [user('What does need mean?')])).toBe(defaultPrompt);
    const custom = { id: 't', name: 'My instructions', text: 'Explain in Tagalog. Never give quiz answers.', replace: false };
    const prompt = composeSystemPrompt(custom);
    const guided = withDiagramGuidance(prompt, [lesson]);
    expect(guided).toContain(diagramInstructions);
    expect(guided.endsWith(custom.text)).toBe(true);
    expect(withDiagramGuidance(composeSystemPrompt({ ...custom, replace: true }), [lesson])).toBe(custom.text);
  });
});
