import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** The enlarged view is local SVG, not HTML or data supplied by the model. */
export function DiagramViewer({ graphic, figureClass, caption, note, warning }: { graphic: ReactNode; figureClass: string; caption?: string; note?: string; warning?: string }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const returnFocus = trigger.current;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      } else if (event.key === 'Tab' && dialog.current) {
        const focusable = Array.from(dialog.current.querySelectorAll<HTMLElement>('button, [tabindex="0"]'));
        if (!focusable.length) return;
        const index = focusable.indexOf(document.activeElement as HTMLElement);
        if (event.shiftKey && index <= 0) { event.preventDefault(); focusable[focusable.length - 1].focus(); }
        else if (!event.shiftKey && (index === -1 || index === focusable.length - 1)) { event.preventDefault(); focusable[0].focus(); }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); returnFocus?.focus(); };
  }, [open]);
  return <>
    <button type="button" ref={trigger} className="diagram-expand" onClick={() => setOpen(true)} aria-label="Expand diagram">Expand diagram</button>
    {open && createPortal(<div className="diagram-viewer-backdrop" onClick={() => setOpen(false)}>
      <div ref={dialog} className="diagram-viewer" role="dialog" aria-modal="true" aria-label="Expanded diagram" onClick={event => event.stopPropagation()}>
        <div className="diagram-viewer-header"><strong>Diagram</strong><button ref={closeButton} type="button" onClick={() => setOpen(false)} aria-label="Close expanded diagram">Close</button></div>
        <div className="diagram-viewer-scroll" tabIndex={0} aria-label="Scrollable diagram">
          <figure className={figureClass}>
            {graphic}
            {caption && <figcaption>{caption}</figcaption>}
            {warning && <p className="circle-answer-warning" role="status">{warning}</p>}
            {note && <small>{note}</small>}
          </figure>
        </div>
      </div>
    </div>, document.body)}
  </>;
}
