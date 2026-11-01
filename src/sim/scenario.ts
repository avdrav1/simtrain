import { BUSINESS_REACH } from "./business";
import { DIRS, type Dir, E, N, S, W, bit } from "./dir";
import {
  FACTORY_CATCHMENT,
  FACTORY_KINDS,
  FACTORY_SIZE,
  FACTORY_SPACING,
  type Factory,
  type FactoryKind,
  MATERIAL_KINDS,
  OFF_MAP_MINUTES,
  distanceToFactory,
  factoryCargo,
} from "./industry";
import { WORKS_ERAS } from "./history";
import { createRng } from "./rng";
import { newRival } from "./rival";
import { deserializeWorld, serializeWorld } from "./save";
import { type Terrain, generateTerrain } from "./terrain";
import type { Cargo } from "./industry";
import { DEFAULT_START_YEAR, MINUTES_PER_DAY } from "./time";
import { MAX_CARS, TRAIN_SPEED } from "./train";
import { largestModel } from "./models";
import {
  type Axis,
  CATCHMENT,
  DEPOT_TOWN_GAP,
  FACTORY_TOWN_GAP,
  INTERCHANGE_REACH,
  type Result,
  STATION_LENGTH,
  type Station,
  type Town,
  World,
  axisOf,
  yardSides,
} from "./world";

export interface ScenarioConfig {
  size: number;
  towns: number;
  factories: number;
  /** The goal must be met before the end of this day. */
  deadlineDay: number;
  /** Least starting funds, as a multiple of what the reference network costs on this map; raised until it runs at a profit. */
  budgetMargin: number;
  /** Only maps with a town on an island, which a bridge must reach. */
  islandTown?: boolean;
  /** The calendar year the game starts in: dates, prices and technology follow history from there. */
  startYear: number;
  /** Steel works, coal mines and iron mines to place, as room allows. */
  steel: { works: number; coal: number; ore: number };
  /** A rival railroad comes once the goal is behind the company (see rival.ts): Sandbox games only. */
  rival?: boolean;
}

/** At 1× a game day is 12 real minutes, so Day 5 is an hour of unpaused play. */
export const DEFAULT_SCENARIO: ScenarioConfig = {
  size: 80,
  towns: 5,
  factories: 2,
  deadlineDay: 5,
  budgetMargin: 1.15,
  startYear: DEFAULT_START_YEAR,
  steel: { works: 1, coal: 1, ore: 1 },
};

export type MapSize = "small" | "normal" | "large" | "huge";
export const MAP_SIZE_NAMES: readonly MapSize[] = ["small", "normal", "large", "huge"];

/**
 * The map sizes a game can be played on: more towns on a bigger map, and longer to link them up.
 * Normal is DEFAULT_SCENARIO.
 */
export const MAP_SIZES: Record<MapSize, ScenarioConfig> = {
  small: { ...DEFAULT_SCENARIO, size: 60, towns: 3, factories: 1, deadlineDay: 4 },
  normal: DEFAULT_SCENARIO,
  large: { ...DEFAULT_SCENARIO, size: 120, towns: 8, factories: 3, deadlineDay: 7 },
  huge: { ...DEFAULT_SCENARIO, size: 160, towns: 12, factories: 5, deadlineDay: 9, steel: { works: 2, coal: 2, ore: 2 } },
};
/** The starting margin over the reference network's cost rises by this until it survives to the deadline, up to the most. */
const BUDGET_MARGIN_STEP = 0.1;
const MAX_BUDGET_MARGIN = 2;

const TOWN_NAMES = [
  "Ashford", "Brookvale", "Cedar Hill", "Dunmore", "Elmstead", "Fairhaven", "Glenrock", "Harrowgate",
  "Ivybridge", "Juniper Falls", "Kingsbury", "Larkspur", "Millbrook", "Northcliff", "Oakridge",
  "Pinehurst", "Queensferry", "Riverton", "Stonebridge", "Thornbury",
];
/** More names, for maps with more towns than TOWN_NAMES: kept apart so existing seeds keep their maps. */
const MORE_TOWN_NAMES = [
  "Upton Vale", "Westmere", "Yarrowby", "Alderbrook", "Bramley", "Coldwater", "Deepdale", "Easthaven",
  "Foxley", "Greywell", "Hollins Cross", "Kestrel Bay", "Lowmoor", "Marshfield", "Newbury Mills",
  "Oldcastle", "Redbank", "Saltash", "Tidewell", "Willowford",
];
/** Houses fill a square of this Chebyshev radius around a town centre. */
const HOUSE_RADIUS = 2;
const HOUSE_DENSITY = 0.55;
const EDGE_MARGIN = 5;
const FUNDS_ROUNDING = 50_000;
const MAX_ATTEMPTS = 20;
/** Edge points tried at each end of the main line, nearest the towns first. */
const MAIN_LINE_TRIES = 6;
const SIDE_NAMES = ["North", "East", "South", "West"] as const;
/** Minutes the Main Line train stands at its depot to unload. */
const DEPOT_DWELL = 10;
/**
 * Money a showcase starts with: enough to carry a plain showcase through its first days, when it
 * runs at a loss until its towns grow, with room to build more.
 */
export const SHOWCASE_FUNDS = 1_000_000;
/** Cars on a showcase's passenger train: towns there grow big, and one train serves them all. */
const SHOWCASE_CARS = 3;
/** Minutes a showcase freight train stands at its town's freight station to unload. */
const SHOWCASE_DWELL = 5;

function shuffle<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

/** Longest bridge the generator relies on: a town on an island is at most this much water away from the mainland. */
export const MAX_BRIDGE = 8;
/** In the generator's walks, each tile of bridge counts as this many tiles of track on land. */
const BRIDGE_WEIGHT = 8;
/** Tunnels, likewise: the longest the generator digs, and what each tile of one counts as. */
const MAX_TUNNEL = 10;
const TUNNEL_WEIGHT = 10;

/** Water a bridge spans, or a mountain a tunnel goes through: a straight run of track of its own. */
function isSpan(world: World, tile: number): boolean {
  return world.terrain[tile] === "water" || world.terrain[tile] === "mountain";
}
function spanLimit(kind: Terrain): number {
  return kind === "mountain" ? MAX_TUNNEL : MAX_BRIDGE;
}
function spanWeight(kind: Terrain): number {
  return kind === "mountain" ? TUNNEL_WEIGHT : BRIDGE_WEIGHT;
}
/** Smallest island that may have a town on it. */
const MIN_ISLAND = 40;

/**
 * Each tile's 4-connected landmass (-1 on water), the largest landmass's id, and the islands, other
 * landmasses of at least MIN_ISLAND tiles, that a straight bridge of at most MAX_BRIDGE tiles of
 * water would join to it.
 */
function landmasses(world: World): { label: Int32Array; main: number; islands: Set<number> } {
  const label = new Int32Array(world.width * world.height).fill(-1);
  const sizes: number[] = [];
  for (let start = 0; start < label.length; start++) {
    if (label[start] !== -1 || world.terrain[start] === "water") continue;
    const id = sizes.length;
    const stack = [start];
    label[start] = id;
    let size = 0;
    while (stack.length > 0) {
      const t = stack.pop()!;
      size++;
      for (const d of DIRS) {
        const n = world.neighbor(t, d);
        if (n >= 0 && label[n] === -1 && world.terrain[n] !== "water") {
          label[n] = id;
          stack.push(n);
        }
      }
    }
    sizes.push(size);
  }
  const main = sizes.indexOf(Math.max(...sizes));
  const islands = new Set<number>();
  for (let t = 0; t < label.length; t++) {
    const id = label[t]!;
    if (id < 0 || id === main || sizes[id]! < MIN_ISLAND || islands.has(id)) continue;
    for (const d of DIRS) {
      let n = world.neighbor(t, d);
      let span = 0;
      while (n >= 0 && world.terrain[n] === "water" && span <= MAX_BRIDGE) {
        n = world.neighbor(n, d);
        span++;
      }
      if (n >= 0 && span > 0 && span <= MAX_BRIDGE && label[n] === main) islands.add(id);
    }
  }
  return { label, main, islands };
}

/** Tiles of the largest 4-connected landmass: the main line, factories and most towns go here. */
function largestLandmass(world: World): Uint8Array {
  const label = new Int32Array(world.width * world.height).fill(-1);
  let best = { id: -1, size: 0 };
  let id = 0;
  for (let start = 0; start < label.length; start++) {
    if (label[start] !== -1 || world.terrain[start] === "water") continue;
    const stack = [start];
    label[start] = id;
    let size = 0;
    while (stack.length > 0) {
      const t = stack.pop()!;
      size++;
      for (const d of DIRS) {
        const n = world.neighbor(t, d);
        if (n >= 0 && label[n] === -1 && world.terrain[n] !== "water") {
          label[n] = id;
          stack.push(n);
        }
      }
    }
    if (size > best.size) best = { id, size };
    id++;
  }
  return Uint8Array.from(label, (l) => (l === best.id ? 1 : 0));
}

