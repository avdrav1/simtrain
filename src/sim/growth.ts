/** Each town starts one building job at every multiple of this many game minutes. */
export const BUILD_INTERVAL = 15;
/** Tonnes of materials per storey: a new house costs this, raising a building to height h costs h times this. */
export const STOREY_COST = 10;
export const MAX_LEVEL = 4;
/** Towns build within this Chebyshev distance of their centre. */
export const GROWTH_RADIUS = 6;
/** Tallest building allowed at Chebyshev distance `dist` from a town centre: 4 near the middle, down to 1 at the edge. */
export function maxLevelAt(dist: number): number {
  return Math.max(1, MAX_LEVEL - Math.floor(dist / 2));
}
