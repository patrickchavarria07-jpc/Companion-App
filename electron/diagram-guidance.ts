import { defaultPrompt, type Message } from '../shared/protocol';
import { diagramInstructions } from '../shared/diagrams';

const triangleTopic = /\b(?:pythagorean|pythagoras(?:['’]s)?\s+theorem|hypotenuse|right[ -]+(?:angled?[ -]+)?triangle)s?\b|a[²2]\s*\+\s*b[²2]\s*=\s*c[²2]|a\^2\s*\+\s*b\^2\s*=\s*c\^2/i;
const textOnly = /\b(?:no|without)\s+(?:any\s+)?(?:diagrams?|triangles?|pictures?|images?|visuals?)\b|\btext[ -]only\b|\b(?:don't|do not)\s+(?:draw|include|show|add)\s+(?:(?:any|a|the)\s+)?(?:diagrams?|triangles?|pictures?|images?|visuals?)\b|\b(?:huwag|walang)\s+(?:diagram|larawan|drawing)/i;
const wordMeaning = /\b(?:meaning|define|definition|translate|translation|vocabulary|synonym|antonym|kahulugan)\b|\bwhat\s+(?:does|do)\b[\s\S]*\bmean\b|\bwhat\s+is\b[\s\S]*\bword\b|\b(?:ibig\s+sabihin|ano\s+ang\s+ibig)/i;
const creativeTask = /\b(?:poem|poetry|song|lyrics|fiction|biography|short story)\b/i;
const explicitDrawing = /\b(?:draw|show|include|add)\b[\s\S]*\b(?:diagram|triangle)\b|\b(?:with|using)\s+(?:a\s+|the\s+)?diagram\b/i;

/** Short, recognizable continuations may inherit a topic from prior USER turns only. */
function isFollowUp(text: string): boolean {
  if (text.length > 240) return false;
  const core = text.trim()
    .replace(/^(?:(?:please|okay|ok|yes|now|can you|could you)\s*[,.:!?]?\s*)+/i, '')
    .replace(/[.!?]+$/, '').replace(/,?\s+please$/i, '')
    .replace(/\s+(?:without answers|with answers|don't show answers|do not show answers|without the answers)$/i, '')
    .trim();
  // Match the entire continuation, not just its prefix: "quiz questions about history"
  // must not inherit a geometry topic just because it starts with "quiz questions".
  const patterns = [
    /^(?:(?:give|make|create|show)\s+(?:me\s+)?)?(?:(?:a|some|another|more|one|two|three|\d+)\s+)*(?:practice\s+|quiz\s+)?(?:questions?|quiz(?:zes)?|examples?|problems?|exercises?)(?:\s+(?:about|on|from)\s+(?:it|this|that|this topic|the lesson|the topic))?$/i,
    /^(?:quiz|test)\s+me(?:\s+again)?$/i,
    /^(?:another|one more)(?:\s+(?:example|question|problem|quiz))?$|^(?:next|continue)$/i,
    /^explain\s+(?:it|that|this|again)(?:\s+(?:again|more|more simply))?$/i,
    /^make\s+(?:it|that|this)\s+(?:easier|simpler|harder)$/i,
    /^(?:show|draw)\s+(?:me\s+)?(?:a\s+|the\s+)?(?:diagram|triangle)$/i,
    /^why\s+(?:do we|should I|must we)\s+(?:take|use)\s+(?:the\s+|a\s+)?square root(?:\s+(?:at the end|here))?$/i,
    /^(?:find|solve for|what about)\s+[abc]$/i,
  ];
  return patterns.some(pattern => pattern.test(core));
}

/**
 * This is a conservative capability hint, not a general-purpose intent classifier.
 * Never infer geometry from assistant output, attached documents, or search results.
 * An unrelated user turn breaks the topic chain; definitions don't inherit diagrams.
 */
export function isTriangleTeachingTurn(messages: Message[]): boolean {
  const turns = messages.filter(message => message.role === 'user');
  for (let index = turns.length - 1, depth = 0; index >= 0 && depth < 8; index--, depth++) {
    const text = turns[index].content.trim();
    if (textOnly.test(text) || creativeTask.test(text)) return false;
    if (wordMeaning.test(text) && !explicitDrawing.test(text)) return false;
    if (triangleTopic.test(text)) return true;
    if (!isFollowUp(text)) return false;
  }
  return false;
}

/** Deliberately replaced system prompts remain untouched. Only relevant turns get examples/schema. */
export function withDiagramGuidance(systemPrompt: string, messages: Message[]): string {
  if (!systemPrompt.startsWith(defaultPrompt) || !isTriangleTeachingTurn(messages)) return systemPrompt;
  // Keep additive user instructions last, preserving their precedence over built-in guidance.
  return defaultPrompt + '\n\n' + diagramInstructions + systemPrompt.slice(defaultPrompt.length);
}