/** Map with towns, factories and the main line but no player network, or null if the land cannot fit them. */
function layOut(seed: number, config: ScenarioConfig): World | null {
  const { size } = config;
  const world = new World(size, size, generateTerrain(size, size, seed));
  world.startYear = config.startYear;
  const rng = createRng(seed ^ 0x5eed5eed);
  const land = largestLandmass(world);
  const { label, main, islands } = landmasses(world);
  const candidates: Array<[number, number]> = [];
  const islandSites: Array<[number, number]> = [];
  for (let y = EDGE_MARGIN; y < size - EDGE_MARGIN; y++) {
    for (let x = EDGE_MARGIN; x < size - EDGE_MARGIN; x++) {
      // The whole town square on one landmass: the mainland, or an island a bridge can reach.
      const mass = label[world.index(x, y)]!;
      if (mass !== main && !islands.has(mass)) continue;
      let roomy = true;
      for (let oy = -HOUSE_RADIUS; oy <= HOUSE_RADIUS && roomy; oy++) {
        for (let ox = -HOUSE_RADIUS; ox <= HOUSE_RADIUS && roomy; ox++) {
          const t = world.index(x + ox, y + oy);
          // Firm ground for houses: not mountain or marsh.
          roomy = label[t] === mass && world.buildable(t);
        }
      }
      if (roomy) (mass === main ? candidates : islandSites).push([x, y]);
    }
  }
  shuffle(candidates, rng);
  shuffle(islandSites, rng);
  // Where an island is in reach, one town stands on it, so the railway has to bridge the water.
  const island = islandSites.slice(0, 1);
  if (config.islandTown && island.length === 0) return null;
  // Spread towns as far apart as the land allows, relaxing the spacing until they all fit.
  let centres: Array<[number, number]> = [];
  for (let spacing = 26; spacing >= 12 && centres.length < config.towns; spacing -= 2) {
    centres = [...island];
    for (const c of candidates) {
      if (centres.every(([x, y]) => Math.hypot(x - c[0], y - c[1]) >= spacing)) centres.push(c);
      if (centres.length === config.towns) break;
    }
  }
  if (centres.length < config.towns) return null;

  const names = [...shuffle([...TOWN_NAMES], rng), ...MORE_TOWN_NAMES];
  centres.forEach(([x, y], i) => {
    const buildings: number[] = [];
    for (let oy = -HOUSE_RADIUS; oy <= HOUSE_RADIUS; oy++) {
      for (let ox = -HOUSE_RADIUS; ox <= HOUSE_RADIUS; ox++) {
        if ((ox === 0 && oy === 0) || rng() < HOUSE_DENSITY) buildings.push(world.index(x + ox, y + oy));
      }
    }
    world.addTown(names[i]!, x, y, buildings);
  });
  if (!placeFactories(world, land, rng, config.factories, MATERIAL_KINDS)) return null;
  const sides: Array<[Dir, Dir]> = rng() < 0.5 ? [[W, E], [N, S]] : [[N, S], [W, E]];
  for (const [from, to] of sides) {
    const line = layMainLine(world, land, from, to);
    if (!line) continue;
    if (!startMainLineService(world, line)) return null;
    placeSteel(world, land, createRng(seed ^ 0x57ee1), config.steel);
    return world;
  }
  return null;
}

interface MainLine {
  /** Every tile from one map edge to the other, in order. */
  path: Array<[number, number]>;
  exits: [Station, Station];
}

/** Grid point `depth` tiles in from map edge `side`, at position `k` along that edge. */
function edgePoint(world: World, side: Dir, k: number, depth: number): [number, number] {
  const { width, height } = world;
  return side === W ? [depth, k] : side === E ? [width - 1 - depth, k] : side === N ? [k, depth] : [k, height - 1 - depth];
}

/**
 * The line every map starts with, as in A-Train: track from the `from` edge to the opposite `to`
 * edge across the towns' landmass, ending at an exit on each edge where trains leave the map and
 * come back with materials. It crosses as near the middle of the towns as the land allows.
 * Null if no pair of edge points can be joined.
 */
function layMainLine(world: World, land: Uint8Array, from: Dir, to: Dir): MainLine | null {
  const { width, height } = world;
  const eastWest = from === W;
  const at = (side: Dir, k: number, depth: number): [number, number] => edgePoint(world, side, k, depth);
  const middle = world.towns.reduce((sum, t) => sum + (eastWest ? t.y : t.x), 0) / world.towns.length;
  const ends = (side: Dir): number[] => {
    const ks: number[] = [];
    for (let k = EDGE_MARGIN; k < (eastWest ? height : width) - EDGE_MARGIN; k++) {
      let clear = true;
      // The exit's platform plus the tile the line leaves it by.
      for (let depth = 0; depth <= STATION_LENGTH && clear; depth++) {
        const t = world.index(...at(side, k, depth));
        clear = land[t] === 1 && passable(world, t);
      }
      if (clear) ks.push(k);
    }
    return ks.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle)).slice(0, MAIN_LINE_TRIES);
  };
  for (const a of ends(from)) {
    for (const b of ends(to)) {
      const route = walk(world, world.index(...at(from, a, STATION_LENGTH)), world.index(...at(to, b, STATION_LENGTH)));
      if (!route) continue;
      const platforms = new Set<number>();
      for (let depth = 0; depth < STATION_LENGTH; depth++) {
        platforms.add(world.index(...at(from, a, depth)));
        platforms.add(world.index(...at(to, b, depth)));
      }
      if (route.some(([x, y]) => platforms.has(world.index(x, y)))) continue;
      const centre = Math.floor(STATION_LENGTH / 2);
      const exitA = built(world.placeExit(...at(from, a, centre), from, `${SIDE_NAMES[from]} line`));
      const exitB = built(world.placeExit(...at(to, b, centre), to, `${SIDE_NAMES[to]} line`));
      built(world.layTrack([at(from, a, STATION_LENGTH - 1), ...route, at(to, b, STATION_LENGTH - 1)]));
      const path: Array<[number, number]> = [];
      for (let depth = 0; depth < STATION_LENGTH; depth++) path.push(at(from, a, depth));
      path.push(...route);
      for (let depth = STATION_LENGTH - 1; depth >= 0; depth--) path.push(at(to, b, depth));
      for (const [x, y] of path) world.mainLine.add(world.index(x, y));
      return { path, exits: [exitA, exitB] };
    }
  }
  return null;
}

/** The value of a build step the generator has already checked will succeed. */
function built<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`generator: ${result.reason}`);
  return result.value;
}

/**
 * The railway's service on the main line, as in A-Train: a depot on a straight stretch as near the
 * middle of the towns as it can be while keeping DEPOT_TOWN_GAP from every town, and the Main Line
 * freight train, which comes in from each end in turn and unloads at the depot. False if the line
 * has no straight stretch far enough from the towns for the depot.
 */
function startMainLineService(world: World, line: MainLine): boolean {
  const cx = world.towns.reduce((sum, t) => sum + t.x, 0) / world.towns.length;
  const cy = world.towns.reduce((sum, t) => sum + t.y, 0) / world.towns.length;
  let best: { x: number; y: number; axis: Axis; yard: Dir; dist: number } | null = null;
  // Keep a gap from the exits, so the depot is a stop of its own.
  for (let i = STATION_LENGTH + 2; i < line.path.length - STATION_LENGTH - 2; i++) {
    const [px, py] = line.path[i - 1]!;
    const [x, y] = line.path[i]!;
    const [nx, ny] = line.path[i + 1]!;
    const axis = py === y && ny === y ? "x" : px === x && nx === x ? "y" : null;
    if (!axis) continue;
    const dist = Math.hypot(x - cx, y - cy);
    if (best && dist >= best.dist) continue;
    const platform = world.stationTiles(x, y, axis);
    if (!platform) continue;
    const tooNear = world.towns.some((t) =>
      platform.some((p) => Math.max(Math.abs((p % world.width) - t.x), Math.abs(Math.floor(p / world.width) - t.y)) < DEPOT_TOWN_GAP),
    );
    if (tooNear) continue;
    // The player collects from the depot at an interchange beside it, so there must be room for one.
    const yard = yardSides(axis).find((d) => world.checkStation(x, y, axis, d, true) === null && hasInterchangeSite(world, x, y, axis, d));
    if (yard === undefined) continue;
    best = { x, y, axis, yard, dist };
  }
  if (!best) return false;
  const depot = built(world.placeStation(best.x, best.y, best.axis, best.yard, true));
  // Too far from every town to serve one, so it is named for the line.
  built(world.renameStation(depot.id, "Main Line Depot"));
  const [a, b] = line.exits;
  built(
    world.addRailwayTrain(a.id, MAX_CARS, "Main Line", [
      { stationId: a.id, dwell: 0, departures: [] },
      { stationId: depot.id, dwell: DEPOT_DWELL, departures: [], freight: "unload" },
      { stationId: b.id, dwell: 0, departures: [] },
      { stationId: depot.id, dwell: DEPOT_DWELL, departures: [], freight: "unload" },
    ]),
  );
  return true;
}

/**
 * Whether a freight station of the player's could go within reach of a depot at (x, y) on `axis`
 * with its yard on side `yard`, clear of the depot, its yard and the main line.
 */
function hasInterchangeSite(world: World, x: number, y: number, axis: Axis, yard: Dir): boolean {
  const depot = world.stationTiles(x, y, axis)!;
  const taken = new Set([...depot, ...depot.map((t) => world.neighbor(t, yard))]);
  const reach = INTERCHANGE_REACH + 1;
  for (let gy = y - reach; gy <= y + reach; gy++) {
    for (let gx = x - reach; gx <= x + reach; gx++) {
      for (const a of ["x", "y"] as const) {
        const tiles = world.stationTiles(gx, gy, a);
        if (!tiles || tiles.some((t) => taken.has(t))) continue;
        const near = tiles.some((t) =>
          depot.some((d) => Math.max(Math.abs((t % world.width) - (d % world.width)), Math.abs(Math.floor(t / world.width) - Math.floor(d / world.width))) <= INTERCHANGE_REACH),
        );
        if (!near) continue;
        for (const side of yardSides(a)) {
          if (tiles.some((t) => taken.has(world.neighbor(t, side)))) continue;
          if (world.checkStation(gx, gy, a, side) === null) return true;
        }
      }
    }
  }
  return false;
}

/**
 * Factories on the towns' landmass, away from the towns and from each other, each with room for a
 * station to collect from it, of `kinds` in turn (shuffled). Each is named after the nearest town.
 * False if they do not all fit.
 */
function placeFactories(world: World, land: Uint8Array, rng: () => number, count: number, kinds: readonly FactoryKind[]): boolean {
  const candidates = factorySites(world, land);
  shuffle(candidates, rng);
  const order = shuffle([...kinds], rng);
  for (const [x, y] of candidates) {
    if (world.factories.length === count) break;
    if (!factoryFits(world, x, y)) continue;
    const kind = order[world.factories.length % order.length]!;
    world.addFactory(kind, `${nearestTown(world, x, y).name} ${FACTORY_KINDS[kind].name}`, x, y);
  }
  return world.factories.length === count;
}

