import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderBotPng } from '../electron/icon';
import {
  anchorFromBounds, clampToArea, computeWindowBounds, createPositionStore, dockDistance, dockToEdgeSide, isNearEdgeSide, resizedBounds,
} from '../electron/window-state';

const area = { x: 0, y: 0, width: 1920, height: 1040 };
const size = { width: 104, height: 104 };
const panel = { width: 460, height: 650 };

describe('clampToArea and window bounds', () => {
  it('keeps positions that already fit', () => {
    expect(clampToArea({ x: 500, y: 300 }, size, area)).toEqual({ x: 500, y: 300 });
  });

  it('pulls off-screen positions back inside the work area', () => {
    expect(clampToArea({ x: 5000, y: -20 }, size, area)).toEqual({ x: 1816, y: 0 });
    expect(clampToArea({ x: -300, y: 2000 }, size, { x: -1280, y: 0, width: 1280, height: 1000 })).toEqual({ x: -300, y: 896 });
  });

  it('computes expanded and collapsed bounds anchored to the widget corner', () => {
    expect(computeWindowBounds({ x: 1700, y: 800 }, size, panel, true, area))
      .toEqual({ x: 1344, y: 254, width: 460, height: 650 });
    expect(computeWindowBounds({ x: 20, y: 20 }, size, panel, true, area))
      .toEqual({ x: 20, y: 0, width: 460, height: 650 });
    expect(anchorFromBounds({ x: 1344, y: 254, width: 460, height: 650 }, size, true))
      .toEqual({ x: 1700, y: 800 });
    expect(anchorFromBounds({ x: 50, y: 60, width: 104, height: 104 }, size, false))
      .toEqual({ x: 50, y: 60 });
  });

  it('keeps the collapsed widget on the left after dragging the panel there', () => {
    const bounds = { x: area.x, y: 100, ...panel };
    const anchor = anchorFromBounds(bounds, size, true, area);
    expect(computeWindowBounds(anchor, size, panel, false, area).x).toBe(area.x);
  });

  it('docks to a side only when released near that edge', () => {
    // Flush against either edge snaps exactly to it.
    expect(dockToEdgeSide({ x: 0, y: 300 }, size, area).x).toBe(0);
    expect(dockToEdgeSide({ x: 1816, y: 300 }, size, area).x).toBe(1816);
    // Slightly in from the edge still docks.
    expect(dockToEdgeSide({ x: dockDistance - 1, y: 300 }, size, area).x).toBe(0);
    expect(dockToEdgeSide({ x: 1816 - (dockDistance - 1), y: 300 }, size, area).x).toBe(1816);
    // Vertical position is never changed by docking.
    expect(dockToEdgeSide({ x: 2, y: 640 }, size, area)).toEqual({ x: 0, y: 640 });
  });

  it('leaves the companion where it was dropped in the middle of the screen', () => {
    // The old behaviour snapped any drop to the nearest side; the middle must now stay put.
    for (const x of [200, 700, 960, 1200, 1600]) {
      expect(dockToEdgeSide({ x, y: 420 }, size, area)).toEqual({ x, y: 420 });
    }
    expect(dockToEdgeSide({ x: 960, y: 468 }, size, area)).toEqual({ x: 960, y: 468 });
  });

  it('stops snapping just past the dock distance', () => {
    const justOutside = dockDistance + 1;
    expect(isNearEdgeSide({ x: justOutside, y: 0 }, size, area)).toBe(false);
    expect(dockToEdgeSide({ x: justOutside, y: 300 }, size, area).x).toBe(justOutside);
    const rightOutside = { x: area.x + area.width - size.width - justOutside, y: 300 };
    expect(isNearEdgeSide(rightOutside, size, area)).toBe(false);
    expect(dockToEdgeSide(rightOutside, size, area)).toEqual(rightOutside);
  });

  it('keeps an off-screen drop fully visible even when it does not dock', () => {
    expect(dockToEdgeSide({ x: 5000, y: 300 }, size, area)).toEqual({ x: 1816, y: 300 });
    expect(dockToEdgeSide({ x: 960, y: -50 }, size, area)).toEqual({ x: 960, y: 0 });
  });

  it('renders a valid RGBA PNG icon buffer', () => {
    const png = renderBotPng(32);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(png.readUInt32BE(16)).toBe(32);
    expect(png.readUInt32BE(20)).toBe(32);
  });
});

describe('createPositionStore', () => {
  let dir: string;
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'buddy-window-')); });
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  it('round-trips the last saved position', async () => {
    const file = join(dir, 'window-state.json');
    const store = createPositionStore(file);
    expect(await store.load()).toBeUndefined();
    void store.save({ x: 10.4, y: 20 });
    await store.save({ x: 300, y: 400.6 });
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ x: 300, y: 401 });
    expect(await createPositionStore(file).load()).toEqual({ x: 300, y: 401 });
  });

  it('persists panel dimensions and ignores invalid saved sizes', async () => {
    const file = join(dir, 'window-state.json');
    const store = createPositionStore(file);
    await store.save({ x: 20, y: 30, panelSize: { width: 512, height: 480 } });
    expect(await store.load()).toEqual({ x: 20, y: 30, panelSize: { width: 512, height: 480 } });
    await writeFile(file, JSON.stringify({ x: 20, y: 30, panelSize: { width: -1, height: 99999 } }));
    expect(await store.load()).toEqual({ x: 20, y: 30 });
  });

  it('ignores invalid files and swallows write errors', async () => {
    const file = join(dir, 'window-state.json');
    await writeFile(file, '{"x":"left","y":1}');
    expect(await createPositionStore(file).load()).toBeUndefined();
    await writeFile(file, 'garbage');
    expect(await createPositionStore(file).load()).toBeUndefined();
    await expect(createPositionStore(join(dir, 'missing', 'state.json')).save({ x: 1, y: 2 })).resolves.toBeUndefined();
  });

  it('resizes from the dragged edge, keeping the opposite edge fixed', () => {
    const start = { x: 100, y: 100, width: 460, height: 470 };
    const minimum = { width: 360, height: 400 };
    expect(resizedBounds(start, 'right', 40, 0, minimum)).toEqual({ x: 100, y: 100, width: 500, height: 470 });
    expect(resizedBounds(start, 'left', -30, 0, minimum)).toEqual({ x: 70, y: 100, width: 490, height: 470 });
    expect(resizedBounds(start, 'bottom', 0, 30, minimum)).toEqual({ x: 100, y: 100, width: 460, height: 500 });
    expect(resizedBounds(start, 'top-left', -10, -20, minimum)).toEqual({ x: 90, y: 80, width: 470, height: 490 });
  });

  it('clamps resized bounds to the minimum size and the work area', () => {
    const start = { x: 100, y: 100, width: 460, height: 470 };
    const minimum = { width: 360, height: 400 };
    // Dragging the left edge right past the minimum stops at 360 wide, right edge fixed (560).
    expect(resizedBounds(start, 'left', 200, 0, minimum)).toEqual({ x: 200, y: 100, width: 360, height: 470 });
    // Dragging the right edge beyond the work area stops at its right edge.
    expect(resizedBounds(start, 'right', 5000, 0, minimum, area)).toEqual({ x: 100, y: 100, width: 1820, height: 470 });
    // Dragging the top edge above the work area stops at its top.
    expect(resizedBounds(start, 'top', 0, -500, minimum, area)).toEqual({ x: 100, y: 0, width: 460, height: 570 });
  });
});
