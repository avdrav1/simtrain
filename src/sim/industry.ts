import { type HistDate, worksEra } from "./history";

/** A factory covers a square this many tiles on a side. */
export const FACTORY_SIZE = 2;
/** A station collects a factory's output when any platform tile is within this many tiles (Chebyshev) of it. */
export const FACTORY_CATCHMENT = 3;
/** Tonnes of materials a level-1 factory makes at the top of every game hour; level n makes n times this. */
export const FACTORY_OUTPUT = 10;
/** Highest level a factory grows to. */
export const FACTORY_MAX_LEVEL = 4;
/** A day loses output when more than this share of what the factory made found no room in its yards. */
export const FACTORY_LOSS_SHARE = 0.25;
/** Days in a row losing output after which a factory drops a level. */
export const FACTORY_SHRINK_DAYS = 3;
/** Tonnes of each cargo a station's yard holds. */
export const STOCKPILE_CAPACITY = 200;
/** Game minutes a train spends off the map after leaving by an exit; it comes back full. */
export const OFF_MAP_MINUTES = 60;
/** Factories keep at least this far apart, straight line between their north corners. */
export const FACTORY_SPACING = 12;

/**
 * What freight trains carry: Timber builds houses and their first storeys, Stone the taller ones,
 * Steel the skyscrapers. Coal and Iron ore go to the steel works, which make Iron, then Steel.
 */
export type Cargo = "timber" | "stone" | "coal" | "ore" | "iron" | "steel";
export const CARGOES = ["timber", "stone", "coal", "ore", "iron", "steel"] as const satisfies readonly Cargo[];
/** What each cargo is called, and what a tonne of it pays against Timber's. */
export const CARGO_INFO: Readonly<Record<Cargo, { name: string; rate: number }>> = {
  timber: { name: "Timber", rate: 1 },
  stone: { name: "Stone", rate: 1 },
  coal: { name: "Coal", rate: 0.6 },
  ore: { name: "Iron ore", rate: 0.6 },
  iron: { name: "Iron", rate: 1.5 },
  steel: { name: "Steel", rate: 1.5 },
};
/** Tonnes of each cargo, as in a yard. */
export type Stock = Record<Cargo, number>;

export function emptyStock(): Stock {
  return Object.fromEntries(CARGOES.map((c) => [c, 0])) as Stock;
}

export function stockTotal(stock: Stock): number {
  return CARGOES.reduce((sum, c) => sum + stock[c], 0);
}

/** "120 t coal · 40 t iron ore": the cargoes in `stock`, or "" when there are none. */
export function stockText(stock: Stock): string {
  return CARGOES.filter((c) => stock[c] > 0)
    .map((c) => `${stock[c]} t ${CARGO_INFO[c].name.toLowerCase()}`)
    .join(" · ");
}

export type FactoryKind = "quarry" | "brickworks" | "cementWorks" | "sawmill" | "timberYard" | "colliery" | "coalMine" | "ironMine" | "steelWorks";
/** What each kind of factory is called and what it makes; a steel works makes what its era does (see factoryCargo). */
export const FACTORY_KINDS: Readonly<Record<FactoryKind, { name: string; cargo: Cargo | null }>> = {
  quarry: { name: "Quarry", cargo: "stone" },
  brickworks: { name: "Brickworks", cargo: "stone" },
  cementWorks: { name: "Cement Works", cargo: "stone" },
  sawmill: { name: "Sawmill", cargo: "timber" },
  timberYard: { name: "Timber Yard", cargo: "timber" },
  colliery: { name: "Colliery", cargo: "coal" },
  coalMine: { name: "Coal Mine", cargo: "coal" },
  ironMine: { name: "Iron Mine", cargo: "ore" },
  steelWorks: { name: "Steel Works", cargo: null },
};
export const FACTORY_KIND_IDS = Object.keys(FACTORY_KINDS) as [FactoryKind, ...FactoryKind[]];
/** The factories that make building materials, as the map is laid out with them. */
export const MATERIAL_KINDS: readonly FactoryKind[] = ["quarry", "brickworks", "cementWorks", "sawmill", "timberYard"];

/** What `factory` makes: a steel works what its era's process does, any other what its kind does. */
export function factoryCargo(factory: Pick<Factory, "kind">, world: { reached(date: HistDate): boolean }): Cargo {
  return factory.kind === "steelWorks" ? worksEra(world).product : FACTORY_KINDS[factory.kind].cargo!;
}

/** Storeys up to this one are built of Timber; above it, of Stone, and above MASONRY_STOREYS, of Steel. */
export const TIMBER_STOREYS = 2;
export const MASONRY_STOREYS = 4;

/** The cargo it takes to build a building up to `level` storeys. */
export function storeyCargo(level: number): Cargo {
  return level <= TIMBER_STOREYS ? "timber" : level <= MASONRY_STOREYS ? "stone" : "steel";
}

/** What a town builds with instead when it has none of a short job's cargo: Stone for Timber, Iron for Stone. */
export const STANDS_IN: Readonly<Partial<Record<Cargo, Cargo>>> = { timber: "stone", stone: "iron" };

export interface Factory {
  id: number;
  name: string;
  /** What kind of factory it is, which decides what it makes (see factoryCargo). */
  kind: FactoryKind;
  /** North (top-left in grid terms) corner of the footprint. */
  x: number;
  y: number;
  /** Footprint tiles; track and stations cannot be built over them. */
  tiles: number[];
  /** Run out and closed for good: it makes nothing more, though it still stands (see events.ts). */
  closed: boolean;
  /**
   * 1 to FACTORY_MAX_LEVEL: it makes FACTORY_OUTPUT × level an hour. It grows toward the number of
   * towns its freight is carried to, and shrinks when its output piles up unused (see nextFactoryLevel).
   */
  level: number;
  /** Tonnes made since midnight, and how many of them found no room in a yard collecting from it. */
  madeToday: number;
  lostToday: number;
  /** Days in a row it has lost output. */
  lossDays: number;
}

/** The level a factory grows toward: one for each town its freight reaches, from 1 to FACTORY_MAX_LEVEL. */
export function factoryLevelFor(towns: number): number {
  return Math.max(1, Math.min(FACTORY_MAX_LEVEL, towns));
}

/**
 * A factory's level and run of losing days after a midnight, from the towns its freight reaches and
 * the day it had: one level down when above factoryLevelFor(towns) or after FACTORY_SHRINK_DAYS days
 * in a row losing output (never below 1); one level up toward it after a day that made something and
 * lost little of it.
 */
export function nextFactoryLevel(
  factory: Pick<Factory, "level" | "madeToday" | "lostToday" | "lossDays">,
  towns: number,
): { level: number; lossDays: number } {
  const target = factoryLevelFor(towns);
  const losing = factory.lostToday > factory.madeToday * FACTORY_LOSS_SHARE;
  const lossDays = losing ? factory.lossDays + 1 : 0;
  if (factory.level > target || (lossDays >= FACTORY_SHRINK_DAYS && factory.level > 1)) return { level: factory.level - 1, lossDays: 0 };
  if (factory.level < target && factory.madeToday > 0 && !losing) return { level: factory.level + 1, lossDays };
  return { level: factory.level, lossDays };
}

/** Chebyshev distance from tile (x, y) to the footprint of a factory whose north corner is (fx, fy); 0 on it. */
export function distanceToFactory(fx: number, fy: number, x: number, y: number): number {
  const dx = Math.max(fx - x, 0, x - (fx + FACTORY_SIZE - 1));
  const dy = Math.max(fy - y, 0, y - (fy + FACTORY_SIZE - 1));
  return Math.max(dx, dy);
}