/** North corners on the towns' landmass where a factory's footprint is clear and far enough from every town. */
function factorySites(world: World, land: Uint8Array): Array<[number, number]> {
  const candidates: Array<[number, number]> = [];
  for (let y = EDGE_MARGIN; y <= world.height - EDGE_MARGIN - FACTORY_SIZE; y++) {
    for (let x = EDGE_MARGIN; x <= world.width - EDGE_MARGIN - FACTORY_SIZE; x++) {
      let clear = world.towns.every((town) => distanceToFactory(x, y, town.x, town.y) >= FACTORY_TOWN_GAP);
      for (let oy = 0; oy < FACTORY_SIZE && clear; oy++) {
        for (let ox = 0; ox < FACTORY_SIZE && clear; ox++) {
          const t = world.index(x + ox, y + oy);
          clear = land[t] === 1 && world.buildingOf[t] === -1 && world.buildable(t);
        }
      }
      if (clear) candidates.push([x, y]);
    }
  }
  return candidates;
}

/** Whether a factory at (x, y) keeps its distance from the others and has room for a station to collect from it. */
function factoryFits(world: World, x: number, y: number): boolean {
  return !world.factories.some((f) => Math.hypot(f.x - x, f.y - y) < FACTORY_SPACING) && world.factoryStationSite(x, y);
}

function nearestTown(world: World, x: number, y: number): Town {
  return [...world.towns].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]!;
}

/**
 * The steel industry, once the main line is down: steel works first, then coal mines (collieries and
 * coal mines by turns) and iron mines, on the same kind of site as other factories and as far from
 * the depots as from the towns; the mines on the first works' side of the main line where there is
 * room, so a branch can reach it. What doesn't fit is left out. A works opened before Bessemer steel
 * reached America is an Iron Works, and keeps the name.
 */
function placeSteel(world: World, land: Uint8Array, rng: () => number, steel: ScenarioConfig["steel"]): void {
  const depotTiles = world.depots().flatMap((d) => d.tiles);
  const candidates = factorySites(world, land).filter(([x, y]) => {
    for (let oy = 0; oy < FACTORY_SIZE; oy++) for (let ox = 0; ox < FACTORY_SIZE; ox++) if (!world.isOpenLand(world.index(x + ox, y + oy))) return false;
    return depotTiles.every((t) => distanceToFactory(x, y, t % world.width, Math.floor(t / world.width)) >= FACTORY_TOWN_GAP);
  });
  shuffle(candidates, rng);
  const wanted: FactoryKind[] = [
    ...Array<FactoryKind>(steel.works).fill("steelWorks"),
    ...Array.from({ length: steel.coal }, (_, i): FactoryKind => (i % 2 === 0 ? "colliery" : "coalMine")),
    ...Array<FactoryKind>(steel.ore).fill("ironMine"),
  ];
  let side: Uint8Array | null = null;
  for (const kind of wanted) {
    const onSide = side ? candidates.find(([x, y]) => side![world.index(x, y)] === 1 && factoryFits(world, x, y)) : undefined;
    const site = onSide ?? candidates.find(([x, y]) => factoryFits(world, x, y));
    if (!site) return;
    const [x, y] = site;
    const label = kind === "steelWorks" && !world.reached(WORKS_ERAS[1]!.from!) ? "Iron Works" : FACTORY_KINDS[kind].name;
    const town = nearestTown(world, x, y);
    const name = [label, `${label} No. 2`, `${label} No. 3`].map((l) => `${town.name} ${l}`).find((n) => !world.factories.some((f) => f.name === n));
    if (name) world.addFactory(kind, name, x, y);
    if (name && kind === "steelWorks" && !side) side = sideOfMainLine(world, world.index(x, y));
    candidates.splice(candidates.indexOf(site), 1);
  }
}

function passable(world: World, tile: number): boolean {
  return (
    world.terrain[tile] !== "water" &&
    world.terrain[tile] !== "mountain" &&
    world.buildingOf[tile] === -1 &&
    world.factoryOf[tile] === -1 &&
    world.stationOf[tile] === -1 &&
    world.yardOf[tile] === -1 &&
    !world.rivalAt(tile)
  );
}

/**
 * Shortest 4-connected walk between two tiles over buildable ground, as [x, y] pairs. With
 * `avoidMainLine` it keeps off the main line except to cross a straight piece of it square on, at
 * most once, so the new track shares no running line with the railway's train.
 */
function walk(world: World, from: number, to: number, avoidMainLine = false, avoidTrack = false): Array<[number, number]> | null {
  // Over land if it can; bridging water only where there is no other way, since bridges cost dear.
  return walkOver(world, from, to, avoidMainLine, false, avoidTrack) ?? walkOver(world, from, to, avoidMainLine, true, avoidTrack);
}

function walkOver(
  world: World,
  from: number,
  to: number,
  avoidMainLine: boolean,
  bridges: boolean,
  avoidTrack = false,
): Array<[number, number]> | null {
  const size = world.width * world.height;
  // With `avoidTrack`, off all other track too (but for the main line's square crossings), so each
  // piece of line laid has its track to itself.
  const open = (t: number) =>
    passable(world, t) && !(avoidMainLine && world.mainLine.has(t)) && !(avoidTrack && world.track[t] !== 0 && !world.mainLine.has(t));
  if (!open(from) || !open(to)) return null;
  if (from === to) return [[from % world.width, Math.floor(from / world.width)]];
  // Search states are tile * 2 + crossings made so far (0 or 1).
  const prev = new Int32Array(size * 2).fill(-2);
  /** For a step that crossed the main line or bridged water: the tiles passed over, nearest the step's end first. */
  const via = new Map<number, number[]>();
  prev[from * 2] = -1;
  // Over land every step costs the same, so a plain breadth-first search finds the shortest walk.
  // With bridges a span costs as much as BRIDGE_WEIGHT steps of land for each tile of water, so
  // the cheapest walk is found with a queue of buckets by cost, bridging as little as it can.
  const cost = new Int32Array(size * 2).fill(-1);
  cost[from * 2] = 0;
  const buckets: number[][] = [[from * 2]];
  const queue = [from * 2];
  let found = -1;
  const pop = (): number | undefined => {
    if (!bridges) return queue[head++];
    while (bucket < buckets.length) {
      const list = buckets[bucket];
      while (list && list.length > 0) {
        const s = list.pop()!;
        // Skip a state already reached more cheaply.
        if (cost[s] === bucket) return s;
      }
      bucket++;
    }
    return undefined;
  };
  let head = 0;
  let bucket = 0;
  for (let s = pop(); s !== undefined && found < 0; s = pop()) {
    if (bridges && s >> 1 === to) {
      found = s;
      break;
    }
    const t = s >> 1;
    const crossed = s & 1;
    for (const d of DIRS) {
      const n = world.neighbor(t, d);
      if (n < 0) continue;
      let next = -1;
      let over: number[] = [];
      let step = 1;
      if (open(n)) {
        next = n * 2 + crossed;
      } else if (avoidMainLine && crossed === 0 && world.mainLine.has(n) && world.stationOf[n] === -1) {
        const across = axisOf(d) === "x" ? bit(N) | bit(S) : bit(E) | bit(W);
        const beyond = world.neighbor(n, d);
        if (world.track[n] === across && beyond >= 0 && open(beyond)) {
          next = beyond * 2 + 1;
          over = [n];
        }
      } else if (bridges && isSpan(world, n)) {
        // Straight across to open land, over water or through a mountain no other track uses.
        const kind = world.terrain[n]!;
        const span: number[] = [];
        let w = n;
        while (w >= 0 && world.terrain[w] === kind && world.track[w] === 0 && span.length < spanLimit(kind)) {
          span.push(w);
          w = world.neighbor(w, d);
        }
        if (w >= 0 && world.terrain[w] !== kind && open(w)) {
          next = w * 2 + crossed;
          over = span.reverse();
          step = 1 + spanWeight(kind) * span.length;
        }
      }
      if (next < 0) continue;
      if (bridges) {
        const c = cost[s]! + step;
        if (cost[next] !== -1 && cost[next]! <= c) continue;
        cost[next] = c;
        (buckets[c] ??= []).push(next);
        prev[next] = s;
        if (over.length > 0) via.set(next, over);
        else via.delete(next);
        continue;
      }
      if (prev[next] !== -2) continue;
      prev[next] = s;
      if (over.length > 0) via.set(next, over);
      queue.push(next);
      if (next >> 1 === to) found = next;
    }
  }
  if (found < 0) return null;
  const xy = (t: number): [number, number] => [t % world.width, Math.floor(t / world.width)];
  const path: Array<[number, number]> = [];
  for (let s = found; s !== -1; s = prev[s]!) {
    path.push(xy(s >> 1));
    for (const t of via.get(s) ?? []) path.push(xy(t));
  }
  return path.reverse();
}

/** Platform end tiles paired with the tile just beyond each end. */
function stationEnds(world: World, station: Station): Array<{ end: number; beyond: number }> {
  const first = station.tiles[0]!;
  const last = station.tiles[station.tiles.length - 1]!;
  const [back, ahead] = station.axis === "x" ? [W, E] : [N, S];
  return [
    { end: first, beyond: world.neighbor(first, back) },
    { end: last, beyond: world.neighbor(last, ahead) },
  ].filter((e) => e.beyond >= 0 && passable(world, e.beyond));
}

function distance(world: World, a: number, b: number): number {
  return Math.hypot((a % world.width) - (b % world.width), Math.floor(a / world.width) - Math.floor(b / world.width));
}

/** 1 on every tile on the same side of the main line as `start`, reached without crossing it; 0 elsewhere. */
function sideOfMainLine(world: World, start: number): Uint8Array {
  const side = new Uint8Array(world.width * world.height);
  side[start] = 1;
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    for (const d of DIRS) {
      const n = world.neighbor(queue[i]!, d);
      if (n >= 0 && side[n] === 0 && !world.mainLine.has(n)) {
        side[n] = 1;
        queue.push(n);
      }
    }
  }
  return side;
}

/**
 * A plain solution any player could build: one station per town, a single line visiting them in
 * nearest-neighbour order, and one train calling at each in turn there and back. The generator
 * prices the budget from it and replays it to prove the map is winnable before handing it to the
 * player; showcases run it with `cars` cars.
 *
 * Like any line of the player's, its stations and track stay off the main line and cross it just
 * once: it visits every town on one side of the main line before those on the other. With one
 * crossing, no route that turns onto the main line can be shorter than staying on this line.
 */
