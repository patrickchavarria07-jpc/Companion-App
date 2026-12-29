import { useRef, type PointerEvent } from 'react';
import type { ResizeEdge } from '../../shared/protocol';
import { api } from '../api';

const handles: { edge: ResizeEdge; className: string }[] = [
  { edge: 'left', className: 'resize-handle left' },
  { edge: 'right', className: 'resize-handle right' },
  { edge: 'top', className: 'resize-handle top' },
  { edge: 'bottom', className: 'resize-handle bottom' },
  { edge: 'top-left', className: 'resize-handle corner top-left' },
  { edge: 'top-right', className: 'resize-handle corner top-right' },
  { edge: 'bottom-left', className: 'resize-handle corner bottom-left' },
  { edge: 'bottom-right', className: 'resize-handle corner bottom-right' },
];

/**
 * Invisible resize strips on the expanded panel's edges/corners. The window is frameless and
 * transparent, so native resize borders show a misleading not-allowed cursor; these handles
 * show the proper resize cursors and drive the resize over IPC (main reads the cursor, like
 * window dragging). They sit above the panel content but only occupy the outermost 8px.
 */
export function ResizeHandles() {
  const active = useRef<ResizeEdge | null>(null);

  function handlers(edge: ResizeEdge) {
    return {
      onPointerDown(event: PointerEvent<HTMLDivElement>) {
        if (event.button !== 0) return;
        event.preventDefault();
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* capture is best-effort */ }
        active.current = edge;
        api.resizeWindow(edge, 'start');
      },
      onPointerMove() {
        if (active.current) api.resizeWindow(active.current, 'move');
      },
      onPointerUp: finish,
      onPointerCancel: finish,
      onLostPointerCapture: finish,
    };
  }

  function finish() {
    if (!active.current) return;
    const edge = active.current;
    active.current = null;
    api.resizeWindow(edge, 'end');
  }

  return (
    <>
      {handles.map(({ edge, className }) => (
        <div key={edge} className={className} aria-hidden="true" {...handlers(edge)} />
      ))}
    </>
  );
}
