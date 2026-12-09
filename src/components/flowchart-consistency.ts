import type { Drawing } from '../../shared/drawing';

type Flow = Extract<Drawing, { type: 'flowchart' }>;

/** Warn about recognizable login-lockout contradictions; do not silently rewrite the model's logic. */
export function flowchartConsistency(diagram: Flow, request: string): string | undefined {
  const logicWarning = requestSpecificWarning(diagram, request);
  if (logicWarning) return logicWarning;
  for (const node of diagram.nodes) {
    if (node.shape !== 'decision') continue;
    const outgoing = diagram.edges.filter(edge => edge.from === node.id);
    if (outgoing.length < 2) return 'Check the flowchart: a decision has fewer than two outgoing branches.';
    const labels = outgoing.map(edge => edge.label?.trim().toLowerCase()).filter(Boolean);
    if (new Set(labels).size !== labels.length) return 'Check the flowchart: a decision repeats an outgoing branch label.';
  }
  return undefined;
}

function requestSpecificWarning(diagram: Flow, request: string): string | undefined {
  if (!/\b(?:login|log[ -]?in|sign[ -]?in)\b/i.test(request) || !/\b(?:lockout|lock(?:ed)?)\b/i.test(request) || !/\b(?:3|three)\b/i.test(request)) return undefined;
  const incorrectThreshold = diagram.nodes.some(node => /(?:>|＞)\s*3\b/.test(node.label));
  const increments = diagram.nodes.filter(node => /(?:increment|increase|add|count).*fail|fail.*(?:increment|increase|counter)/i.test(node.label));
  const locks = new Set(diagram.nodes.filter(node => /\block(?:ed|out|ing)?\b/i.test(node.label) && node.shape !== 'decision').map(node => node.id));
  const immediateLock = diagram.edges.some(edge => increments.some(node => node.id === edge.from) && locks.has(edge.to));
  if (incorrectThreshold || immediateLock) return 'Check the login logic: lockout should occur after the third failed attempt, not after every failure or only after more than three.';
  return undefined;
}
