/**
 * The growth log: every change to a town building, filed by the day it happened, so the map can be
 * replayed (src/ui/replay.ts). Each change is four numbers, [tile, fromLevel, toLevel, use], with
 * level 0 for no building. Kept for the last HISTORY_DAYS days, and saved.
 */

/** One day of building changes: [tile, fromLevel, toLevel, use] for each, in the order they happened. */
export interface GrowthDay {
  day: number;
  changes: number[];
}

/** Numbers in each change. */
const QUAD = 4;

/**
 * Sets the arrays as `changes` leave them (forward) or found them (back), walking the changes in
 * order or in reverse. A tile with a building is marked as one (town 0 where there was none, which
 * only the drawing reads); a tile at level 0 has none.
 */
export function applyChanges(
  map: { buildingOf: Int32Array; buildingLevel: Uint8Array; buildingUse: Uint8Array },
  changes: readonly number[],
  forward: boolean,
): void {
  const n = Math.floor(changes.length / QUAD);
  for (let k = 0; k < n; k++) {
    const i = (forward ? k : n - 1 - k) * QUAD;
    const tile = changes[i]!;
    const level = forward ? changes[i + 2]! : changes[i + 1]!;
    map.buildingLevel[tile] = level;
    map.buildingUse[tile] = changes[i + 3]!;
    if (level === 0) map.buildingOf[tile] = -1;
    else if (map.buildingOf[tile] === -1) map.buildingOf[tile] = 0;
  }
}