export function buildReferenceNetwork(
  world: World,
  cars = 1,
  separate = false,
): Result<{ trainId: number; lines: number[][] }> {
  const firstSide = sideOfMainLine(world, world.index(world.towns[0]!.x, world.towns[0]!.y));
  const sideOf = (town: Town) => firstSide[world.index(town.x, town.y)] === 1;
  const order = [world.towns[0]!];
  const rest = world.towns.slice(1);
  while (rest.length > 0) {
    const here = order[order.length - 1]!;
    // Towns on the first side come first, so the line crosses the main line once.
    rest.sort(
      (a, b) =>
        Number(sideOf(b)) - Number(sideOf(a)) ||
        Math.hypot(a.x - here.x, a.y - here.y) - Math.hypot(b.x - here.x, b.y - here.y),
    );
    order.push(rest.shift()!);
  }
  // Separate: lines of about LINE_TOWNS towns, one after another; where two meet, the town they share
  // gets a station for each, and no track joins the two (see splitIntoLines).
  const breaks = new Set<number>();
  if (separate) {
    const towns = order.length;
    const lines = towns <= LINE_TOWNS + 1 ? 1 : Math.round(towns / LINE_TOWNS);
    for (let k = lines - 1; k >= 1; k--) {
      const cut = Math.round((k * (towns - 1)) / lines);
      order.splice(cut + 1, 0, order[cut]!);
    }
    order.forEach((town, i) => i > 0 && order[i - 1] === town && breaks.add(i));
  }

  const stations: Station[] = [];
  for (const [i, town] of order.entries()) {
    // Towards the next town on its line: a town's second station faces on, its first back.
    const toward = order[i + 1] && order[i + 1] !== town ? order[i + 1]! : order[i - 1]!;
    const site = stationSite(world, town, toward, firstSide, sideOf(town));
    if (!site) return { ok: false, reason: `no room for a station in ${town.name}` };
    const placed = world.placeStation(site.x, site.y, site.axis);
    if (!placed.ok) return placed;
    stations.push(placed.value);
  }

  for (let i = 0; i + 1 < stations.length; i++) {
    if (breaks.has(i + 1)) continue;
    // Separate: no piece of the line runs over another, so the line can be split into lines (see splitIntoLines).
    const joined = joinStations(world, stations[i]!, stations[i + 1]!, separate);
    if (!joined.ok) return joined;
  }

  const train = world.addTrain(stations[0]!.id, cars);
  if (!train.ok) return train;
  // Out along the line and back, calling everywhere both ways.
  const there = stations.map((s) => ({ stationId: s.id, dwell: 0, departures: [] }));
  const timetable = world.setTimetable(train.value.id, [...there, ...there.slice(1, -1).reverse()]);
  if (!timetable.ok) return timetable;
  // The stations of each line: split where the track breaks.
  const lines: number[][] = [[]];
  stations.forEach((st, i) => {
    if (breaks.has(i)) lines.push([]);
    lines.at(-1)!.push(st.id);
  });
  return { ok: true, value: { trainId: train.value.id, lines } };
}

/**
 * Where a passenger station for `town` can go: in its catchment, off the main line and on the town's
 * side of it (`firstSide` marks one side; `townOnFirstSide` says whether the town is on it), nearest
 * `toward`, running along one of `axes`. In a grown town, among its houses: within CATCHMENT of the
 * centre if anywhere there will do, else in the nearest ring out that has a site, not at the far edge
 * of its square. Null if there is nowhere it can be built.
 */
function stationSite(
  world: World,
  town: Town,
  toward: { x: number; y: number },
  firstSide: Uint8Array,
  townOnFirstSide: boolean,
  axes: readonly Axis[] = ["x", "y"],
): { x: number; y: number; axis: Axis } | null {
  let best: { x: number; y: number; axis: Axis; score: number } | null = null;
  const reach = world.catchment(town);
  // The whole of a new town's square first, then each ring further out of a grown one's.
  for (let ring = CATCHMENT; ring <= reach && !best; ring++) {
    for (let oy = -ring; oy <= ring; oy++) {
      for (let ox = -ring; ox <= ring; ox++) {
        if (ring > CATCHMENT && Math.max(Math.abs(ox), Math.abs(oy)) !== ring) continue;
        for (const axis of axes) {
          const x = town.x + ox;
          const y = town.y + oy;
          const tiles = world.stationTiles(x, y, axis);
          if (!tiles || world.checkStation(x, y, axis) !== null) continue;
          // On the main line, or across it from the town, a station would add a crossing of its own.
          if (tiles.some((t) => world.mainLine.has(t) || (firstSide[t] === 1) !== townOnFirstSide)) continue;
          if (world.townNear(tiles)?.id !== town.id) continue;
          const score = Math.hypot(x - toward.x, y - toward.y);
          if (!best || score < best.score) best = { x, y, axis, score };
        }
      }
    }
  }
  return best ? { x: best.x, y: best.y, axis: best.axis } : null;
}

/**
 * The tile at the middle of a passenger platform the player could build for `town` right now, nearest `toward`:
 * the free site "Build my first line for me" would pick (stationSite), for the checklist to point at instead of the
 * town's centre, which its buildings fill. Running along `axis` (the Station tool's turn), so a click there builds it,
 * unless only the other way fits. Null if there is nowhere a station can go.
 */
export function suggestedStationTile(world: World, town: Town, toward: { x: number; y: number }, axis: Axis): number | null {
  const side = sideOfMainLine(world, world.index(town.x, town.y));
  const site = stationSite(world, town, toward, side, true, [axis]) ?? stationSite(world, town, toward, side, true);
  return site ? world.stationTiles(site.x, site.y, site.axis)![1]! : null;
}

/** Lays track from an end of `a` to an end of `b`, trying the nearest pair of ends first. `separate`: off all other track. */
function joinStations(world: World, a: Station, b: Station, separate: boolean): Result {
  const options = stationEnds(world, a).flatMap((p) => stationEnds(world, b).map((q) => ({ p, q, gap: distance(world, p.beyond, q.beyond) })));
  options.sort((m, n) => m.gap - n.gap);
  const xy = (t: number): [number, number] => [t % world.width, Math.floor(t / world.width)];
  for (const { p, q } of options) {
    const middle = walk(world, p.beyond, q.beyond, true, separate);
    if (!middle) continue;
    const laid = world.layTrack([xy(p.end), ...middle, xy(q.end)]);
    return laid.ok ? { ok: true, value: undefined } : laid;
  }
  return { ok: false, reason: `cannot reach ${b.name}` };
}

/** Towns considered for each town when no station is built yet: its nearest few. */
const LINK_CANDIDATES = 2;

/**
 * What the Track tool would charge to join `to` by track: from the nearer-priced end of `from`'s platform (a route
 * can't start on its middle tile), or from the station site in `fromTown` nearest `to`, to the site in `to` nearest
 * the start. Null when either town has no free site or there is no route.
 */
function linkCost(world: World, fromTown: Town, to: Town, from: Station | null): number | null {
  const xy = (t: number) => ({ x: t % world.width, y: Math.floor(t / world.width) });
  const start = from ? xy(from.tiles[1]!) : stationSite(world, fromTown, to, sideOfMainLine(world, world.index(fromTown.x, fromTown.y)), true);
  if (!start) return null;
  const end = stationSite(world, to, start, sideOfMainLine(world, world.index(to.x, to.y)), true);
  if (!end) return null;
  const starts = from ? [xy(from.tiles[0]!), xy(from.tiles.at(-1)!)] : [start];
  let best: number | null = null;
  for (const s of starts) {
    const path = world.planTrack(s.x, s.y, end.x, end.y);
    if (path) best = Math.min(best ?? Infinity, world.trackCost(path));
  }
  return best;
}

/**
 * The towns the goal checklist should point at next. With no station built (`from` null): the pair, among
 * each town and its LINK_CANDIDATES nearest others, whose linking track costs least. With `from` built:
 * `from`'s town and the town not in `served` cheapest to link to it. Null when nothing can be priced.
 */
export function cheapestLink(world: World, from: Station | null, served: ReadonlySet<number>): [Town, Town] | null {
  const gap = ([a, b]: [Town, Town]) => Math.hypot(a.x - b.x, a.y - b.y);
  let candidates: Array<[Town, Town]>;
  if (from === null) {
    const pairs = new Map<string, [Town, Town]>();
    for (const a of world.towns) {
      const nearest = world.towns
        .filter((b) => b !== a)
        .sort((p, q) => gap([a, p]) - gap([a, q]))
        .slice(0, LINK_CANDIDATES);
      for (const b of nearest) {
        const key = a.id < b.id ? `${a.id},${b.id}` : `${b.id},${a.id}`;
        if (!pairs.has(key)) pairs.set(key, [a, b]);
      }
    }
    candidates = [...pairs.values()];
  } else {
    const fromTown = world.towns.find((t) => t.id === from.townId);
    if (!fromTown) return null;
    candidates = world.towns.filter((t) => t !== fromTown && !served.has(t.id)).map((t): [Town, Town] => [fromTown, t]);
  }
  const priced = candidates.flatMap((pair) => {
    const cost = linkCost(world, pair[0], pair[1], from);
    return cost === null ? [] : [{ pair, cost }];
  });
  priced.sort((p, q) => p.cost - q.cost || gap(p.pair) - gap(q.pair));
  return priced[0]?.pair ?? null;
}

/** Town pairs the first-line helper tries, nearest first. */
const FIRST_LINE_PAIRS = 3;

/**
 * A first passenger line, for a player who asks for one: a station in each of the two nearest towns
 * on one side of the main line, track between them, and a one-car train there and back. Tried on a
 * scratch copy first, so nothing is built unless all of it can be.
 */
