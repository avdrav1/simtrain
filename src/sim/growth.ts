/** Each town starts one building job at every multiple of this many game minutes. */
export const BUILD_INTERVAL = 15;
/** Tonnes of materials per storey: a new house costs this, raising a building to height h costs h times this. */
export const STOREY_COST = 10;
/** The tallest any building gets: steel-frame skyscrapers. */
export const MAX_LEVEL = 8;
/** The tallest a building of timber and stone gets. */
export const MASONRY_MAX_LEVEL = 4;
/** A town needs room for this many people before it builds skyscrapers. */
export const SKYSCRAPER_PEOPLE = 2_000;
/** Towns look this far (Chebyshev) from their centre for room to grow; their shape keeps them well inside it. */
export const GROWTH_RADIUS = 12;
/** A town can also build within this many tiles (straight line) of any of its passenger platforms, outside its outline. */
export const DISTRICT_RADIUS = 5;
/** A town's reach, in tiles, on average round its edge. */
const TOWN_SIZE = 7.5;
/** Share of a town's ground left open as parks and gardens. */
const PARK_SHARE = 0.05;

/** A number from 0 to 1, the same every time for the same arguments. */
export function hash(a: number, b: number, c = 0): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35) ^ Math.imul(c + 0x27d4eb2f, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export interface Place {
  id: number;
  x: number;
  y: number;
}

/** What makes each town's outline its own, worked out from where it stands. */
function townSeed(town: Place): number {
  return town.id * 7919 + town.x * 104_729 + town.y * 31;
}

/**
 * How far out (x, y) lies in town `town`'s outline: 0 at its centre, 1 at its edge. Each town has an
 * outline of its own: stretched one way (up to 1.6 times as long as it is wide), at an angle, with a
 * few lobes and bays, so towns grow into rounded, uneven shapes rather than squares.
 */
export function townReach(town: Place, x: number, y: number): number {
  const seed = townSeed(town);
  const stretch = Math.sqrt(1 + 0.6 * hash(seed, 1));
  const angle = hash(seed, 2) * Math.PI;
  const dx = x - town.x;
  const dy = y - town.y;
  const u = (dx * Math.cos(angle) + dy * Math.sin(angle)) / stretch;
  const v = (-dx * Math.sin(angle) + dy * Math.cos(angle)) * stretch;
  const theta = Math.atan2(v, u);
  const edge =
    TOWN_SIZE *
    (1 + 0.2 * hash(seed, 3) * Math.sin(3 * theta + 6.283 * hash(seed, 4)) + 0.1 * hash(seed, 5) * Math.sin(5 * theta + 6.283 * hash(seed, 6)));
  return Math.hypot(u, v) / edge;
}

/** Tallest building allowed at `reach` (see `townReach`): MASONRY_MAX_LEVEL storeys in the middle, down to 1 near the edge. */
export function maxLevelAt(reach: number): number {
  return reach < 0.3 ? MASONRY_MAX_LEVEL : reach < 0.5 ? 3 : reach < 0.75 ? 2 : 1;
}

/** Tallest steel-frame building allowed at `reach`: up to MAX_LEVEL right in the middle, none (0) beyond the downtown. */
export function steelLevelAt(reach: number): number {
  return reach < 0.08 ? 8 : reach < 0.14 ? 7 : reach < 0.2 ? 6 : reach < 0.3 ? 5 : 0;
}

/** `reach` moved in or out a little for `tile`, the same every time, so a town's skyline is uneven. */
function skylineReach(town: Place, tile: number, reach: number): number {
  return Math.max(0, reach + (hash(townSeed(town), tile, 8) - 0.5) * 0.3);
}

/** Tallest building a town allows on `tile` at `reach`: as `maxLevelAt`, give or take, so the skyline is uneven. */
export function heightLimit(town: Place, tile: number, reach: number): number {
  return maxLevelAt(skylineReach(town, tile, reach));
}

/** Tallest steel-frame building a town building skyscrapers allows on `tile`: as `steelLevelAt`, give or take as `heightLimit` is. */
export function steelHeightLimit(town: Place, tile: number, reach: number): number {
  return steelLevelAt(skylineReach(town, tile, reach));
}

/** Whether a town leaves `tile` open, as a park or garden, rather than build a house there. */
export function isPark(town: Place, tile: number): boolean {
  return hash(townSeed(town), tile, 9) < PARK_SHARE;
}

/** A small, fixed nudge for each tile, so a town's edge grows raggedly rather than ring by ring. */
export function growthJitter(town: Place, tile: number): number {
  return hash(townSeed(town), tile, 7);
}

/** Tallest building allowed `d` tiles from the nearest platform: MASONRY_MAX_LEVEL storeys within 1.5, 3 within 2.5, 2 within 3.5, else 1. */
export function districtLevel(d: number): number {
  return d <= 1.5 ? MASONRY_MAX_LEVEL : d <= 2.5 ? 3 : d <= 3.5 ? 2 : 1;
}

/** How far out a district tile counts as, for the order of building: like the town's ring at 0.3 by the platform, its edge at the district's. */
export function districtReach(d: number): number {
  return 0.3 + (0.7 * d) / DISTRICT_RADIUS;
}

/** What a town building is for. Stored per tile in World.buildingUse as an index into USES. */
export const USES = ["home", "shop", "work"] as const;
export type BuildingUse = (typeof USES)[number];

/**
 * What a new building at `tile` is for, fixed by the town and the tile: mostly homes, with shops and
 * workplaces gathering in the middle. Each town leans a little toward jobs or homes. A town's centre
 * tile is always a home, so every town has somewhere to live. `nearPlatform`: within 2 tiles of one of
 * its passenger platforms.
 */
export function landUse(town: Place, tile: number, centre: number, reach: number, nearPlatform = false): BuildingUse {
  if (tile === centre) return "home";
  const seed = townSeed(town);
  const bias = (hash(seed, 11) - 0.5) * 0.3;
  const [lean, shop] = nearPlatform ? [0.15 + bias, 0.35] : reach < 0.3 ? [0.2 + bias, 0.2] : reach < 0.6 ? [0.1 + bias / 2, 0.15] : [0, 0.1];
  const work = Math.max(0, lean);
  const h = hash(seed, tile, 10);
  return h < work ? "work" : h < work + shop ? "shop" : "home";
}
