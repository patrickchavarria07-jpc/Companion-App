import { captureRegion, minimumCapturePixels } from '../shared/capture';
import type { CaptureOverlayBridge, CaptureRegion } from '../shared/protocol';
import './capture.css';

const bridge = (window as unknown as { buddy: CaptureOverlayBridge }).buddy;
const image = document.querySelector<HTMLImageElement>('#frame')!;
const selection = document.querySelector<HTMLDivElement>('#selection')!;
const dimensions = document.querySelector<HTMLOutputElement>('#dimensions')!;

document.addEventListener('contextmenu', event => {
  event.preventDefault();
  bridge.finish(null);
});

async function initialize() {
  const frame = await bridge.frame();
  document.documentElement.dataset.theme = frame.theme;
  const url = URL.createObjectURL(new Blob([frame.png as BlobPart], { type: 'image/png' }));
  try {
    image.src = url;
    await image.decode();
  } finally {
    URL.revokeObjectURL(url);
  }

  let drag: { pointerId: number; x: number; y: number } | undefined;
  let finishing = false;

  function update(event: PointerEvent): CaptureRegion {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const region = captureRegion(drag!, { x: event.clientX, y: event.clientY }, viewport, frame.size);
    selection.hidden = region.width === 0 || region.height === 0;
    selection.style.left = region.x / frame.size.width * 100 + '%';
    selection.style.top = region.y / frame.size.height * 100 + '%';
    selection.style.width = region.width / frame.size.width * 100 + '%';
    selection.style.height = region.height / frame.size.height * 100 + '%';
    dimensions.textContent = `${region.width} × ${region.height}`;
    dimensions.classList.toggle('inside', region.y / frame.size.height * viewport.height < 32);
    return region;
  }

  document.body.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag || finishing) return;
    drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    document.body.setPointerCapture(event.pointerId);
  });
  document.body.addEventListener('pointermove', event => {
    if (drag?.pointerId === event.pointerId) update(event);
  });
  document.body.addEventListener('lostpointercapture', event => {
    if (drag?.pointerId !== event.pointerId) return;
    drag = undefined;
    selection.hidden = true;
  });
  document.body.addEventListener('pointerup', event => {
    if (event.button !== 0 || drag?.pointerId !== event.pointerId) return;
    const region = update(event);
    drag = undefined;
    if (region.width < minimumCapturePixels || region.height < minimumCapturePixels) {
      selection.hidden = true;
      return;
    }

    finishing = true;
    const canvas = document.createElement('canvas');
    canvas.width = region.width;
    canvas.height = region.height;
    const context = canvas.getContext('2d');
    if (!context) {
      bridge.finish(null);
      return;
    }
    context.drawImage(image, region.x, region.y, region.width, region.height, 0, 0, region.width, region.height);
    canvas.toBlob(async blob => {
      bridge.finish(blob ? { region, png: new Uint8Array(await blob.arrayBuffer()) } : null);
    }, 'image/png');
  });
  bridge.ready();
}

void initialize().catch(error => console.error('Could not display the captured frame.', error));
