const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const STYLE_PROPERTIES = [
  'fill', 'stroke', 'stroke-width', 'stroke-linejoin', 'stroke-linecap', 'stroke-dasharray',
  'fill-opacity', 'stroke-opacity', 'opacity', 'font-family', 'font-size', 'font-weight',
  'text-anchor', 'paint-order', 'visibility', 'display',
] as const;

/**
 * Serialize the app-owned SVG with computed presentation attributes inlined. External stylesheets
 * do not travel with a downloaded file, and no model-supplied markup is ever accepted by the parser.
 */
export function diagramSvgMarkup(svg: SVGSVGElement, background?: string): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', SVG_NAMESPACE);
  const originalElements = [svg, ...Array.from(svg.querySelectorAll<SVGElement>('*'))];
  const clonedElements = [clone, ...Array.from(clone.querySelectorAll<SVGElement>('*'))];
  originalElements.forEach((element, index) => {
    const copy = clonedElements[index];
    if (!copy || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return;
    const computed = window.getComputedStyle(element);
    for (const property of STYLE_PROPERTIES) {
      const value = computed.getPropertyValue(property);
      if (value) (copy as SVGElement).style.setProperty(property, value);
    }
  });
  if (background) {
    const viewBox = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
    if (viewBox.length === 4 && viewBox.every(Number.isFinite)) {
      const rect = document.createElementNS(SVG_NAMESPACE, 'rect');
      rect.setAttribute('x', String(viewBox[0]));
      rect.setAttribute('y', String(viewBox[1]));
      rect.setAttribute('width', String(viewBox[2]));
      rect.setAttribute('height', String(viewBox[3]));
      rect.setAttribute('fill', background);
      rect.setAttribute('stroke', 'none');
      clone.insertBefore(rect, clone.firstChild);
    }
  }
  return new XMLSerializer().serializeToString(clone);
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Keep the object URL alive through the click's task, then release it.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The diagram could not be rasterized.'));
    image.src = url;
  });
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG export is unavailable.')), 'image/png'));
}

/** Export locally; there are no network requests or remote image dependencies. */
export async function downloadDiagram(svg: SVGSVGElement, format: 'svg' | 'png', background?: string): Promise<void> {
  if (format === 'svg') {
    saveBlob(new Blob([diagramSvgMarkup(svg)], { type: 'image/svg+xml;charset=utf-8' }), 'diagram.svg');
    return;
  }
  const viewBox = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const width = viewBox.length === 4 && viewBox[2] > 0 ? viewBox[2] : 480;
  const height = viewBox.length === 4 && viewBox[3] > 0 ? viewBox[3] : 330;
  const scale = Math.min(2, 2400 / Math.max(width, height));
  const markup = diagramSvgMarkup(svg, background);
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('PNG export is unavailable.');
    context.fillStyle = background || '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    saveBlob(await canvasBlob(canvas), 'diagram.png');
  } finally {
    URL.revokeObjectURL(url);
  }
}
