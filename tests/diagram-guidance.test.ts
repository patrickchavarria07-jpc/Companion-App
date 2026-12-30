import { describe, expect, it } from 'vitest';
import { drawingKind, withDiagramGuidance } from '../electron/diagram-guidance';
import { drawingInstructions } from '../shared/drawing';
import { composeSystemPrompt, defaultPrompt, type DiagramMode, type Message } from '../shared/protocol';

const diagramInstructions = drawingInstructions('triangle');

const user = (content: string): Message => ({ role: 'user', content });
const assistant = (content: string): Message => ({ role: 'assistant', content });
const lesson = user('Make a lesson about the Pythagorean theorem.');

describe('topical triangle guidance (automatic mode)', () => {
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
    expect(Boolean(drawingKind([user(text)], 'auto'))).toBe(true);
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
    expect(Boolean(drawingKind([user(text)], 'auto'))).toBe(false);
    expect(Boolean(drawingKind([lesson, assistant('A triangle example.'), user(text)], 'auto'))).toBe(false);
  });

  it.each([
    'Give me 3 quiz questions.',
    'Can you give me three quiz questions without answers?',
    '3 questions',
    'Give me a quiz',
    'Test me',
    'One more example please.',
    'Explain it again.',
    'Show a diagram.',
    'Why do we take the square root?',
    'Find c.',
    'Please give me more problems about this.',
    'Give me 3 quiz questions do not show answers',
  ])('keeps clear follow-ups within a user-established geometry lesson: %s', text => {
    expect(Boolean(drawingKind([lesson, assistant('Lesson'), user(text)], 'auto'))).toBe(true);
  });

  it.each([
    'Explain the Pythagorean theorem, text only.',
    'Explain right triangles without diagrams.',
    'Give me Pythagorean quiz questions, no pictures.',
    'Explain right triangles but do not include a diagram.',
  ])('honors a current opt-out: %s', text => {
    expect(Boolean(drawingKind([user(text)], 'auto'))).toBe(false);
  });

  it('does not let assistant-generated geometry establish the topic', () => {
    const messages = [user('What does need mean?'), assistant('Let us connect this to the Pythagorean theorem. ```agila-triangle'), user('Give me another example.')];
    expect(Boolean(drawingKind(messages, 'auto'))).toBe(false);
  });

  it('stops inheriting the old lesson after a real topic change', () => {
    const messages = [lesson, assistant('Lesson'), user('What does need mean?'), assistant('Need means require.'), user('Give me 3 examples.')];
    expect(Boolean(drawingKind(messages, 'auto'))).toBe(false);
    expect(Boolean(drawingKind([...messages, user('Return to the Pythagorean theorem.')], 'auto'))).toBe(true);
  });

  it('supports chained follow-ups and preserves the lesson opt-out', () => {
    const followUps = [user('Give me 3 quiz questions.'), assistant('Questions'), user('One more example.')];
    expect(Boolean(drawingKind([lesson, ...followUps], 'auto'))).toBe(true);
    expect(Boolean(drawingKind([user('Teach the Pythagorean theorem without diagrams.'), ...followUps], 'auto'))).toBe(false);
  });

  it('requires user geometry context for generic quizzes and diagrams', () => {
    expect(Boolean(drawingKind([user('Give me 3 quiz questions.')], 'auto'))).toBe(false);
    expect(Boolean(drawingKind([user('Show a diagram.')], 'auto'))).toBe(false);
    expect(Boolean(drawingKind([assistant('Pythagorean theorem'), user('Show a diagram.')], 'auto'))).toBe(false);
  });
});

