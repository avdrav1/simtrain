import { DIRS, type Dir, E, N, S, W } from "./dir";
import { FACTORY_CATCHMENT, FACTORY_SIZE, distanceToFactory } from "./industry";
import { createRng } from "./rng";
import { generateTerrain } from "./terrain";
import { MINUTES_PER_DAY } from "./time";
import { MAX_CARS } from "./train";
import { type Axis, CATCHMENT, type Result, STATION_LENGTH, type Station, World, yardSides } from "./world";

export interface ScenarioConfig {
  size: number;
  towns: number;
  factories: number;
  /** The goal must be met before the end of this day. */
  deadlineDay: number;
  /** Starting funds as a multiple of what the reference network costs on this map. */
  budgetMargin: number;
}

/** At 1× a game day is 12 real minutes, so Day 5 is an hour of unpaused play. */
export const DEFAULT_SCENARIO: ScenarioConfig = { size: 80, towns: 5, factories: 2, deadlineDay: 5, budgetMargin: 1.5 };

const TOWN_NAMES = [
  "Ashford", "Brookvale", "Cedar Hill", "Dunmore", "Elmstead", "Fairhaven", "Glenrock", "Harrowgate",
  "Ivybridge", "Juniper Falls", "Kingsbury", "Larkspur", "Millbrook", "Northcliff", "Oakridge",
  "Pinehurst", "Queensferry", "Riverton", "Stonebridge", "Thornbury",
];
const FACTORY_KINDS = ["Quarry", "Brickworks", "Cement Works", "Sawmill", "Timber Yard"];
/** Houses fill a square of this Chebyshev radius around a town centre. */
const HOUSE_RADIUS = 2;
const HOUSE_DENSITY = 0.55;
const EDGE_MARGIN = 5;
/** Factories keep this far (Chebyshev) from town centres, so no station both serves a town and collects from a factory. */
const FACTORY_TOWN_GAP = CATCHMENT + FACTORY_CATCHMENT + 3;
const FACTORY_SPACING = 12;
const FUNDS_ROUNDING = 50_000;
const MAX_ATTEMPTS = 20;
/** Edge points tried at each end of the main line, nearest the towns first. */
const MAIN_LINE_TRIES = 6;
const SIDE_NAMES = ["North", "East", "South", "West"] as const;
/** Minutes the Main Line train stands at its depot to unload. */
const DEPOT_DWELL = 10;

function shuffle<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

/** Tiles of the largest 4-connected landmass: towns all go here, so every pair is reachable without bridges. */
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
  const rng = createRng(seed ^ 0x5eed5eed);
  const land = largestLandmass(world);
  const candidates: Array<[number, number]> = [];
  for (let y = EDGE_MARGIN; y < size - EDGE_MARGIN; y++) {
    for (let x = EDGE_MARGIN; x < size - EDGE_MARGIN; x++) {
      let roomy = true;
      for (let oy = -HOUSE_RADIUS; oy <= HOUSE_RADIUS && roomy; oy++) {
        for (let ox = -HOUSE_RADIUS; ox <= HOUSE_RADIUS && roomy; ox++) {
          roomy = land[world.index(x + ox, y + oy)] === 1;
        }
      }
      if (roomy) candidates.push([x, y]);
    }
  }
  shuffle(candidates, rng);
  // Spread towns as far apart as the land allows, relaxing the spacing until they all fit.
  let centres: Array<[number, number]> = [];
  for (let spacing = 26; spacing >= 12 && centres.length < config.towns; spacing -= 2) {
    centres = [];
    for (const c of candidates) {
      if (centres.every(([x, y]) => Math.hypot(x - c[0], y - c[1]) >= spacing)) centres.push(c);
      if (centres.length === config.towns) break;
    }
  }
  if (centres.length < config.towns) return null;

  const names = shuffle([...TOWN_NAMES], rng);
  centres.forEach(([x, y], i) => {
    const buildings: number[] = [];
    for (let oy = -HOUSE_RADIUS; oy <= HOUSE_RADIUS; oy++) {
      for (let ox = -HOUSE_RADIUS; ox <= HOUSE_RADIUS; ox++) {
        if ((ox === 0 && oy === 0) || rng() < HOUSE_DENSITY) buildings.push(world.index(x + ox, y + oy));
      }
    }
    world.addTown(names[i]!, x, y, buildings);
  });
  if (!placeFactories(world, land, rng, config.factories)) return null;
  const sides: Array<[Dir, Dir]> = rng() < 0.5 ? [[W, E], [N, S]] : [[N, S], [W, E]];
  for (const [from, to] of sides) {
    const line = layMainLine(world, land, from, to);
    if (line) return startMainLineService(world, line) ? world : null;
  }
  return null;
}