export function buildFirstLine(world: World): Result<{ trainId: number; stationIds: [number, number]; cost: number }> {
  const pairs: Array<{ a: Town; b: Town; gap: number }> = [];
  for (const [i, a] of world.towns.entries()) {
    const side = sideOfMainLine(world, world.index(a.x, a.y));
    for (const b of world.towns.slice(i + 1)) {
      if (side[world.index(b.x, b.y)] === 1) pairs.push({ a, b, gap: Math.hypot(a.x - b.x, a.y - b.y) });
    }
  }
  if (pairs.length === 0) return { ok: false, reason: "No two towns are on the same side of the main line" };
  pairs.sort((p, q) => p.gap - q.gap);
  let reason = "";
  let short: string | null = null;
  for (const { a, b } of pairs.slice(0, FIRST_LINE_PAIRS)) {
    const copy = scratchCopy(world);
    if (!copy.ok) return copy;
    const tried = layFirstLine(copy.value, a.id, b.id);
    if (tried.ok) {
      const before = world.money;
      const built = layFirstLine(world, a.id, b.id);
      if (!built.ok) return built;
      const cost = before === null || world.money === null ? 0 : before - world.money;
      return { ok: true, value: { ...built.value, cost } };
    }
    reason = tried.reason;
    // Would it go with the money for it? Then say what it costs, rather than why it fails without.
    if (short === null && world.money !== null && !world.unlimitedMoney) {
      const rich = scratchCopy(world);
      if (!rich.ok) return rich;
      rich.value.unlimitedMoney = true;
      const before = rich.value.money!;
      if (layFirstLine(rich.value, a.id, b.id).ok) {
        short = `Not enough money: a first line from ${a.name} to ${b.name} costs ${dollars(before - rich.value.money!)}, you have ${dollars(world.money)}`;
      }
    }
  }
  return { ok: false, reason: short ?? reason.charAt(0).toUpperCase() + reason.slice(1) };
}

/** A copy of `world` to try things on, sharing nothing with it. */
function scratchCopy(world: World): Result<World> {
  return deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world))));
}

function dollars(amount: number): string {
  return `${amount < 0 ? "-" : ""}$${Math.abs(amount).toLocaleString("en-US")}`;
}

/**
 * A passenger line of its own between towns `aId` and `bId` of a showcase, as the intro's busy scenery
 * (intro.ts) adds: two stations, track off all other track (bar one crossing of the main line), a
 * train of `cars` cars, and a passing loop with a second train the other way. Tried on a scratch copy
 * first; returns the world it was built on (the copy), or null and `world` is as it was.
 */
export function addShuttle(world: World, aId: number, bId: number, cars = SHOWCASE_CARS): World | null {
  const copy = scratchCopy(world);
  if (!copy.ok) return null;
  try {
    const laid = layFirstLine(copy.value, aId, bId, cars, true);
    return laid.ok && addPassingLoop(copy.value, laid.value.trainId) ? copy.value : null;
  } catch {
    // A piece of the loop the rules refuse (a bridge, a tunnel).
    return null;
  }
}

/**
 * Builds buildFirstLine's line between towns `aId` and `bId` of `world`: two stations, the track between and a train
 * of `cars` cars. `separate`: the track keeps off all other track (see joinStations).
 */
function layFirstLine(world: World, aId: number, bId: number, cars = 1, separate = false): Result<{ trainId: number; stationIds: [number, number] }> {
  const a = world.towns.find((t) => t.id === aId)!;
  const b = world.towns.find((t) => t.id === bId)!;
  const side = sideOfMainLine(world, world.index(a.x, a.y));
  const stations: Station[] = [];
  for (const [town, toward] of [
    [a, b],
    [b, a],
  ] as const) {
    const site = stationSite(world, town, toward, side, true);
    if (!site) return { ok: false, reason: `no room for a station in ${town.name}` };
    const placed = world.placeStation(site.x, site.y, site.axis);
    if (!placed.ok) return placed;
    stations.push(placed.value);
  }
  const [first, second] = stations as [Station, Station];
  const joined = joinStations(world, first, second, separate);
  if (!joined.ok) return joined;
  const train = world.addTrain(first.id, cars);
  if (!train.ok) return train;
  const timetable = world.setTimetable(train.value.id, [
    { stationId: first.id, dwell: 0, departures: [] },
    { stationId: second.id, dwell: 0, departures: [] },
  ]);
  if (!timetable.ok) return timetable;
  return { ok: true, value: { trainId: train.value.id, stationIds: [first.id, second.id] } };
}

function startGoal(world: World, config: ScenarioConfig, funds: number): void {
  world.money = funds;
  world.goal = { deadlineDay: config.deadlineDay, startingFunds: funds, status: "playing", connected: [], endedAt: null, bankrupt: false };
}

/**
 * A new game: towns on one landmass, funds set from the cost of a reference network, and a goal of
 * connecting every town by the deadline. Each map is checked by building and running the reference
 * network on a scratch copy, so the player never gets an unwinnable one.
 */
export function createScenario(seed: number, config: ScenarioConfig = DEFAULT_SCENARIO): World {
  const probeFunds = 1_000_000_000_000;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const mapSeed = seed + attempt * 7919;
    const probe = layOut(mapSeed, config);
    if (!probe) continue;
    startGoal(probe, config, probeFunds);
    // Kept off the main line, as the player's own lines must be.
    if (!buildReferenceNetwork(probe).ok) continue;
    const cost = probeFunds - probe.money!;
    const end = config.deadlineDay * MINUTES_PER_DAY;
    while (probe.goal!.status === "playing" && probe.time < end) probe.step(0.25);
    if (probe.goal!.status !== "won") continue;

    // Enough to build the reference network and keep it running, fares and all, to the deadline
    // without ending in the red: the least margin that does it, so money stays tight.
    for (let margin = config.budgetMargin; margin <= MAX_BUDGET_MARGIN + 1e-9; margin += BUDGET_MARGIN_STEP) {
      const funds = Math.ceil((cost * margin) / FUNDS_ROUNDING) * FUNDS_ROUNDING;
      const trial = layOut(mapSeed, config)!;
      startGoal(trial, config, funds);
      if (!buildReferenceNetwork(trial).ok) break;
      while (trial.time < end) trial.step(0.25);
      if (trial.goal!.status !== "won" || trial.money! < 0) continue;
      const world = layOut(mapSeed, config)!;
      startGoal(world, config, funds);
      // The generator's own building is not the player's to undo.
      world.clearUndo();
      world.beginRecords();
      // After the budget search, which the rival never sees: it comes only once the goal is over.
      if (config.rival) world.rival = newRival();
      return world;
    }
  }
  throw new Error(`could not generate a winnable map from seed ${seed}`);
}

/**
 * A map laid out as a new game's is (towns, factories, the steel industry and the main line) with no
 * goal and no money yet: for a mission, which sets its own (see mission.ts). The same seed always
 * gives the same map.
 */
export function createMap(seed: number, config: ScenarioConfig): World {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const world = layOut(seed + attempt * 7919, config);
    if (!world) continue;
    world.clearUndo();
    world.beginRecords();
    return world;
  }
  throw new Error(`could not lay out a map from seed ${seed}`);
}

/** A tile on the grid as [x, y]. */
function xy(world: World, t: number): [number, number] {
  return [t % world.width, Math.floor(t / world.width)];
}

/** Where a new line may leave `station`: from the open tile beyond either platform end, which `lead` reaches. */
function lineStarts(world: World, station: Station): Array<{ from: number; lead: number[] }> {
  return stationEnds(world, station)
    .filter(({ beyond }) => world.track[beyond] === 0)
    .map(({ end, beyond }) => ({ from: beyond, lead: [end] }));
}

/**
 * Shortest walk for a freight branch: from any of `starts` or any tile of the branch line so far
 * (`own`), over open ground, to any tile in `targets`. It may cross the passenger line square on,
 * once, but never the main line or another freight line. Returns the tiles to lay, lead included.
 */
function branchWalk(
  world: World,
  starts: ReadonlyArray<{ from: number; lead: number[] }>,
  own: ReadonlySet<number>,
  targets: ReadonlySet<number>,
  blocked: ReadonlySet<number>,
  foreign: ReadonlySet<number>,
): number[] | null {
  // Over land if it can; bridging water only where there is no other way, as walk() does.
  return (
    branchWalkOver(world, starts, own, targets, blocked, foreign, false) ??
    branchWalkOver(world, starts, own, targets, blocked, foreign, true)
  );
}

function branchWalkOver(
  world: World,
  starts: ReadonlyArray<{ from: number; lead: number[] }>,
  own: ReadonlySet<number>,
  targets: ReadonlySet<number>,
  blocked: ReadonlySet<number>,
  foreign: ReadonlySet<number>,
  bridges: boolean,
  reached?: Uint8Array,
): number[] | null {
  const size = world.width * world.height;
  const open = (t: number) => !blocked.has(t) && passable(world, t) && (world.track[t] === 0 || own.has(t));
  const prev = new Int32Array(size * 2).fill(-2);
  const via = new Map<number, number[]>();
  const leads = new Map<number, number[]>();
  const queue: number[] = [];
  // With bridges, states are taken cheapest first from buckets by cost (see walkOver).
  const cost = new Int32Array(size * 2).fill(-1);
  const buckets: number[][] = [[]];
  const seed = (s: number) => {
    prev[s] = -1;
    cost[s] = 0;
    queue.push(s);
    buckets[0]!.push(s);
  };
  for (const { from, lead } of starts) {
    if (!open(from) || prev[from * 2] !== -2) continue;
    leads.set(from * 2, lead);
    seed(from * 2);
  }
  for (const t of own) {
    if (prev[t * 2] !== -2) continue;
    seed(t * 2);
  }
  let head = 0;
  let bucket = 0;
  let inBucket = 0;
  const pop = (): number | undefined => {
    if (!bridges) return queue[head++];
    while (bucket < buckets.length) {
      const list = buckets[bucket];
      while (list && inBucket < list.length) {
        const s = list[inBucket++]!;
        if (cost[s] === bucket) return s;
      }
      bucket++;
      inBucket = 0;
    }
    return undefined;
  };
  let found = -1;
  for (let s = pop(); s !== undefined && found < 0; s = pop()) {
    const t = s >> 1;
    if (reached) reached[t] = 1;
    if (targets.has(t)) {
      found = s;
      break;
    }
    const crossed = s & 1;
    for (const d of DIRS) {
      const n = world.neighbor(t, d);
      if (n < 0) continue;
      let next = -1;
      let over: number[] = [];
      let step = 1;
      if (open(n)) {
        next = n * 2 + crossed;
      } else if (crossed === 0 && foreign.has(n) && world.stationOf[n] === -1 && !blocked.has(n)) {
        // Square across a straight piece of the passenger line, onto open ground beyond.
        const across = axisOf(d) === "x" ? bit(N) | bit(S) : bit(E) | bit(W);
        const beyond = world.neighbor(n, d);
        if (world.track[n] === across && beyond >= 0 && open(beyond) && !own.has(beyond)) {
          next = beyond * 2 + 1;
          over = [n];
        }
      } else if (bridges && isSpan(world, n) && !blocked.has(n)) {
        // Straight across to open ground, over water or through a mountain no other track uses.
        const kind = world.terrain[n]!;
        const span: number[] = [];
        let w = n;
        while (w >= 0 && world.terrain[w] === kind && world.track[w] === 0 && !blocked.has(w) && span.length < spanLimit(kind)) {
          span.push(w);
          w = world.neighbor(w, d);
        }
        if (w >= 0 && world.terrain[w] !== kind && open(w) && !own.has(w)) {
          next = w * 2 + crossed;
          over = span.reverse();
          step = 1 + spanWeight(kind) * span.length;
        }
      }
      if (next < 0) continue;
      if (bridges) {
        const c = cost[s]! + step;
        if (cost[next] !== -1 && cost[next]! <= c) continue;
        cost[next] = c;
        (buckets[c] ??= []).push(next);
      } else {
        if (prev[next] !== -2) continue;
        queue.push(next);
      }
      prev[next] = s;
      if (over.length > 0) via.set(next, over);
      else via.delete(next);
    }
  }
  if (found < 0) return null;
  const path: number[] = [];
  let s = found;
  for (; prev[s] !== -1; s = prev[s]!) {
    path.push(s >> 1);
    path.push(...(via.get(s) ?? []));
  }
  path.push(s >> 1);
  path.reverse();
  return [...(leads.get(s) ?? []), ...path];
}

