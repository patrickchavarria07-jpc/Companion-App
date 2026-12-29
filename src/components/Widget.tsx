import type { DragEvent, PointerEvent } from 'react';
import { appName } from '../../shared/protocol';
import { Bot } from '../Bot';

type BotHandlers = {
  onPointerDown(event: PointerEvent<HTMLButtonElement>): void;
  onPointerMove(event: PointerEvent<HTMLButtonElement>): void;
  onPointerUp(event: PointerEvent<HTMLButtonElement>): void;
  onPointerCancel(event: PointerEvent<HTMLButtonElement>): void;
  onLostPointerCapture(event: PointerEvent<HTMLButtonElement>): void;
  onClick(event: { detail: number }): void;
};

/** The collapsed floating bot: click to open, drag to move, drop files to attach. */
export function Widget({ className, title, badge, dot, dropHandlers, botHandlers }: {
  className: string;
  title: string;
  /** Unread notification count (e.g. an unseen app update); hidden at 0/undefined. */
  badge?: number;
  /** A response finished while collapsed: show a plain red dot (the count pill above wins). */
  dot?: boolean;
  dropHandlers: { onDragOver(event: DragEvent): void; onDragLeave(event: DragEvent): void; onDrop(event: DragEvent): void };
  botHandlers: BotHandlers;
}) {
  const count = badge && badge > 0 ? badge : 0;
  const suffix = count
    ? `, ${count} unread notification${count === 1 ? '' : 's'}`
    : dot ? ', a response finished' : '';
  return (
    <main className={className} {...dropHandlers}>
      <button
        className="buddy-button"
        aria-label={'Open ' + appName + suffix}
        title={title}
        {...botHandlers}
      >
        <Bot />
        {count > 0
          ? <span className="buddy-badge" aria-hidden="true">{count > 9 ? '9+' : count}</span>
          : dot && <span className="buddy-dot" aria-hidden="true" />}
      </button>
    </main>
  );
}