interface MainLine {
  /** Every tile from one map edge to the other, in order. */
  path: Array<[number, number]>;
  exits: [Station, Station];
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
  /** Grid point `depth` tiles in from `side`, at position `k` along that edge. */
  const at = (side: Dir, k: number, depth: number): [number, number] =>
    side === W ? [depth, k] : side === E ? [width - 1 - depth, k] : side === N ? [k, depth] : [k, height - 1 - depth];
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
  if (!result.ok) throw new Error(`main line: ${result.reason}`);
  return result.value;
}

/**
 * The railway's service on the main line, as in A-Train: a depot on a straight stretch nearest the
 * towns, and the Main Line freight train, which comes in from each end in turn and unloads at the
 * depot. False if the line has no straight stretch for the depot.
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
    const yard = yardSides(axis).find((d) => world.checkStation(x, y, axis, d) === null);
    if (yard === undefined) continue;
    const dist = Math.hypot(x - cx, y - cy);
    if (!best || dist < best.dist) best = { x, y, axis, yard, dist };
  }
  if (!best) return false;
  const depot = built(world.placeStation(best.x, best.y, best.axis, best.yard));
  if (depot.townId === null) built(world.renameStation(depot.id, "Main Line Depot"));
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

/** Whether a freight station could go somewhere within the catchment of a factory at (x, y), clear of its footprint. */
function hasStationSite(world: World, x: number, y: number): boolean {
  const reach = FACTORY_CATCHMENT + 1;
  for (let gy = y - reach; gy < y + FACTORY_SIZE + reach; gy++) {
    for (let gx = x - reach; gx < x + FACTORY_SIZE + reach; gx++) {
      for (const axis of ["x", "y"] as const) {
        const tiles = world.stationTiles(gx, gy, axis);
        if (!tiles || !yardSides(axis).some((d) => world.checkStation(gx, gy, axis, d) === null)) continue;
        const dists = tiles.map((t) => distanceToFactory(x, y, t % world.width, Math.floor(t / world.width)));
        if (Math.min(...dists) > 0 && dists.some((d) => d <= FACTORY_CATCHMENT)) return true;
      }
    }
  }
  return false;
}

/**
 * Factories on the towns' landmass, away from the towns and from each other, each with room for a
 * station to collect from it. Each is named after the nearest town. False if they do not all fit.
 */
function placeFactories(world: World, land: Uint8Array, rng: () => number, count: number): boolean {
  const candidates: Array<[number, number]> = [];
  for (let y = EDGE_MARGIN; y <= world.height - EDGE_MARGIN - FACTORY_SIZE; y++) {
    for (let x = EDGE_MARGIN; x <= world.width - EDGE_MARGIN - FACTORY_SIZE; x++) {
      let clear = world.towns.every((town) => distanceToFactory(x, y, town.x, town.y) >= FACTORY_TOWN_GAP);
      for (let oy = 0; oy < FACTORY_SIZE && clear; oy++) {
        for (let ox = 0; ox < FACTORY_SIZE && clear; ox++) {
          const t = world.index(x + ox, y + oy);
          clear = land[t] === 1 && world.buildingOf[t] === -1;
        }
      }
      if (clear) candidates.push([x, y]);
    }
  }
  shuffle(candidates, rng);
  const kinds = shuffle([...FACTORY_KINDS], rng);
  for (const [x, y] of candidates) {
    if (world.factories.length === count) break;
    if (world.factories.some((f) => Math.hypot(f.x - x, f.y - y) < FACTORY_SPACING)) continue;
    if (!hasStationSite(world, x, y)) continue;
    const town = [...world.towns].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]!;
    world.addFactory(`${town.name} ${kinds[world.factories.length % kinds.length]}`, x, y);
  }
  return world.factories.length === count;
}

function passable(world: World, tile: number): boolean {
  return (
    world.terrain[tile] !== "water" &&
    world.buildingOf[tile] === -1 &&
    world.factoryOf[tile] === -1 &&
    world.stationOf[tile] === -1 &&
    world.yardOf[tile] === -1
  );
}