/** Station sites, nearest the source first, tried for a town's freight station. */
const JOIN_SITES_TRIED = 24;

/** A freight station somewhere in `town`'s catchment, joined by a new branch to `own`/`starts`. */
function joinTown(
  world: World,
  town: Town,
  starts: ReadonlyArray<{ from: number; lead: number[] }>,
  own: Set<number>,
  foreign: ReadonlySet<number>,
  toward: { x: number; y: number },
): Station | null {
  const sites: Array<{ x: number; y: number; axis: Axis; yard: Dir; dist: number }> = [];
  const reach = world.catchment(town);
  for (let oy = -reach; oy <= reach; oy++) {
    for (let ox = -reach; ox <= reach; ox++) {
      for (const axis of ["x", "y"] as const) {
        const x = town.x + ox;
        const y = town.y + oy;
        const tiles = world.stationTiles(x, y, axis);
        if (!tiles || tiles.some((t) => world.track[t] !== 0) || world.townNear(tiles)?.id !== town.id) continue;
        for (const yard of yardSides(axis)) {
          if (world.checkStation(x, y, axis, yard) === null) sites.push({ x, y, axis, yard, dist: Math.hypot(x - toward.x, y - toward.y) });
        }
      }
    }
  }
  sites.sort((a, b) => a.dist - b.dist);
  // Everywhere a branch could reach from here, bridges and all, worked out once: sites none of whose
  // ends it reaches would each cost a search of the whole map to rule out.
  const reached = new Uint8Array(world.width * world.height);
  branchWalkOver(world, starts, own, new Set(), new Set(), foreign, true, reached);
  // A town the nearest sites can't be reached from is walled in; trying every site only costs time.
  for (const site of sites.slice(0, JOIN_SITES_TRIED)) {
    const tiles = world.stationTiles(site.x, site.y, site.axis)!;
    const [head, tail] = [tiles[0]!, tiles[tiles.length - 1]!];
    const outer = site.axis === "x" ? [world.neighbor(head, W), world.neighbor(tail, E)] : [world.neighbor(head, N), world.neighbor(tail, S)];
    if (!outer.some((t) => t >= 0 && reached[t])) continue;
    const blocked = new Set([...tiles, ...tiles.map((t) => world.neighbor(t, site.yard))]);
    const [back, ahead] = site.axis === "x" ? [W, E] : [N, S];
    const ends = new Map<number, number>();
    for (const [end, d] of [[tiles[0]!, back], [tiles[tiles.length - 1]!, ahead]] as const) {
      const beyond = world.neighbor(end, d);
      if (beyond >= 0 && !blocked.has(beyond)) ends.set(beyond, end);
    }
    const route = branchWalk(world, starts, own, new Set(ends.keys()), blocked, foreign);
    if (!route) continue;
    const station = built(world.placeStation(site.x, site.y, site.axis, site.yard));
    const last = route[route.length - 1]!;
    built(world.layTrack([...route, ends.get(last)!].map((t) => xy(world, t))));
    for (const t of route) if (world.stationOf[t] === -1 && !world.mainLine.has(t) && !foreign.has(t)) own.add(t);
    return station;
  }
  return null;
}

/** A freight station collecting from `factory`, as near `toward` as it can be, serving no town. */
function factoryStation(world: World, factory: Factory, toward: { x: number; y: number }): Station | null {
  let best: { x: number; y: number; axis: Axis; yard: Dir; dist: number } | null = null;
  const reach = FACTORY_CATCHMENT + 1;
  for (let y = factory.y - reach; y < factory.y + FACTORY_SIZE + reach; y++) {
    for (let x = factory.x - reach; x < factory.x + FACTORY_SIZE + reach; x++) {
      for (const axis of ["x", "y"] as const) {
        const tiles = world.stationTiles(x, y, axis);
        if (!tiles || tiles.some((t) => world.track[t] !== 0) || world.factoryNear(tiles)?.id !== factory.id || world.townNear(tiles)) continue;
        for (const yard of yardSides(axis)) {
          if (world.checkStation(x, y, axis, yard) !== null) continue;
          const dist = Math.hypot(x - toward.x, y - toward.y);
          if (!best || dist < best.dist) best = { x, y, axis, yard, dist };
        }
      }
    }
  }
  return best ? built(world.placeStation(best.x, best.y, best.axis, best.yard)) : null;
}

/** Minutes a showcase freight train waits to load at a factory, which makes 10 t an hour. */
const FACTORY_LOAD_DWELL = 30;
/** Roughly how many times a factory's output the depot's interchange receives. */
const INTERCHANGE_SUPPLY = 2;

/**
 * Longest gap, in minutes, between the Main Line train's calls at `depot`: out to the farther exit,
 * an hour off the map, back, and its stand at the depot. A train that waits this long at the
 * interchange is sure to catch a delivery each time, so the towns on its round share them fairly.
 */
function mainLineGap(world: World, depot: Station): number {
  const dist = new Map<number, number>(depot.tiles.map((t) => [t, 0]));
  const queue = [...depot.tiles];
  let farthest = 0;
  for (let i = 0; i < queue.length; i++) {
    const t = queue[i]!;
    for (const d of DIRS) {
      const n = world.neighbor(t, d);
      if (n < 0 || !world.mainLine.has(n) || dist.has(n) || (world.track[t]! & bit(d)) === 0) continue;
      dist.set(n, dist.get(t)! + 1);
      queue.push(n);
      if (world.stations.get(world.stationOf[n]!)?.exit != null) farthest = Math.max(farthest, dist.get(n)!);
    }
  }
  return Math.ceil((2 * farthest) / TRAIN_SPEED + OFF_MAP_MINUTES + DEPOT_DWELL);
}

/** A freight station taking materials from `depot`, as near `toward` as it can be, serving no town. */
function interchangeStation(world: World, depot: Station, toward: { x: number; y: number }): Station | null {
  let best: { x: number; y: number; axis: Axis; yard: Dir; dist: number } | null = null;
  const [cx, cy] = xy(world, depot.tiles[1]!);
  const reach = INTERCHANGE_REACH + 1;
  for (let y = cy - reach; y <= cy + reach; y++) {
    for (let x = cx - reach; x <= cx + reach; x++) {
      for (const axis of ["x", "y"] as const) {
        const tiles = world.stationTiles(x, y, axis);
        if (!tiles || tiles.some((t) => world.track[t] !== 0) || world.depotNear(tiles)?.id !== depot.id || world.townNear(tiles)) continue;
        for (const yard of yardSides(axis)) {
          if (world.checkStation(x, y, axis, yard) !== null) continue;
          const dist = Math.hypot(x - toward.x, y - toward.y);
          if (!best || dist < best.dist) best = { x, y, axis, yard, dist };
        }
      }
    }
  }
  return best ? built(world.placeStation(best.x, best.y, best.axis, best.yard)) : null;
}

/**
 * Freight for a showcase, using only what a player could build: each materials factory, and the
 * railway's depot by way of an interchange beside it, gets a freight station and a branch line out to
 * the towns nearest it, with a freight train that loads there and takes the load to each of those
 * towns in turn. Then, with `steel`, each steel works gets lines of its own (see startSteel). Branches
 * never share track with another line, cross the passenger line only square on, and never touch the
 * main line, which is the railway's.
 *
 * Returns the towns no source could reach, the passenger line's tiles (for trialTrouble), and the
 * ids of the steel lines' trains.
 */
