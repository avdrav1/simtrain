/** Screen size of one tile's diamond. 2:1 dimetric, as in A-Train III and SimCity 2000. */
export const TILE_W = 64;
export const TILE_H = 32;

/** Grid space → world pixels. Grid x runs down-right on screen, grid y runs down-left. */
export function toScreen(gx: number, gy: number): { x: number; y: number } {
  return { x: ((gx - gy) * TILE_W) / 2, y: ((gx + gy) * TILE_H) / 2 };
}

/** World pixels → grid space (continuous; floor for the tile). */
export function toGrid(sx: number, sy: number): { x: number; y: number } {
  const a = sx / (TILE_W / 2);
  const b = sy / (TILE_H / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}
