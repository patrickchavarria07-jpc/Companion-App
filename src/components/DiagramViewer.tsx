import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { downloadDiagram } from '../diagram-export';

const MIN_ZOOM = 50, MAX_ZOOM = 300, ZOOM_STEP = 25;
const clampZoom = (value: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));

/** The enlarged view is local SVG, not HTML or data supplied by the model. */
export function DiagramViewer({ graphic, figureClass, caption, note, warning }: { graphic: ReactNode; figureClass: string; caption?: string; note?: string; warning?: string }) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [exportStatus, setExportStatus] = useState('');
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
        const focusable = Array.from(dialog.current.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]'));
        if (!focusable.length) return;
        const index = focusable.indexOf(document.activeElement as HTMLElement);
        if (event.shiftKey && index <= 0) { event.preventDefault(); focusable[focusable.length - 1].focus(); }
        else if (!event.shiftKey && (index === -1 || index === focusable.length - 1)) { event.preventDefault(); focusable[0].focus(); }
      }
    };
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.deltaY === 0) return;
      event.preventDefault();
      setZoom(current => clampZoom(current + (event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)));
    };
    const viewer = dialog.current;
    viewer?.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey, true);
    return () => { viewer?.removeEventListener('wheel', onWheel); window.removeEventListener('keydown', onKey, true); returnFocus?.focus(); };
  }, [open]);
  const exportFigure = async (format: 'svg' | 'png') => {
    const figure = trigger.current?.closest('figure');
    const svg = figure?.querySelector<SVGSVGElement>('svg[role="img"]');
    if (!svg) { setExportStatus('Diagram is not available for export.'); return; }
    setExportStatus(`Preparing ${format.toUpperCase()}…`);
    try {
      const background = figure ? window.getComputedStyle(figure).backgroundColor : undefined;
      await downloadDiagram(svg, format, background && background !== 'transparent' && background !== 'rgba(0, 0, 0, 0)' ? background : undefined);
      setExportStatus(`${format.toUpperCase()} downloaded.`);
    } catch {
      setExportStatus(`${format.toUpperCase()} export failed. Try again.`);
    }
  };
  return <>
    <div className="diagram-actions">
      <button type="button" ref={trigger} className="diagram-expand" onClick={() => { setZoom(100); setOpen(true); }} aria-label="Expand diagram">Expand diagram</button>
      <button type="button" className="diagram-export" aria-label="Download SVG" onClick={() => void exportFigure('svg')}>Download SVG</button>
      <button type="button" className="diagram-export" aria-label="Download PNG" onClick={() => void exportFigure('png')}>Download PNG</button>
      {exportStatus && <span className="diagram-export-status" role="status">{exportStatus}</span>}
    </div>
    {open && createPortal(<div className="diagram-viewer-backdrop" onClick={() => setOpen(false)}>
      <div ref={dialog} className="diagram-viewer" role="dialog" aria-modal="true" aria-label="Expanded diagram" onClick={event => event.stopPropagation()}>
        <div className="diagram-viewer-header">
          <strong>Diagram</strong>
          <div className="diagram-zoom-controls" role="group" aria-label="Diagram zoom">
            <button type="button" onClick={() => setZoom(value => clampZoom(value - ZOOM_STEP))} disabled={zoom === MIN_ZOOM} aria-label="Zoom out">−</button>
            <button type="button" onClick={() => setZoom(100)} aria-label="Reset diagram zoom" title="Reset zoom">{zoom}%</button>
            <button type="button" onClick={() => setZoom(value => clampZoom(value + ZOOM_STEP))} disabled={zoom === MAX_ZOOM} aria-label="Zoom in">+</button>
          </div>
          <button ref={closeButton} type="button" onClick={() => setOpen(false)} aria-label="Close expanded diagram">Close</button>
        </div>
        <div className="diagram-viewer-scroll" tabIndex={0} aria-label="Scrollable diagram">
          <figure className={figureClass} style={{ zoom: zoom / 100 }}>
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