function startFreight(world: World, steel: boolean): ShowcaseFreight {
  const passenger = new Set<number>();
  for (let t = 0; t < world.track.length; t++) if (world.track[t] !== 0 && !world.mainLine.has(t)) passenger.add(t);
  const towns = world.towns;
  const centre = (s: Station) => xy(world, s.tiles[1]!);
  const sources: Station[] = [];
  for (const factory of world.factories) {
    if (!MATERIAL_KINDS.includes(factory.kind)) continue;
    const station = factoryStation(world, factory, nearestTown(world, factory.x, factory.y));
    if (station) sources.push(station);
  }
  for (const depot of world.depots()) {
    const [dx, dy] = xy(world, depot.tiles[1]!);
    const station = interchangeStation(world, depot, nearestTown(world, dx, dy));
    if (station) sources.push(station);
  }
  // Each town goes to the source nearest it for what it supplies: the interchange gets about twice
  // what a factory makes, so it counts as half as far and takes more of the towns. A town no
  // branch reaches from there tries the next.
  const served = new Map<number, Station[]>();
  const nets = sources.map(() => new Set<number>());
  const unserved: Town[] = [];
  // What each source supplies a town: a factory its own cargo, an interchange both building materials.
  const supplies = (src: Station): readonly Cargo[] => {
    const factory = world.factories.find((f) => f.id === src.factoryId);
    return factory ? [factoryCargo(factory, world)] : TOWN_CARGOES;
  };
  for (const town of towns) {
    const order = sources
      .map((src, i) => {
        const reach = Math.hypot(centre(src)[0] - town.x, centre(src)[1] - town.y);
        return { src, i, dist: src.factoryId === null ? reach / INTERCHANGE_SUPPLY : reach };
      })
      .sort((a, b) => a.dist - b.dist);
    // A town needs Timber and Stone both: joined to the nearest source it can reach, then to the nearest
    // of whatever that one doesn't supply.
    const got = new Set<Cargo>();
    for (const cargo of [null, ...TOWN_CARGOES]) {
      if (cargo && got.has(cargo)) continue;
      for (const { src, i } of order) {
        if (cargo && !supplies(src).includes(cargo)) continue;
        const [sx, sy] = centre(src);
        const station = joinTown(world, town, lineStarts(world, src), nets[i]!, passenger, { x: sx, y: sy });
        if (!station) continue;
        served.set(i, [...(served.get(i) ?? []), station]);
        for (const c of supplies(src)) got.add(c);
        break;
      }
    }
    if (got.size === 0) unserved.push(town);
  }
  for (const [i, stations] of served) {
    const src = sources[i]!;
    const train = built(world.addTrain(src.id, MAX_CARS, "freight"));
    built(
      world.setTimetable(
        train.id,
        stations.flatMap((s) => [
          { stationId: src.id, dwell: loadDwell(world, src), departures: [], freight: "load" as const },
          { stationId: s.id, dwell: SHOWCASE_DWELL, departures: [], freight: "unload" as const },
        ]),
      ),
    );
  }
  const before = world.nextTrainId;
  if (steel) for (const works of world.factories.filter((f) => f.kind === "steelWorks")) startSteel(world, works, passenger);
  const steelTrains = new Set(world.trains.filter((t) => t.id >= before).map((t) => t.id));
  return { unserved, passenger, steelTrains };
}

/** What a showcase's freight came to: the towns no source could reach, the passenger line's tiles, and the steel lines' trains. */
interface ShowcaseFreight {
  unserved: Town[];
  passenger: Set<number>;
  steelTrains: ReadonlySet<number>;
}

/** Minutes a showcase freight train waits to load at `src`: at an interchange, for the Main Line train to come round. */
function loadDwell(world: World, src: Station): number {
  const depot = world.depotNear(src.tiles);
  return src.factoryId === null && depot ? mainLineGap(world, depot) : FACTORY_LOAD_DWELL;
}

/** What a showcase's towns are sent by freight: building materials. */
const TOWN_CARGOES: readonly Cargo[] = ["timber", "stone"];

/**
 * Lays track from the open end of a platform of `starts` to an open end of `target`, as a branch of
 * its own (`own` collects its tiles), off other freight lines and across the passenger line
 * (`foreign`) only square on. False, laying nothing, if there is no way.
 */
function joinStation(world: World, target: Station, starts: ReadonlyArray<{ from: number; lead: number[] }>, own: Set<number>, foreign: ReadonlySet<number>): boolean {
  const ends = new Map<number, number>();
  for (const { end, beyond } of stationEnds(world, target)) if (world.track[beyond] === 0) ends.set(beyond, end);
  if (ends.size === 0 || starts.length === 0) return false;
  const route = branchWalk(world, starts, own, new Set(ends.keys()), new Set([...target.tiles, ...target.yard]), foreign);
  if (!route) return false;
  if (!world.layTrack([...route, ends.get(route[route.length - 1]!)!].map((t) => xy(world, t))).ok) return false;
  for (const t of route) if (world.stationOf[t] === -1 && !world.mainLine.has(t) && !foreign.has(t)) own.add(t);
  return true;
}

/** Removes a station built for a line that then couldn't be laid, and the track along its platform. */
function dropStation(world: World, station: Station): void {
  const tiles = station.tiles.map((t) => xy(world, t));
  world.bulldoze(...tiles[1]!);
  for (const [x, y] of tiles) world.bulldoze(x, y);
}

/**
 * A steel works' lines for a showcase: a freight train each bringing coal and ore from the nearest
 * mine of each (or, with no mine, one train from the depot's interchange), and one taking its metal
 * to an interchange to sell, or with none to the biggest town. Each line is a branch of its own
 * between stations of its own at both ends, so no two trains share a stretch of single track. A line
 * that can't be laid is left out, with the stations built for it.
 */
function startSteel(world: World, works: Factory, passenger: ReadonlySet<number>): void {
  const depot = world.depots()[0];
  const nearest = (cargo: Cargo) =>
    world.factories
      .filter((f) => !f.closed && f.kind !== "steelWorks" && factoryCargo(f, world) === cargo)
      .sort((a, b) => Math.hypot(a.x - works.x, a.y - works.y) - Math.hypot(b.x - works.x, b.y - works.y))[0];
  const spot = (s: Station) => {
    const [x, y] = xy(world, s.tiles[1]!);
    return { x, y };
  };
  const model = largestModel("freight", (id) => world.modelOnSale(id));
  const run = (from: Station, fromDwell: number, to: Station, toDwell: number) => {
    const train = built(world.addTrain(from.id, SHOWCASE_CARS, "freight", model));
    built(
      world.setTimetable(train.id, [
        { stationId: from.id, dwell: fromDwell, departures: [], freight: "load" },
        { stationId: to.id, dwell: toDwell, departures: [], freight: "unload" },
      ]),
    );
  };
  /** A line from a new station `from` to a new station `to`, both dropped again if the track can't be laid. */
  const line = (from: Station | null, to: Station | null): boolean => {
    if (from && to && joinStation(world, to, lineStarts(world, from), new Set(), passenger)) return true;
    for (const s of [from, to]) if (s) dropStation(world, s);
    return false;
  };
  let fromInterchange = false;
  for (const cargo of ["coal", "ore"] as const) {
    const mine = nearest(cargo);
    // With no mine, coal and ore both come from the interchange, on one train.
    if (!mine && (fromInterchange || !depot)) continue;
    const src = mine ? factoryStation(world, mine, works) : interchangeStation(world, depot!, works);
    const yard = src ? factoryStation(world, works, spot(src)) : null;
    if (!line(src, yard)) continue;
    fromInterchange ||= !mine;
    run(src!, mine ? FACTORY_LOAD_DWELL : loadDwell(world, src!), yard!, SHOWCASE_DWELL);
  }
  // The metal: sold at an interchange, or with none taken to the biggest town.
  const market = depot ? interchangeStation(world, depot, works) : null;
  const yard = factoryStation(world, works, market ? spot(market) : works);
  if (depot) {
    if (line(yard, market)) run(yard!, FACTORY_LOAD_DWELL, market!, SHOWCASE_DWELL);
  } else if (yard) {
    const city = world.towns.reduce((a, b) => (world.population(b) > world.population(a) ? b : a));
    const station = joinTown(world, city, lineStarts(world, yard), new Set(), passenger, spot(yard));
    if (station) run(yard, FACTORY_LOAD_DWELL, station, SHOWCASE_DWELL);
    else dropStation(world, yard);
  }
}

/** Straight tiles a showcase passing loop needs: a junction at each end, a signal inside each, and room for a whole train between. */
const LOOP_RUN = 10;

/**
 * A passing loop with signals halfway along a showcase's line, and a second train like the first
 * (its kind, model and cars, and each stop's dwell and freight work) running the line the other way
 * round, so the two pass at the loop. False, and the line keeps its one train, if the line has no
 * straight stretch with room beside it. The intro's busy scenery (intro.ts) adds more of them.
 */
export function addPassingLoop(world: World, trainId: number): boolean {
  const first = world.trains.find((t) => t.id === trainId)!;
  const stations = first.stops.map((s) => world.stations.get(s.stationId)!);
  // Its timetable runs out along the line and back, so the far end is halfway through it.
  const far = Math.floor(stations.length / 2);
  const ends = [stations[0]!, stations[far]!];
  // Tiles along the line from each end of it, to find the middle.
  const along = (from: Station) => {
    const dist = new Map<number, number>(from.tiles.map((t) => [t, 0]));
    const queue = [...from.tiles];
    for (let i = 0; i < queue.length; i++) {
      const t = queue[i]!;
      for (const d of DIRS) {
        const n = world.neighbor(t, d);
        if (n < 0 || dist.has(n) || (world.track[t]! & bit(d)) === 0) continue;
        dist.set(n, dist.get(t)! + 1);
        queue.push(n);
      }
    }
    return dist;
  };
  const fromA = along(ends[0]!);
  const fromB = along(ends[1]!);
  // Only on this train's own stretch of the line, between its two ends, where lines share a track chain.
  const span = fromA.get(ends[1]!.tiles[0]!) ?? Infinity;
  const plain = (t: number, mask: number) =>
    t >= 0 &&
    world.track[t] === mask &&
    world.stationOf[t] === -1 &&
    !world.mainLine.has(t) &&
    fromA.has(t) &&
    fromB.has(t) &&
    fromA.get(t)! + fromB.get(t)! <= span + 2;
  const open = (t: number) => t >= 0 && passable(world, t) && world.track[t] === 0;
  let best: { tiles: number[]; side: number[]; score: number } | null = null;
  for (const t of fromA.keys()) {
    for (const [along, mask] of [[E, bit(E) | bit(W)], [S, bit(N) | bit(S)]] as const) {
      const tiles = [t];
      while (tiles.length < LOOP_RUN && plain(tiles.at(-1)!, mask)) tiles.push(world.neighbor(tiles.at(-1)!, along));
      if (tiles.length < LOOP_RUN || !tiles.every((x) => plain(x, mask))) continue;
      for (const out of along === E ? [N, S] : [E, W]) {
        const side = tiles.map((x) => world.neighbor(x, out));
        if (!side.every(open)) continue;
        const mid = tiles[Math.floor(LOOP_RUN / 2)]!;
        const score = Math.abs(fromA.get(mid)! - fromB.get(mid)!);
        if (!best || score < best.score) best = { tiles, side, score };
      }
    }
  }
  if (!best) return false;
  const xy = (t: number): [number, number] => [t % world.width, Math.floor(t / world.width)];
  const { tiles, side } = best;
  built(world.layTrack([tiles[0]!, ...side, tiles.at(-1)!].map(xy)));
  for (const t of [tiles[1]!, tiles.at(-2)!, side[1]!, side.at(-2)!]) built(world.placeSignal(...xy(t)));
  // The second train starts at the far end and calls everywhere the first does, the other way round.
  const back = [...first.stops.slice(far), ...first.stops.slice(0, far)];
  const train = built(world.addTrain(ends[1]!.id, first.cars, first.kind, first.model));
  built(world.setTimetable(train.id, back.map((stop) => ({ ...stop, departures: [] }))));
  return true;
}