/** Shortest 4-connected walk between two tiles over buildable ground, as [x, y] pairs. */
function walk(world: World, from: number, to: number): Array<[number, number]> | null {
  const prev = new Int32Array(world.width * world.height).fill(-2);
  prev[from] = -1;
  const queue = [from];
  for (let i = 0; i < queue.length && prev[to] === -2; i++) {
    const t = queue[i]!;
    for (const d of DIRS) {
      const n = world.neighbor(t, d);
      if (n >= 0 && prev[n] === -2 && passable(world, n)) {
        prev[n] = t;
        queue.push(n);
      }
    }
  }
  if (prev[to] === -2) return null;
  const path: Array<[number, number]> = [];
  for (let t = to; t !== -1; t = prev[t]!) path.push([t % world.width, Math.floor(t / world.width)]);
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

/**
 * A plain solution any player could build: one station per town, a single line visiting them in
 * nearest-neighbour order, and one train calling at each in turn. The generator prices the budget
 * from it and replays it to prove the map is winnable before handing it to the player.
 */
export function buildReferenceNetwork(world: World): Result<{ trainId: number }> {
  const order = [world.towns[0]!];
  const rest = world.towns.slice(1);
  while (rest.length > 0) {
    const here = order[order.length - 1]!;
    rest.sort((a, b) => Math.hypot(a.x - here.x, a.y - here.y) - Math.hypot(b.x - here.x, b.y - here.y));
    order.push(rest.shift()!);
  }

  const stations: Station[] = [];
  for (const [i, town] of order.entries()) {
    const toward = order[i + 1] ?? order[i - 1]!;
    let best: { x: number; y: number; axis: Axis; score: number } | null = null;
    for (let oy = -CATCHMENT; oy <= CATCHMENT; oy++) {
      for (let ox = -CATCHMENT; ox <= CATCHMENT; ox++) {
        for (const axis of ["x", "y"] as const) {
          const x = town.x + ox;
          const y = town.y + oy;
          const tiles = world.stationTiles(x, y, axis);
          if (!tiles || world.checkStation(x, y, axis) !== null) continue;
          if (world.townNear(tiles)?.id !== town.id) continue;
          const score = Math.hypot(x - toward.x, y - toward.y);
          if (!best || score < best.score) best = { x, y, axis, score };
        }
      }
    }
    if (!best) return { ok: false, reason: `no room for a station in ${town.name}` };
    const placed = world.placeStation(best.x, best.y, best.axis);
    if (!placed.ok) return placed;
    stations.push(placed.value);
  }

  for (let i = 0; i + 1 < stations.length; i++) {
    const options = stationEnds(world, stations[i]!).flatMap((a) =>
      stationEnds(world, stations[i + 1]!).map((b) => ({ a, b, gap: distance(world, a.beyond, b.beyond) })),
    );
    options.sort((p, q) => p.gap - q.gap);
    let joined = false;
    for (const { a, b } of options) {
      const middle = walk(world, a.beyond, b.beyond);
      if (!middle) continue;
      const xy = (t: number): [number, number] => [t % world.width, Math.floor(t / world.width)];
      const laid = world.layTrack([xy(a.end), ...middle, xy(b.end)]);
      if (!laid.ok) return laid;
      joined = true;
      break;
    }
    if (!joined) return { ok: false, reason: `cannot reach ${stations[i + 1]!.name}` };
  }

  const train = world.addTrain(stations[0]!.id, 1);
  if (!train.ok) return train;
  const timetable = world.setTimetable(
    train.value.id,
    stations.map((s) => ({ stationId: s.id, dwell: 0, departures: [] })),
  );
  if (!timetable.ok) return timetable;
  return { ok: true, value: { trainId: train.value.id } };
}

function startGoal(world: World, config: ScenarioConfig, funds: number): void {
  world.money = funds;
  world.goal = { deadlineDay: config.deadlineDay, startingFunds: funds, status: "playing", connected: [], endedAt: null };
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
    if (!buildReferenceNetwork(probe).ok) continue;
    const cost = probeFunds - probe.money!;
    const end = config.deadlineDay * MINUTES_PER_DAY;
    while (probe.goal!.status === "playing" && probe.time < end) probe.step(0.25);
    if (probe.goal!.status !== "won") continue;

    const world = layOut(mapSeed, config)!;
    startGoal(world, config, Math.ceil((cost * config.budgetMargin) / FUNDS_ROUNDING) * FUNDS_ROUNDING);
    return world;
  }
  throw new Error(`could not generate a winnable map from seed ${seed}`);
}
