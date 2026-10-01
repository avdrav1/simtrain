/** Grid directions. x grows east, y grows south. */
export type Dir = 0 | 1 | 2 | 3;
export const N: Dir = 0;
export const E: Dir = 1;
export const S: Dir = 2;
export const W: Dir = 3;
export const DIRS: readonly Dir[] = [N, E, S, W];

const DX = [0, 1, 0, -1] as const;
const DY = [-1, 0, 1, 0] as const;

export function dx(d: Dir): number {
  return DX[d];
}

export function dy(d: Dir): number {
  return DY[d];
}

export function opposite(d: Dir): Dir {
  return ((d + 2) % 4) as Dir;
}

export function bit(d: Dir): number {
  return 1 << d;
}

/** Edges present in a track mask, in N,E,S,W order. */
export function edgesOf(mask: number): Dir[] {
  return DIRS.filter((d) => (mask & bit(d)) !== 0);
}

/** Direction from tile a to orthogonally adjacent tile b, or null if not adjacent. */
export function dirBetween(ax: number, ay: number, bx: number, by: number): Dir | null {
  for (const d of DIRS) {
    if (ax + DX[d] === bx && ay + DY[d] === by) return d;
  }
  return null;
}