/** Towns on each passenger line of a showcase with more towns than this. */
const LINE_TOWNS = 4;

/**
 * Gives each of the reference network's separate lines (see buildReferenceNetwork) a train of its own,
 * out along the line and back; the reference train runs the first. Each line runs like a whole
 * showcase line and gets its own passing loop. Lines share no track or stations, so no line's trains
 * wait on another's, but neighbouring lines meet in a town, each at a station of its own there, where
 * riders change trains. Returns each line's train.
 */
function splitIntoLines(world: World, trainId: number, lines: number[][]): number[] {
  if (lines.length <= 1) return [trainId];
  const first = world.trains.find((t) => t.id === trainId)!;
  const stop = (id: number) => ({ stationId: id, dwell: 0, departures: [] });
  return lines.map((run, k) => {
    const timetable = [...run, ...run.slice(1, -1).reverse()].map(stop);
    if (k === 0) {
      built(world.setTimetable(trainId, timetable));
      return trainId;
    }
    const train = built(world.addTrain(run[0]!, first.cars));
    built(world.setTimetable(train.id, timetable));
    return train.id;
  });
}

/**
 * A developed showcase owns a shop and a hotel beside the passenger station of its biggest town, on
 * the nearest open land, so business income shows from the start. Skipped where there is no room.
 */
function buyBusinesses(world: World): void {
  const town = world.towns.reduce((a, b) => (world.population(b) > world.population(a) ? b : a));
  const station = [...world.stations.values()].find((s) => s.kind === "passenger" && s.townId === town.id);
  if (!station) return;
  const mid = station.tiles[Math.floor(station.tiles.length / 2)]!;
  const [mx, my] = [mid % world.width, Math.floor(mid / world.width)];
  const spots: Array<[number, number]> = [];
  for (let y = my - BUSINESS_REACH; y <= my + BUSINESS_REACH; y++) for (let x = mx - BUSINESS_REACH; x <= mx + BUSINESS_REACH; x++) spots.push([x, y]);
  spots.sort((p, q) => Math.hypot(p[0] - mx, p[1] - my) - Math.hypot(q[0] - mx, q[1] - my));
  for (const kind of ["shop", "hotel"] as const) {
    const spot = spots.find(([x, y]) => world.checkBusiness(x, y, kind) === null);
    if (spot) world.placeBusiness(spot[0], spot[1], kind);
  }
}

/** Game days a showcase is test-run for before it is handed over. */
const SHOWCASE_TRIAL_DAYS = 3;
/** A train waiting this long at a signal in the trial, for a train elsewhere on the line, is taken as stuck. */
const SIGNAL_WAIT_MINUTES = 8 * 60;
/** Two trains each held up by the other this long are taken as stuck for good. */
const STUCK_MINUTES = 120;

/**
 * What keeps a showcase from running cleanly, tried on a copy for a few game days: the ids of the
 * train that stays held up (and the one holding it up), loses its route, or strays off its own line
 * (the passenger train off `passenger`, the passenger line, which crosses the main line once; freight
 * trains onto it other than to cross; the railway's train off the main line). Null when it runs
 * cleanly; empty when the copy can't even be made.
 */
function trialTrouble(world: World, passenger: ReadonlySet<number>, developed = false): number[] | null {
  const copy = deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world))));
  if (!copy.ok) return [];
  const sim = copy.value;
  // Tried with the trains it will run: a developed showcase's are the roomiest on sale, so meet elsewhere.
  if (developed) for (const train of sim.trains) if (train.kind === "passenger") train.model = largestModel("passenger", (id) => sim.modelOnSale(id));
  const crossing = (t: number) => sim.track[t] === 0b1111;
  const blockedSince = new Map<number, number>();
  const end = sim.time + SHOWCASE_TRIAL_DAYS * MINUTES_PER_DAY;
  while (sim.time < end) {
    sim.step(0.25);
    for (const train of sim.trains) {
      if (train.status === "noRoute") return [train.id];
      if (train.status !== "blocked") blockedSince.delete(train.id);
      else if (!blockedSince.has(train.id)) blockedSince.set(train.id, sim.time);
      else if (sim.time - blockedSince.get(train.id)! > (train.blockedBy !== null && sim.trains.find((t) => t.id === train.blockedBy)?.blockedBy === train.id ? STUCK_MINUTES : SIGNAL_WAIT_MINUTES)) {
        return train.blockedBy === null ? [train.id] : [train.id, train.blockedBy];
      }
      if (train.status === "away") continue;
      for (const { tile } of train.path) {
        const onLine = train.railway
          ? sim.mainLine.has(tile)
          : train.kind === "passenger"
            ? passenger.has(tile) || (sim.mainLine.has(tile) && crossing(tile))
            : !passenger.has(tile) || crossing(tile);
        if (!onLine) return [train.id];
      }
    }
  }
  return null;
}

/**
 * A map to watch rather than play: a generated map with the reference passenger line already
 * joining every town, kept off the main line but for one crossing, and materials brought to the
 * towns by freight trains from the factories (see startFreight), all of it track a player could
 * lay. Each layout is test-run before it is used (see trialTrouble). It is built for free, then
 * runs on `funds` (null: free building, no money at all) with the full economy, and there is no goal.
 *
 * It is the map for `seed` when everything fits there, else the first of the next maps where it
 * does, or failing that the one that leaves fewest towns without freight; `unserved` names those.
 */
export function createShowcase(
  seed: number,
  config: ScenarioConfig = DEFAULT_SCENARIO,
  developed = false,
  funds: number | null = SHOWCASE_FUNDS,
): { world: World; unserved: string[] } {
  let best: { world: World; unserved: string[] } | null = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS && best?.unserved.length !== 0; attempt++) {
    let world: World;
    try {
      world = createScenario(seed + attempt * 104_729, config);
    } catch (e) {
      // Asking for an island town, a run of maps may have none; try further on.
      if (config.islandTown) continue;
      throw e;
    }
    world.money = null;
    world.goal = null;
    const reference = buildReferenceNetwork(world, SHOWCASE_CARS, config.towns > LINE_TOWNS + 1);
    if (!reference.ok) continue;
    // Each line gets a passing loop and a second train, running the other way round.
    try {
      for (const id of splitIntoLines(world, reference.value.trainId, reference.value.lines)) addPassingLoop(world, id);
    } catch {
      // A piece of the layout the rules refuse (a rare bridge, say): try the next map.
      continue;
    }
    // Freight with the steel works' lines; if they keep it from running cleanly, the same map without them.
    const bare = scratchCopy(world);
    for (const steel of [true, false]) {
      const map = steel ? world : bare.ok ? bare.value : null;
      if (!map) break;
      let freight: ShowcaseFreight;
      try {
        freight = startFreight(map, steel);
      } catch {
        if (steel) continue;
        break;
      }
      const unserved = freight.unserved.map((t) => t.name);
      if (best && unserved.length >= best.unserved.length) break;
      const trouble = trialTrouble(map, freight.passenger, developed);
      if (!trouble) {
        best = { world: map, unserved };
        break;
      }
      if (!trouble.some((id) => freight.steelTrains.has(id))) break;
    }
  }
  if (!best) throw new Error(`could not lay out a showcase from seed ${seed}`);
  // Grown after the lines are laid, so the towns build round the track and stations.
  if (developed) {
    developTowns(best.world, seed);
    // A grown town keeps its size however its trains do; it can only stall.
    for (const town of best.world.towns) {
      town.minStoreys = best.world.storeys(town);
      town.residents = best.world.capacity(town);
    }
    // Grown towns send more riders than an American can seat, now they ride to particular towns.
    for (const train of best.world.trains) if (train.kind === "passenger") train.model = largestModel("passenger", (id) => best.world.modelOnSale(id));
  }
  if (developed) buyBusinesses(best.world);
  // Laid out for free; from here on it runs on money like any game, unless `funds` is null.
  best.world.money = funds;
  best.world.clearUndo();
  // A showcase with money has no goal, so its first year has targets from the start.
  best.world.setYearTargets();
  // Records begin with the towns as built, so a grown city isn't announced for its size.
  best.world.beginRecords();
  return best;
}

/**
 * Building jobs for each town of a developed showcase, largest first: a city, a couple of good-sized
 * towns, and smaller ones. A town of radius 6 is full at roughly 300 jobs.
 */
const DEVELOPED_JOBS = [250, 150, 100, 75, 60];

/** Grows the towns of a developed showcase, a different one into the city on each map. */
export function developTowns(world: World, seed: number): void {
  const rng = createRng(seed ^ 0x2f6b_1c3d);
  shuffle([...world.towns], rng).forEach((town, i) => {
    // Past the first few, another good-sized town now and then among the small ones.
    const base = DEVELOPED_JOBS[i < DEVELOPED_JOBS.length ? i : 1 + (i % (DEVELOPED_JOBS.length - 1))]!;
    world.developTown(town, Math.round(base * (0.85 + 0.3 * rng())));
  });
  // Grown towns have grown squares: a spare station one now reaches serves it, as it would in play.
  world.adoptStations(false);
}
