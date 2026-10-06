/** A factory covers a square this many tiles on a side. */
export const FACTORY_SIZE = 2;
/** A station collects a factory's output when any platform tile is within this many tiles (Chebyshev) of it. */
export const FACTORY_CATCHMENT = 3;
/** Tonnes of materials a factory makes at the top of every game hour. */
export const FACTORY_OUTPUT = 10;
/** Tonnes of each cargo a station's yard holds. */
export const STOCKPILE_CAPACITY = 200;
/** Game minutes a train spends off the map after leaving by an exit; it comes back full. */
export const OFF_MAP_MINUTES = 60;
/** What factories are, by name; the kind decides the cargo (see factoryCargo). */
export const FACTORY_KINDS = ["Quarry", "Brickworks", "Cement Works", "Sawmill", "Timber Yard"];
/** Factories keep at least this far apart, straight line between their north corners. */
export const FACTORY_SPACING = 12;

/** What freight trains carry: Timber builds houses and their first storeys, Stone the taller ones. */
export type Cargo = "timber" | "stone";
export const CARGOES: readonly Cargo[] = ["timber", "stone"];
/** Tonnes of each cargo, as in a yard. */
export type Stock = Record<Cargo, number>;

export function emptyStock(): Stock {
  return { timber: 0, stone: 0 };
}

export function stockTotal(stock: Stock): number {
  return stock.timber + stock.stone;
}

/** What a factory makes, from its kind in its name: sawmills and timber yards make Timber, the rest Stone. */
export function factoryCargo(name: string): Cargo {
  return /sawmill|timber/i.test(name) ? "timber" : "stone";
}

/** Storeys up to this one are built of Timber; above it, of Stone. */
export const TIMBER_STOREYS = 2;

/** The cargo it takes to build a building up to `level` storeys. */
export function storeyCargo(level: number): Cargo {
  return level <= TIMBER_STOREYS ? "timber" : "stone";
}

export interface Factory {
  id: number;
  name: string;
  /** What it makes. */
  cargo: Cargo;
  /** North (top-left in grid terms) corner of the footprint. */
  x: number;
  y: number;
  /** Footprint tiles; track and stations cannot be built over them. */
  tiles: number[];
  /** Run out and closed for good: it makes nothing more, though it still stands (see events.ts). */
  closed: boolean;
}

/** Chebyshev distance from tile (x, y) to the footprint of a factory whose north corner is (fx, fy); 0 on it. */
export function distanceToFactory(fx: number, fy: number, x: number, y: number): number {
  const dx = Math.max(fx - x, 0, x - (fx + FACTORY_SIZE - 1));
  const dy = Math.max(fy - y, 0, y - (fy + FACTORY_SIZE - 1));
  return Math.max(dx, dy);
}