describe('diagram gate (on-request mode, the default)', () => {
  it.each([
    'Draw a right-angled triangle with legs 3 and 4.',
    'Sketch the graph of y = x².',
    'Plot y = 1/x.',
    'Graph y = 2x + 1 and label the intercepts.',
    'Visualize a circle with radius 5.',
    'Draw the flowchart of a login system.',
    'Illustrate the Pythagorean theorem.',
    'Define hypotenuse with a diagram.',
    'Show a diagram of the water cycle.',
    'Make a drawing of a right triangle.',
  ])('guides figures the user explicitly asks to see: %s', text => {
    expect(Boolean(drawingKind([user(text)]))).toBe(true);
  });

  it.each([
    'Make a lesson about the Pythagorean theorem.',
    'Explain right triangles.',
    'Give me 3 Pythagorean theorem quiz questions without answers.',
    'Help me find the hypotenuse.',
    'Explain a² + b² = c².',
    'Write a poem about the Pythagorean theorem.',
    'What is the meaning of need?',
    'Show me the answer.',
    'Give me 3 quiz questions.',
    'Explain the Pythagorean theorem, text only.',
    'Explain right triangles without diagrams.',
    'Find the area of a triangle with base 4 and height 3.',
    'What is the area of a circle with radius 2?',
    'Can you give me three quiz questions without answers?',
  ])('never guides a figure for topical math prose without a draw request: %s', text => {
    expect(Boolean(drawingKind([user(text)]))).toBe(false);
    // A prior geometry lesson must not turn later prose into a drawing request either.
    expect(Boolean(drawingKind([lesson, assistant('Lesson'), user(text)]))).toBe(false);
  });

  it('guides standalone angle drawings with the geometry schema', () => {
    expect(drawingKind([user('Draw an acute angle.')])).toBe('geometry');
    expect(drawingKind([user('draw a 40 degree angle')])).toBe('geometry');
    expect(drawingKind([user('show a right angle')])).toBe('geometry');
    expect(drawingKind([user('Sketch an obtuse angle and label it 120 degrees.')])).toBe('geometry');
    // Angle words inside shape requests stay shape requests.
    expect(drawingKind([user('Draw a right-angled triangle with legs 3 and 4.')])).toBe('triangle');
    expect(drawingKind([user('Draw an angle of a triangle.')])).toBe('triangle');
    expect(withDiagramGuidance(defaultPrompt, [user('Draw an acute angle.')])).toContain('"angles"');
  });

  it('lets follow-ups inherit the format once the user asked to draw', () => {
    const start = [user('Draw a right-angled triangle with legs 3 and 4.'), assistant('Here it is.')];
    expect(Boolean(drawingKind([...start, user('Make it bigger.')]))).toBe(true);
    expect(Boolean(drawingKind([...start, user('Explain it again.')]))).toBe(true);
    expect(Boolean(drawingKind([...start, user('Show a diagram.')]))).toBe(true);
    expect(Boolean(drawingKind([...start, user('Draw another one.')]))).toBe(true);
    expect(Boolean(drawingKind([...start, user('Give me 3 quiz questions.')]))).toBe(false);
    expect(Boolean(drawingKind([...start, user('Now solve a quadratic equation.')]))).toBe(false);
    // A lesson alone still cannot create a drawing request for later turns.
    expect(Boolean(drawingKind([lesson, assistant('Lesson'), user('Show a diagram.')]))).toBe(true);
    expect(Boolean(drawingKind([lesson, assistant('Lesson'), user('Explain the theorem with a figure.')]))).toBe(true);
    expect(Boolean(drawingKind([lesson, assistant('Lesson'), user('Make it bigger.')]))).toBe(false);
  });

  it('lets a generic diagram request follow the established topic', () => {
    expect(drawingKind([lesson, assistant('Lesson'), user('can you make a simple diagram')])).toBe('triangle');
    expect(drawingKind([user('Explain the area of a circle.'), assistant('Circles'), user('Draw a simple diagram, please.')])).toBe('circle');
    // An unrelated topic in between still breaks the inheritance.
    expect(drawingKind([lesson, assistant('Lesson'), user('What does need mean?'), assistant('Need means require.'), user('can you make a simple diagram')])).toBeUndefined();
  });

  it('falls back to flowchart guidance when a generic diagram request has no established topic', () => {
    expect(drawingKind([user('can you make a simple diagram')])).toBe('flowchart');
    expect(withDiagramGuidance(defaultPrompt, [user('can you make a simple diagram')])).toContain('"type":"flowchart"');
    // Naming a subject always stays a flowchart, even when another topic was established.
    expect(drawingKind([lesson, assistant('Lesson'), user('Draw a diagram of photosynthesis.')])).toBe('flowchart');
    expect(drawingKind([user('Make a diagram showing the water cycle.')])).toBe('flowchart');
  });

  it.each<DiagramMode>(['off', 'request', 'auto'])('honors the current opt-out in every mode: %s', mode => {
    expect(Boolean(drawingKind([user('Draw a right triangle, but no diagram.')], mode))).toBe(false);
    expect(Boolean(drawingKind([user('Explain right triangles without diagrams.')], mode))).toBe(false);
    expect(Boolean(drawingKind([lesson, user('Draw it, but text only.')], mode))).toBe(false);
  });

  it('guides topical geometry requests again in automatic mode', () => {
    expect(Boolean(drawingKind([lesson], 'auto'))).toBe(true);
    expect(Boolean(drawingKind([user('Explain right triangles.')], 'auto'))).toBe(true);
  });

  it('returns no format when diagrams are off', () => {
    expect(drawingKind([user('Draw a right-angled triangle with legs 3 and 4.')], 'off')).toBeUndefined();
    expect(drawingKind([lesson], 'off')).toBeUndefined();
    expect(drawingKind([], 'off')).toBeUndefined();
  });
});

describe('prompt assembly', () => {
  it('adds schema only to relevant built-in turns, preserving additive and replacement prompts', () => {
    expect(withDiagramGuidance(defaultPrompt, [lesson], 'auto')).toContain(diagramInstructions);
    expect(withDiagramGuidance(defaultPrompt, [user('What does need mean?')])).toBe(defaultPrompt);
    const custom = { id: 't', name: 'My instructions', text: 'Explain in Tagalog. Never give quiz answers.', replace: false };
    const prompt = composeSystemPrompt(custom);
    const guided = withDiagramGuidance(prompt, [lesson], 'auto');
    expect(guided).toContain(diagramInstructions);
    expect(guided.endsWith(custom.text)).toBe(true);
    expect(withDiagramGuidance(composeSystemPrompt({ ...custom, replace: true }), [lesson], 'auto')).toBe(custom.text);
  });

  it('guides explicit drawing requests in the default on-request mode', () => {
    const guided = withDiagramGuidance(defaultPrompt, [user('Draw a right-angled triangle with legs 3 and 4.')]);
    expect(guided).toContain(diagramInstructions);
    expect(guided.startsWith(defaultPrompt)).toBe(true);
  });

  it('leaves the system prompt untouched for topical prose without a draw request', () => {
    expect(withDiagramGuidance(defaultPrompt, [lesson])).toBe(defaultPrompt);
    expect(withDiagramGuidance(defaultPrompt, [lesson, assistant('Lesson'), user('Explain it again.')])).toBe(defaultPrompt);
  });

  it('leaves the system prompt untouched when diagrams are off', () => {
    expect(withDiagramGuidance(defaultPrompt, [user('Draw a right triangle with legs 3 and 4.')], 'off')).toBe(defaultPrompt);
    expect(withDiagramGuidance(defaultPrompt, [lesson], 'off')).toBe(defaultPrompt);
  });
});
