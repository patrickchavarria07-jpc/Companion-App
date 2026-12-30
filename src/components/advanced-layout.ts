import type { Drawing } from '../../shared/drawing';

type Sequence = Extract<Drawing, { type: 'sequence-diagram' }>;
type Solid = Extract<Drawing, { type: 'solid' }>;

export function sequenceWidth(diagram: Sequence): number {
  return Math.max(480, 100 + diagram.participants.length * 150);
}

export function sequenceHeight(diagram: Sequence): number {
  return Math.max(280, 112 + diagram.messages.length * 74 + (diagram.note ? 64 : 24));
}

export function solidHeight(diagram: Solid): number {
  return diagram.view === 'net' ? 370 : 350;
}
