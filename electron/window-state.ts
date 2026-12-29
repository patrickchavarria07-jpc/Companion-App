import { readFile, rename, writeFile } from 'node:fs/promises';
import type { ResizeEdge } from '../shared/protocol';
import { isRecord } from './validation';

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Area = Point & Size;
export type WindowState = Point & { panelSize?: Size };

/** Moves a window of `size` at `point` the minimum distance needed to fit fully inside `area`. */
export function clampToArea(point: Point, size: Size, area: Area): Point {
  return {
    x: Math.max(area.x, Math.min(point.x, area.x + area.width - size.width)),
    y: Math.max(area.y, Math.min(point.y, area.y + area.height - size.height)),
  };
}

/**
 * How near a monitor edge the companion must be released for it to dock there. The window is only
 * snapped when it is left this close, so it can otherwise be parked anywhere — including the middle
 * of the screen, where it stays put.
 */
export const dockDistance = 44;

/** True when `point` is within `dockDistance` of the left or right edge of `workArea`. */
export function isNearEdgeSide(point: Point, size: Size, area: Area, distance = dockDistance): boolean {
  const left = Math.abs(point.x - area.x);
  const right = Math.abs((point.x + size.width) - (area.x + area.width));
  return Math.min(left, right) <= distance;
}

/**
 * Docks the companion flush to the left or right monitor edge after a drag, but only if it was
 * released near that edge. Everywhere else the position is kept exactly where it was dropped (just
 * clamped so the window stays fully visible), so the app can sit in the centre of the screen.
 */
export function dockToEdgeSide(point: Point, size: Size, area: Area, distance = dockDistance): Point {
  const clamped = clampToArea(point, size, area);
  if (!isNearEdgeSide(clamped, size, area, distance)) return clamped;
  const left = Math.abs(clamped.x - area.x);
  const right = Math.abs((clamped.x + size.width) - (area.x + area.width));
  return { ...clamped, x: left <= right ? area.x : area.x + area.width - size.width };
}

/** Computes clamped bounds for either the collapsed widget or expanded panel from the widget anchor. */
export function computeWindowBounds(
  anchor: Point,
  compact: Size,
  panel: Size,
  open: boolean,
  workArea: Area,
): Area {
  const width = open ? Math.min(panel.width, workArea.width) : compact.width;
  const height = open ? Math.min(panel.height, workArea.height) : compact.height;
  // Keep the panel attached to whichever monitor edge the compact widget is nearest.
  const leftDistance = Math.abs(anchor.x - workArea.x);
  const rightDistance = Math.abs((anchor.x + compact.width) - (workArea.x + workArea.width));
  const onLeft = leftDistance <= rightDistance;
  const target = open
    ? { x: onLeft ? anchor.x : anchor.x + compact.width - width, y: anchor.y + compact.height - height }
    : anchor;
  return { ...clampToArea(target, { width, height }, workArea), width, height };
}

/**
 * Bounds after dragging `edge` by (`dx`, `dy`) from `start`: the dragged edge(s) follow the
 * cursor, the opposite edge stays fixed, the result never drops below `minimum` (again keeping
 * the fixed edge put), and — when a work `area` is given — never extends outside it.
 */
export function resizedBounds(start: Area, edge: ResizeEdge, dx: number, dy: number, minimum: Size, area?: Area): Area {
  let { x, y, width, height } = start;
  const left = edge.includes('left');
  const right = edge.includes('right');
  const top = edge.includes('top');
  const bottom = edge.includes('bottom');
  if (left) { x += dx; width -= dx; }
  if (right) width += dx;
  if (top) { y += dy; height -= dy; }
  if (bottom) height += dy;
  if (width < minimum.width) {
    if (left && !right) x -= minimum.width - width;
    width = minimum.width;
  }
  if (height < minimum.height) {
    if (top && !bottom) y -= minimum.height - height;
    height = minimum.height;
  }
  if (area) {
    if (x < area.x) { width -= area.x - x; x = area.x; }
    if (y < area.y) { height -= area.y - y; y = area.y; }
    if (x + width > area.x + area.width) width = area.x + area.width - x;
    if (y + height > area.y + area.height) height = area.y + area.height - y;
  }
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

/** Derives the collapsed-widget anchor from the current window bounds. */
export function anchorFromBounds(bounds: Area, compact: Size, expanded: boolean, workArea?: Area): Point {
  const onLeft = workArea && Math.abs(bounds.x - workArea.x) <=
    Math.abs(bounds.x + bounds.width - workArea.x - workArea.width);
  return expanded
    ? { x: onLeft ? bounds.x : bounds.x + bounds.width - compact.width, y: bounds.y + bounds.height - compact.height }
    : { x: bounds.x, y: bounds.y };
}

/** Persists the widget position between launches. Writes are serialized and failures are ignored. */
export function createPositionStore(file: string) {
  let queue: Promise<void> = Promise.resolve();
  return {
    async load(): Promise<WindowState | undefined> {
      try {
        const value: unknown = JSON.parse(await readFile(file, 'utf8'));
        if (isRecord(value) && Number.isFinite(value.x) && Number.isFinite(value.y)) {
          const panel = value.panelSize;
          const panelSize = isRecord(panel) && typeof panel.width === 'number' && typeof panel.height === 'number'
            && Number.isFinite(panel.width) && Number.isFinite(panel.height)
            && panel.width >= 360 && panel.width <= 4096 && panel.height >= 400 && panel.height <= 4096
            ? { width: Math.round(panel.width), height: Math.round(panel.height) } : undefined;
          return { x: Math.round(value.x as number), y: Math.round(value.y as number), ...(panelSize && { panelSize }) };
        }
      } catch {
        // Missing or unreadable: fall back to the default position.
      }
      return undefined;
    },
    save(point: WindowState): Promise<void> {
      queue = queue.then(async () => {
        const temp = file + '.tmp';
        await writeFile(temp, JSON.stringify({ x: Math.round(point.x), y: Math.round(point.y), ...(point.panelSize && { panelSize: { width: Math.round(point.panelSize.width), height: Math.round(point.panelSize.height) } }) }));
        await rename(temp, file);
      }).catch(() => {});
      return queue;
    },
  };
}
