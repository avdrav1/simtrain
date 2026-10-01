/** A factory covers a square this many tiles on a side. */
export const FACTORY_SIZE = 2;
/** A station collects a factory's output when any platform tile is within this many tiles (Chebyshev) of it. */
export const FACTORY_CATCHMENT = 3;
/** Tonnes of materials a factory makes at the top of every game hour. */
export const FACTORY_OUTPUT = 10;
/** Tonnes of materials a station's yard holds. */
export const STOCKPILE_CAPACITY = 200;
/** Game minutes a train spends off the map after leaving by an exit; it comes back full. */
export const OFF_MAP_MINUTES = 60;

export interface Factory {
  id: number;
  name: string;
  /** North (top-left in grid terms) corner of the footprint. */
  x: number;
  y: number;
  /** Footprint tiles; track and stations cannot be built over them. */
  tiles: number[];
}

/** Chebyshev distance from tile (x, y) to the footprint of a factory whose north corner is (fx, fy); 0 on it. */
export function distanceToFactory(fx: number, fy: number, x: number, y: number): number {
  const dx = Math.max(fx - x, 0, x - (fx + FACTORY_SIZE - 1));
  const dy = Math.max(fy - y, 0, y - (fy + FACTORY_SIZE - 1));
  return Math.max(dx, dy);
}
