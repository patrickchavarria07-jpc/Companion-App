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
export function Widget({ className, title, dropHandlers, botHandlers }: {
  className: string;
  title: string;
  dropHandlers: { onDragOver(event: DragEvent): void; onDragLeave(event: DragEvent): void; onDrop(event: DragEvent): void };
  botHandlers: BotHandlers;
}) {
  return (
    <main className={className} {...dropHandlers}>
      <button className="buddy-button" aria-label={'Open ' + appName} title={title} {...botHandlers}>
        <Bot />
      </button>
    </main>
  );
}
