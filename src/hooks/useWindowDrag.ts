import { useRef, type PointerEvent } from 'react';
import { api } from '../api';

/**
 * Pointer handlers that move the frameless window: the collapsed bot (where a short press is a
 * click and a 5px move is a drag) and the expanded panel's header.
 */
export function useWindowDrag(onClickBot: () => void) {
  const pointer = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const panelDrag = useRef(false);

  function finishBot(event: PointerEvent<HTMLButtonElement>) {
    if (!pointer.current) return;
    dragged.current = pointer.current.moved || event.type === 'pointercancel';
    pointer.current = null;
    api.drag('end');
  }

  const bot = {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      pointer.current = { x: event.screenX, y: event.screenY, moved: false };
      dragged.current = false;
      api.drag('start');
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      const start = pointer.current;
      if (!start) return;
      if (Math.hypot(event.screenX - start.x, event.screenY - start.y) >= 5) start.moved = true;
      if (start.moved) api.drag('move');
    },
    onPointerUp: finishBot,
    onPointerCancel: finishBot,
    onLostPointerCapture: finishBot,
    onClick(event: { detail: number }) {
      // detail === 0 means keyboard activation, which is never a drag.
      if (event.detail === 0 || !dragged.current) onClickBot();
    },
  };

  function endPanelDrag() {
    if (!panelDrag.current) return;
    panelDrag.current = false;
    api.drag('end');
  }

  const header = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0 || (event.target as Element).closest('button')) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      panelDrag.current = true;
      api.drag('start');
    },
    onPointerMove() { if (panelDrag.current) api.drag('move'); },
    onPointerUp: endPanelDrag,
    onPointerCancel: endPanelDrag,
    onLostPointerCapture: endPanelDrag,
  };

  return { bot, header };
}
