import type { Dir } from "../sim/dir";

/** Screen size of one tile's diamond. 2:1 dimetric, as in A-Train III and SimCity 2000. */
export const TILE_W = 64;
export const TILE_H = 32;

/**
 * The map can be seen from four sides. `turns` is how many quarter turns clockwise it has been
 * turned on screen; the map's size is needed to turn it about its own corner. Grid space is the
 * world's own; view space is the turned grid, laid out the way the screen shows it.
 */
let turns = 0;
let mapWidth = 1;
let mapHeight = 1;

/** Turns the view: `quarterTurns` clockwise from the map's own way up, for a map of this size. */
export function setView(quarterTurns: number, width: number, height: number): void {
  turns = ((quarterTurns % 4) + 4) % 4;
  mapWidth = width;
  mapHeight = height;
}

/** Quarter turns clockwise the view is turned, 0–3. */
export function viewTurns(): number {
  return turns;
}

/** Grid point → view point. */
export function toView(gx: number, gy: number): { x: number; y: number } {
  switch (turns) {
    case 1:
      return { x: mapHeight - gy, y: gx };
    case 2:
      return { x: mapWidth - gx, y: mapHeight - gy };
    case 3:
      return { x: gy, y: mapWidth - gx };
    default:
      return { x: gx, y: gy };
  }
}

/** View point → grid point. */
export function fromView(vx: number, vy: number): { x: number; y: number } {
  switch (turns) {
    case 1:
      return { x: vy, y: mapHeight - vx };
    case 2:
      return { x: mapWidth - vx, y: mapHeight - vy };
    case 3:
      return { x: mapWidth - vy, y: vx };
    default:
      return { x: vx, y: vy };
  }
}

/** The view-space box covering grid box (x0, y0)–(x1, y1). */
export function viewBox(x0: number, y0: number, x1: number, y1: number): { x0: number; y0: number; x1: number; y1: number } {
  const a = toView(x0, y0);
  const b = toView(x1, y1);
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

/** A grid direction as it points in view space. */
export function viewDir(d: Dir): Dir {
  return ((d + turns) % 4) as Dir;
}

/** View space → world pixels. View x runs down-right on screen, view y runs down-left. */
export function project(vx: number, vy: number): { x: number; y: number } {
  return { x: ((vx - vy) * TILE_W) / 2, y: ((vx + vy) * TILE_H) / 2 };
}

/** Grid space → world pixels, through the view's turn. */
export function toScreen(gx: number, gy: number): { x: number; y: number } {
  const v = toView(gx, gy);
  return project(v.x, v.y);
}

/** World pixels → grid space (continuous; floor for the tile). */
export function toGrid(sx: number, sy: number): { x: number; y: number } {
  const a = sx / (TILE_W / 2);
  const b = sy / (TILE_H / 2);
  return fromView((a + b) / 2, (b - a) / 2);
}
