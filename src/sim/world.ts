import { type Dir, DIRS, E, N, S, W, bit, dirBetween, dx, dy, edgesOf, opposite } from "./dir";
import { BUILD_INTERVAL, GROWTH_RADIUS, STOREY_COST, maxLevelAt } from "./growth";
import {
  FACTORY_CATCHMENT,
  FACTORY_OUTPUT,
  FACTORY_SIZE,
  type Factory,
  OFF_MAP_MINUTES,
  STOCKPILE_CAPACITY,
  distanceToFactory,
} from "./industry";
import type { Terrain } from "./terrain";
import { MINUTES_PER_DAY, nextDeparture } from "./time";
import {
  type FreightAction,
  MAX_CARS,
  type Stop,
  type Train,
  type TrainKind,
  type TrainWorld,
  cargoCapacity,
  createTrainAt,
  planRoute,
  stepTrain,
} from "./train";

/** A freight station with a platform tile within this many tiles of a depot's platform takes its materials. */
export const INTERCHANGE_REACH = 3;

const MAIN_LINE_TRACK = "The main line belongs to the railway: your track can only cross it, straight across";
const MAIN_LINE_STATION = "The main line belongs to the railway: build your stations off it";
const MAIN_LINE_STOP = "belongs to the railway: your trains can't use the main line";

export type Result<T = void> = { ok: true; value: T } | { ok: false; reason: string };

export type Axis = "x" | "y";

export type StationKind = "passenger" | "freight" | "exit";

/** The two sides a freight yard can lie on beside a platform along `axis`; the first is the far side from the viewer. */
export function yardSides(axis: Axis): [Dir, Dir] {
  return axis === "x" ? [N, S] : [W, E];
}

/** Platform length in tiles. */
export const STATION_LENGTH = 3;
/** A station serves a town when any platform tile is within this many tiles (Chebyshev) of its centre. */
export const CATCHMENT = 4;

/** Construction prices, in whole dollars. */
export const COSTS = {
  /** Per new tile-to-tile connection; re-laying existing track is free. */
  track: 5_000,
  /** Per wooded tile cleared to make way for track. */
  clearing: 2_000,
  station: 50_000,
  /** A freight station with its yard; woods under the yard are cleared free. */
  freightStation: 70_000,
  trainBase: 60_000,
  trainPerCar: 40_000,
  /** Share of a train's price returned when it is removed. */
  trainRefund: 0.5,
} as const;

export function trainCost(cars: number): number {
  return COSTS.trainBase + COSTS.trainPerCar * cars;
}

export function trainRefund(cars: number): number {
  return Math.floor(trainCost(cars) * COSTS.trainRefund);
}

export interface Station {
  id: number;
  name: string;
  kind: StationKind;
  axis: Axis;
  /** Platform tiles ordered west→east (axis x) or north→south (axis y). */
  tiles: number[];
  /**
   * Yard tiles of a freight station, in the same order as `tiles`, each beside the platform tile at
   * the same index. Empty for other kinds.
   */
  yard: number[];
  /** Town this station serves, fixed when it is built. */
  townId: number | null;
  /** Factory whose output this station collects, fixed when it is built. Only set on freight stations. */
  factoryId: number | null;
  /** Tonnes of materials in the station's yard, at most STOCKPILE_CAPACITY. Only ever non-zero on freight stations. */
  stock: number;
  /**
   * Set exactly on exits (kind "exit"), the stations where a line runs off the map: the direction it
   * leaves by. Trains that berth here leave the map and come back OFF_MAP_MINUTES later, freight
   * trains fully loaded.
   */
  exit: Dir | null;
}

/** A timetable stop as given to setTimetable; freight defaults to "none". */
export type StopInput = Omit<Stop, "freight"> & { freight?: FreightAction };

export interface Town {
  id: number;
  name: string;
  /** Centre tile. */
  x: number;
  y: number;
  /** Tiles covered by the town's buildings, in the order they were built; their heights are in World.buildingLevel. */
  buildings: number[];
}

/** The railway's own trains are a sober grey, so they stand apart from the player's. */
const RAILWAY_COLOR = 0x8a96a3;

export type GoalStatus = "playing" | "won" | "lost";

export interface Goal {
  /** The goal must be met before the end of this day. */
  deadlineDay: number;
  startingFunds: number;
  status: GoalStatus;
  /** Ids of towns a train has run to or from, sorted. */
  connected: number[];
  /** Game time the goal was won or lost. */
  endedAt: number | null;
}

const TRAIN_COLORS = [0xd8433b, 0x2f7fd8, 0xe8a33a, 0x3aa865, 0x9b59b6, 0x1abc9c, 0xe67e22, 0xecf0f1];

function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

function fail<T>(reason: string): Result<T> {
  return { ok: false, reason };
}

/**
 * All mutable game state. UI and rendering only read it and call its commands; commands validate
 * and return a Result instead of throwing, so a rejected click is an ordinary outcome.
 */
export class World implements TrainWorld {
  readonly width: number;
  readonly height: number;
  readonly terrain: Terrain[];
  /** Per-tile bitmask of connected edges (see dir.ts). Always symmetric between neighbours. */
  readonly track: Uint8Array;
  /** Station id per tile, -1 when none. */
  readonly stationOf: Int32Array;
  /** Town id per tile covered by a house, -1 when none. */
  readonly buildingOf: Int32Array;
  /** Factory id per tile it covers, -1 when none. */
  readonly factoryOf: Int32Array;
  /** Freight station id per tile of its yard, -1 when none. */
  readonly yardOf: Int32Array;
  /** Storeys of the building on each tile, 0 where there is none. */
  readonly buildingLevel: Uint8Array;
  readonly stations = new Map<number, Station>();
  readonly towns: Town[] = [];
  readonly factories: Factory[] = [];
  readonly trains: Train[] = [];
  /** Tiles of the railway's main line; their track cannot be bulldozed, though it can be built onto. */
  readonly mainLine = new Set<number>();
  time = 6 * 60;
  /** Cash in hand. null: building is free (sandbox and tests). */
  money: number | null = null;
  goal: Goal | null = null;
  /**
   * Bumped on every change views draw from cached layers (terrain, track, stations, towns, factories,
   * trains, goal). Stockpiles and cargo change without bumping it; views read those every frame.
   */
  version = 0;
  /** Bumped whenever a town builds; only the map drawing depends on it, so panels are not rebuilt mid-edit. */
  buildingsVersion = 0;
  /** Next ids to hand out. Public only so save.ts can restore them; ids are never reused. */
  nextStationId = 1;
  nextTrainId = 1;

  constructor(width: number, height: number, terrain?: Terrain[]) {
    this.width = width;
    this.height = height;
    this.terrain = terrain ?? Array.from({ length: width * height }, () => "grass" as const);
    if (this.terrain.length !== width * height) throw new Error("terrain size does not match map");
    this.track = new Uint8Array(width * height);
    this.stationOf = new Int32Array(width * height).fill(-1);
    this.buildingOf = new Int32Array(width * height).fill(-1);
    this.factoryOf = new Int32Array(width * height).fill(-1);
    this.yardOf = new Int32Array(width * height).fill(-1);
    this.buildingLevel = new Uint8Array(width * height);
  }

  index(x: number, y: number): number {
    return x >= 0 && y >= 0 && x < this.width && y < this.height ? y * this.width + x : -1;
  }

  neighbor(tile: number, d: Dir): number {
    return this.index((tile % this.width) + dx(d), Math.floor(tile / this.width) + dy(d));
  }

  // ---- money ----

  /** Why `cost` cannot be paid, or null if it can. */
  private unaffordable(cost: number): string | null {
    if (this.money === null || cost <= this.money) return null;
    return `Not enough money: that costs $${cost.toLocaleString("en-US")}, you have $${this.money.toLocaleString("en-US")}`;
  }

  private spend(cost: number): void {
    if (this.money !== null) this.money -= cost;
  }

  // ---- towns ----

  addTown(name: string, x: number, y: number, buildings: number[]): Town {
    if (this.index(x, y) < 0) throw new Error(`town ${name} is off the map`);
    const town: Town = { id: this.towns.length + 1, name, x, y, buildings: [...buildings] };
    for (const tile of town.buildings) {
      if (tile < 0 || tile >= this.buildingOf.length || this.buildingOf[tile] !== -1) {
        throw new Error(`town ${name} has a bad building tile ${tile}`);
      }
      this.buildingOf[tile] = town.id;
      this.buildingLevel[tile] = 1;
      if (this.terrain[tile] === "forest") this.terrain[tile] = "grass";
    }
    this.towns.push(town);
    this.version++;
    return town;
  }

  /** The town whose centre is nearest any of `tiles`, if one is within the catchment. */
  townNear(tiles: readonly number[]): Town | undefined {
    let best: { town: Town; dist: number } | undefined;
    for (const town of this.towns) {
      for (const tile of tiles) {
        const dist = Math.max(Math.abs((tile % this.width) - town.x), Math.abs(Math.floor(tile / this.width) - town.y));
        if (dist <= CATCHMENT && (!best || dist < best.dist)) best = { town, dist };
      }
    }
    return best?.town;
  }

  // ---- factories ----

  /** Adds a factory whose footprint has its north corner at (x, y). Throws if the ground is not clear. */
  addFactory(name: string, x: number, y: number): Factory {
    const tiles: number[] = [];
    for (let oy = 0; oy < FACTORY_SIZE; oy++) {
      for (let ox = 0; ox < FACTORY_SIZE; ox++) {
        const tile = this.index(x + ox, y + oy);
        if (tile < 0) throw new Error(`factory ${name} is off the map`);
        if (this.terrain[tile] === "water" || this.buildingOf[tile] !== -1 || this.factoryOf[tile] !== -1) {
          throw new Error(`factory ${name} is not on clear ground`);
        }
        tiles.push(tile);
      }
    }
    const factory: Factory = { id: this.factories.length + 1, name, x, y, tiles };
    for (const tile of tiles) {
      this.factoryOf[tile] = factory.id;
      if (this.terrain[tile] === "forest") this.terrain[tile] = "grass";
    }
    this.factories.push(factory);
    this.version++;
    return factory;
  }

  /** The factory nearest any of `tiles`, if one is within its catchment. */
  factoryNear(tiles: readonly number[]): Factory | undefined {
    let best: { factory: Factory; dist: number } | undefined;
    for (const factory of this.factories) {
      for (const tile of tiles) {
        const dist = distanceToFactory(factory.x, factory.y, tile % this.width, Math.floor(tile / this.width));
        if (dist <= FACTORY_CATCHMENT && (!best || dist < best.dist)) best = { factory, dist };
      }
    }
    return best?.factory;
  }

  /** The railway's depots: its freight stations on the main line, where the Main Line train unloads. */
  depots(): Station[] {
    return [...this.stations.values()].filter((s) => s.kind === "freight" && this.onMainLine(s));
  }

  /** The depot a freight station on `tiles` would take materials from: the nearest within reach, if any. */
  depotNear(tiles: readonly number[]): Station | undefined {
    if (tiles.some((t) => this.mainLine.has(t))) return undefined;
    let best: { depot: Station; dist: number } | undefined;
    for (const depot of this.depots()) {
      for (const tile of tiles) {
        for (const d of depot.tiles) {
          const dist = Math.max(Math.abs((tile % this.width) - (d % this.width)), Math.abs(Math.floor(tile / this.width) - Math.floor(d / this.width)));
          if (dist <= INTERCHANGE_REACH && (!best || dist < best.dist)) best = { depot, dist };
        }
      }
    }
    return best?.depot;
  }

  /** The player's freight stations that take materials from `depot`. */
  interchangesOf(depot: Station): Station[] {
    return [...this.stations.values()].filter((s) => s.kind === "freight" && this.depotNear(s.tiles)?.id === depot.id);
  }

  /**
   * Materials the railway has unloaded at a depot go on to the player's freight stations beside it,
   * shared out evenly as far as their yards have room. A depot with none keeps them.
   */
  private transferFromDepots(): void {
    for (const depot of this.depots()) {
      if (depot.stock === 0) continue;
      let open = this.interchangesOf(depot).filter((s) => s.stock < STOCKPILE_CAPACITY);
      while (depot.stock > 0 && open.length > 0) {
        const share = Math.ceil(depot.stock / open.length);
        for (const s of open) {
          const moved = Math.min(share, STOCKPILE_CAPACITY - s.stock, depot.stock);
          s.stock += moved;
          depot.stock -= moved;
        }
        open = open.filter((s) => s.stock < STOCKPILE_CAPACITY);
      }
    }
  }

  private buildingReason(tile: number): string | null {
    const townId = this.buildingOf[tile]!;
    if (townId >= 0) return `Cannot build over houses in ${this.towns.find((t) => t.id === townId)?.name ?? "town"}`;
    const factoryId = this.factoryOf[tile]!;
    if (factoryId >= 0) return `Cannot build over ${this.factories.find((f) => f.id === factoryId)?.name ?? "a factory"}`;
    const yardId = this.yardOf[tile]!;
    if (yardId >= 0) return `Cannot build over the yard of ${this.stations.get(yardId)?.name ?? "a station"}`;
    return null;
  }

  // ---- track ----

  /** Tiles a drag from (ax,ay) to (bx,by) lays: along x first, then along y. */
  static trackPath(ax: number, ay: number, bx: number, by: number): Array<[number, number]> {
    const path: Array<[number, number]> = [[ax, ay]];
    let x = ax;
    let y = ay;
    while (x !== bx) {
      x += Math.sign(bx - x);
      path.push([x, y]);
    }
    while (y !== by) {
      y += Math.sign(by - y);
      path.push([x, y]);
    }
    return path;
  }

  /** Price of laying `path`: only connections that do not exist yet, plus any woods cleared for them. */
  trackCost(path: ReadonlyArray<readonly [number, number]>): number {
    let cost = 0;
    const cleared = new Set<number>();
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, ay] = path[i]!;
      const [bx, by] = path[i + 1]!;
      const a = this.index(ax, ay);
      const b = this.index(bx, by);
      const d = dirBetween(ax, ay, bx, by);
      if (a < 0 || b < 0 || d === null || (this.track[a]! & bit(d)) !== 0) continue;
      cost += COSTS.track;
      for (const t of [a, b]) if (this.terrain[t] === "forest") cleared.add(t);
    }
    return cost + cleared.size * COSTS.clearing;
  }

  /** Why the track along `path` cannot be laid, or null if it can. */
  checkTrack(path: ReadonlyArray<readonly [number, number]>): string | null {
    if (path.length < 2) return "Drag across at least two tiles to lay track";
    for (let i = 0; i < path.length; i++) {
      const [x, y] = path[i]!;
      const tile = this.index(x, y);
      if (tile < 0) return "Track must stay on the map";
      if (this.terrain[tile] === "water") return "Cannot lay track on water";
      const houses = this.buildingReason(tile);
      if (houses) return houses;
      const next = path[i + 1];
      if (next && dirBetween(x, y, next[0], next[1]) === null) return "Track tiles must be next to each other";
      if (this.mainLine.has(tile) && !this.crossesMainLine(path, i)) return MAIN_LINE_TRACK;
      const station = this.stations.get(this.stationOf[tile]!);
      if (!station) continue;
      for (const j of [i - 1, i + 1]) {
        const other = path[j];
        if (!other) continue;
        const d = dirBetween(x, y, other[0], other[1])!;
        if (axisOf(d) !== station.axis) return `Track cannot branch off inside ${station.name}`;
      }
    }
    return this.unaffordable(this.trackCost(path));
  }

  /**
   * Whether `path` passes over main-line tile path[i] straight across it: the main line runs
   * straight through that tile (or is already crossed there) and the path enters and leaves by the
   * other two sides.
   */
  private crossesMainLine(path: ReadonlyArray<readonly [number, number]>, i: number): boolean {
    const before = path[i - 1];
    const after = path[i + 1];
    if (!before || !after) return false;
    const [x, y] = path[i]!;
    const tile = this.index(x, y);
    if (this.stationOf[tile] !== -1) return false;
    const inDir = dirBetween(x, y, before[0], before[1])!;
    const outDir = dirBetween(x, y, after[0], after[1])!;
    if (outDir !== opposite(inDir)) return false;
    const across = bit(inDir) | bit(outDir);
    const mask = this.track[tile]!;
    return mask === 0b1111 || mask === (0b1111 & ~across);
  }

  layTrack(path: ReadonlyArray<readonly [number, number]>): Result<number> {
    const reason = this.checkTrack(path);
    if (reason) return fail(reason);
    const cost = this.trackCost(path);
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, ay] = path[i]!;
      const [bx, by] = path[i + 1]!;
      this.connect(this.index(ax, ay), this.index(bx, by), dirBetween(ax, ay, bx, by)!);
    }
    this.spend(cost);
    this.version++;
    return ok(cost);
  }

  private connect(a: number, b: number, d: Dir): void {
    this.track[a]! |= bit(d);
    this.track[b]! |= bit(opposite(d));
    // Laying track clears woodland under it.
    for (const tile of [a, b]) if (this.terrain[tile] === "forest") this.terrain[tile] = "grass";
  }

  // ---- stations ----

  /** Platform tiles for a station centred on (x,y), or null if it would leave the map. */
  stationTiles(x: number, y: number, axis: Axis): number[] | null {
    const half = Math.floor(STATION_LENGTH / 2);
    const tiles: number[] = [];
    for (let k = -half; k < STATION_LENGTH - half; k++) {
      const tile = axis === "x" ? this.index(x + k, y) : this.index(x, y + k);
      if (tile < 0) return null;
      tiles.push(tile);
    }
    return tiles;
  }

  /** Why a station centred on (x,y) cannot be built; `yard` null for a passenger station, else the side of its freight yard. */
  checkStation(x: number, y: number, axis: Axis, yard: Dir | null = null, railway = false): string | null {
    const tiles = this.stationTiles(x, y, axis);
    if (!tiles) return "Station must fit on the map";
    for (const tile of tiles) {
      if (this.terrain[tile] === "water") return "Cannot build a station on water";
      if (!railway && this.mainLine.has(tile)) return MAIN_LINE_STATION;
      const houses = this.buildingReason(tile);
      if (houses) return houses;
      if (this.stationOf[tile] !== -1) return "Overlaps another station";
      if (edgesOf(this.track[tile]!).some((d) => axisOf(d) !== axis)) {
        return "Platform must run along the existing track";
      }
    }
    if (yard !== null) {
      if (axisOf(yard) === axis) return "A freight yard goes beside the platform";
      for (const tile of tiles) {
        const y2 = this.neighbor(tile, yard);
        if (y2 < 0) return "The freight yard must fit on the map";
        if (this.terrain[y2] === "water") return "Cannot build a freight yard on water";
        const houses = this.buildingReason(y2);
        if (houses) return houses;
        if (this.stationOf[y2] !== -1) return "The freight yard overlaps another station";
        if (this.track[y2] !== 0) return "The freight yard would cover track";
      }
    }
    return this.unaffordable(yard === null ? COSTS.station : COSTS.freightStation);
  }

  /**
   * Builds a passenger station (`yard` null) or a freight station with its yard on side `yard`.
   * `railway` is for the generator building the railway's depot on the main line.
   */
  placeStation(x: number, y: number, axis: Axis, yard: Dir | null = null, railway = false): Result<Station> {
    const reason = this.checkStation(x, y, axis, yard, railway);
    if (reason) return fail(reason);
    const tiles = this.stationTiles(x, y, axis)!;
    const kind: StationKind = yard === null ? "passenger" : "freight";
    const town = this.townNear(tiles);
    const factory = kind === "freight" ? this.factoryNear(tiles) : undefined;
    const depot = kind === "freight" && !railway && !town && !factory ? this.depotNear(tiles) : undefined;
    // Named after the town it serves, else the factory it collects from, else the depot it takes from;
    // later ones of the same kind get a number.
    const namesake = town
      ? kind === "freight" ? `${town.name} Freight` : town.name
      : (factory?.name ?? (depot && `${depot.name.replace(/ Depot$/, "")} Interchange`));
    const earlier = [...this.stations.values()].filter((s) =>
      town
        ? s.townId === town.id && s.kind === kind
        : factory
          ? s.townId === null && s.factoryId === factory.id
          : depot !== undefined && s.townId === null && s.factoryId === null && this.depotNear(s.tiles)?.id === depot.id,
    ).length;
    const name =
      namesake === undefined ? `Station ${this.nextStationId}` : earlier === 0 ? namesake : `${namesake} ${earlier + 1}`;
    const yardTiles = yard === null ? [] : tiles.map((t) => this.neighbor(t, yard));
    return ok(
      this.buildStation(tiles, axis, {
        name,
        kind,
        yard: yardTiles,
        townId: town?.id ?? null,
        factoryId: factory?.id ?? null,
        exit: null,
      }),
    );
  }

  /** A station whose outer end is at the map edge, where the line runs off the map in direction `exit`. */
  placeExit(x: number, y: number, exit: Dir, name: string): Result<Station> {
    const axis = axisOf(exit);
    const reason = this.checkStation(x, y, axis);
    if (reason) return fail(reason);
    const tiles = this.stationTiles(x, y, axis)!;
    const outer = exit === E || exit === S ? tiles[tiles.length - 1]! : tiles[0]!;
    if (this.neighbor(outer, exit) >= 0) return fail("An exit must end at the edge of the map");
    return ok(this.buildStation(tiles, axis, { name, kind: "exit", yard: [], townId: null, factoryId: null, exit }));
  }

  private buildStation(
    tiles: number[],
    axis: Axis,
    props: Pick<Station, "name" | "townId" | "factoryId" | "exit" | "kind" | "yard">,
  ): Station {
    const along = axis === "x" ? E : S;
    for (let i = 0; i + 1 < tiles.length; i++) this.connect(tiles[i]!, tiles[i + 1]!, along);
    const station: Station = { id: this.nextStationId++, axis, tiles, stock: 0, ...props };
    for (const tile of tiles) this.stationOf[tile] = station.id;
    for (const tile of station.yard) {
      this.yardOf[tile] = station.id;
      if (this.terrain[tile] === "forest") this.terrain[tile] = "grass";
    }
    this.stations.set(station.id, station);
    this.spend(station.kind === "freight" ? COSTS.freightStation : COSTS.station);
    this.version++;
    return station;
  }

  renameStation(id: number, name: string): Result {
    const station = this.stations.get(id);
    const trimmed = name.trim();
    if (!station) return fail("No such station");
    if (trimmed.length === 0) return fail("Station name cannot be empty");
    station.name = trimmed;
    this.version++;
    return ok(undefined);
  }

  // ---- demolition ----

  /** Removes the station on a tile or its yard (leaving its track), or else the track on it. Demolition is free. */
  bulldoze(x: number, y: number): Result<"station" | "track" | "nothing"> {
    const tile = this.index(x, y);
    if (tile < 0) return ok("nothing");
    const station = this.stations.get(this.stationOf[tile]!) ?? this.stations.get(this.yardOf[tile]!);
    if (station) {
      if (station.exit !== null) return fail(`${station.name} is where the line leaves the map; it cannot be removed`);
      const railway = this.trains.find((t) => t.railway && t.stops.some((s) => s.stationId === station.id));
      if (railway) return fail(`${railway.name} calls at ${station.name}; it cannot be removed`);
      if (station.tiles.some((t) => this.trainOnTile(t))) return fail(`A train is standing in ${station.name}`);
      for (const t of station.tiles) this.stationOf[t] = -1;
      for (const t of station.yard) this.yardOf[t] = -1;
      this.stations.delete(station.id);
      for (const train of this.trains) {
        const target = train.stops[train.stopIndex];
        train.stops = train.stops.filter((s) => s.stationId !== station.id);
        if (target?.stationId === station.id || train.stopIndex >= train.stops.length) {
          train.stopIndex = 0;
          // A train off the map picks its route when it comes back.
          if (train.status !== "away") planRoute(this, train);
        } else {
          train.stopIndex = train.stops.indexOf(target!);
        }
      }
      this.version++;
      return ok("station");
    }
    if (this.track[tile] === 0) return ok("nothing");
    if (this.mainLine.has(tile)) return fail("The main line belongs to the railway; it cannot be removed");
    if (this.trainOnTile(tile)) return fail("A train is on that track");
    for (const d of DIRS) {
      if ((this.track[tile]! & bit(d)) === 0) continue;
      const n = this.neighbor(tile, d);
      if (n >= 0) this.track[n]! &= ~bit(opposite(d));
    }
    this.track[tile] = 0;
    this.version++;
    return ok("track");
  }

  // ---- trains ----

  /** The train on `tile`, if any. Trains off the map are on no tile. */
  trainOnTile(tile: number): Train | undefined {
    return this.trains.find((t) => t.status !== "away" && t.path.some((s) => s.tile === tile));
  }

  occupant(train: Train, tile: number): Train | undefined {
    return this.trains.find((t) => t !== train && t.status !== "away" && t.path.some((s) => s.tile === tile));
  }

  checkTrain(stationId: number, cars: number, kind: TrainKind): string | null {
    const station = this.stations.get(stationId);
    if (!station) return "No such station";
    if (this.onMainLine(station)) return `${station.name} ${MAIN_LINE_STOP}`;
    if (station.kind !== kind) {
      return `${kind === "freight" ? "Freight" : "Passenger"} trains can only be placed at ${kind} stations`;
    }
    if (!Number.isInteger(cars) || cars < 1 || cars > MAX_CARS) return `Trains have 1–${MAX_CARS} cars`;
    if (station.tiles.some((t) => this.trainOnTile(t))) return `${station.name} already has a train in it`;
    return this.unaffordable(trainCost(cars));
  }

  addTrain(stationId: number, cars: number, kind: TrainKind = "passenger"): Result<Train> {
    const reason = this.checkTrain(stationId, cars, kind);
    if (reason) return fail(reason);
    const id = this.nextTrainId;
    const train = this.placeTrain(this.stations.get(stationId)!, cars, kind, TRAIN_COLORS[(id - 1) % TRAIN_COLORS.length]!);
    this.spend(trainCost(cars));
    return ok(train);
  }

  /**
   * The railway's own freight train: free, and the player can neither sell it nor change its
   * timetable. Generated maps add one to run the main line.
   */
  addRailwayTrain(stationId: number, cars: number, name: string, stops: readonly StopInput[]): Result<Train> {
    const station = this.stations.get(stationId);
    if (!station) return fail("No such station");
    if (station.tiles.some((t) => this.trainOnTile(t))) return fail(`${station.name} already has a train in it`);
    const train = this.placeTrain(station, cars, "freight", RAILWAY_COLOR);
    train.name = name;
    const timetable = this.applyTimetable(train, stops);
    if (!timetable.ok) {
      this.trains.pop();
      return timetable;
    }
    train.railway = true;
    return ok(train);
  }

  private placeTrain(station: Station, cars: number, kind: TrainKind, color: number): Train {
    const train = createTrainAt(this.nextTrainId++, color, cars, kind, station.tiles, station.axis === "x" ? E : S);
    // A train starts out as having last called where it was placed.
    train.lastTownId = station.townId;
    this.trains.push(train);
    this.version++;
    return train;
  }

  /** Removes a train, refunding part of its price. */
  removeTrain(id: number): Result<number> {
    const i = this.trains.findIndex((t) => t.id === id);
    if (i < 0) return fail("No such train");
    if (this.trains[i]!.railway) return fail(`${this.trains[i]!.name} belongs to the railway`);
    const [train] = this.trains.splice(i, 1);
    const refund = this.money === null ? 0 : trainRefund(train!.cars);
    this.spend(-refund);
    this.version++;
    return ok(refund);
  }

  /** Replaces a train's timetable and sends it towards the first stop. */
  setTimetable(trainId: number, stops: readonly StopInput[]): Result {
    const train = this.trains.find((t) => t.id === trainId);
    if (!train) return fail("No such train");
    if (train.railway) return fail(`${train.name} belongs to the railway; its timetable cannot be changed`);
    for (const stop of stops) {
      const station = this.stations.get(stop.stationId);
      if (station && this.onMainLine(station)) return fail(`${station.name} ${MAIN_LINE_STOP}`);
    }
    return this.applyTimetable(train, stops);
  }

  /** Whether a station stands on the main line: the railway's depot and the exits at its ends. */
  onMainLine(station: Station): boolean {
    return station.tiles.some((t) => this.mainLine.has(t));
  }

  /**
   * Trains of the player's that the main line can no longer take: any standing on it or off the map
   * at one of its ends are sold, at the usual refund, and stops at stations on it come off every
   * timetable. Only games saved before the main line became the railway's alone have any.
   * Returns the names of the trains sold.
   */
  clearMainLine(): string[] {
    const sold: string[] = [];
    for (const train of [...this.trains]) {
      if (train.railway) continue;
      if (train.status === "away" || train.path.some((s) => this.mainLine.has(s.tile) && this.track[s.tile] !== 0b1111)) {
        sold.push(train.name);
        this.removeTrain(train.id);
        continue;
      }
      const stops = train.stops.filter((s) => !this.onMainLine(this.stations.get(s.stationId)!));
      if (stops.length !== train.stops.length) this.applyTimetable(train, stops);
    }
    return sold;
  }

  private applyTimetable(train: Train, stops: readonly StopInput[]): Result {
    for (const stop of stops) {
      const station = this.stations.get(stop.stationId);
      if (!station) return fail("Timetable names a station that no longer exists");
      if (station.kind !== "exit" && station.kind !== train.kind) {
        return fail(
          train.kind === "freight"
            ? `Freight trains stop only at freight stations; ${station.name} is a passenger station`
            : `Passenger trains stop only at passenger stations; ${station.name} is a freight station`,
        );
      }
      if (!Number.isFinite(stop.dwell) || stop.dwell < 0) return fail("Dwell time must be zero or more minutes");
      if (stop.departures.some((d) => !Number.isInteger(d) || d < 0 || d >= MINUTES_PER_DAY)) {
        return fail("Departure times must be within the day");
      }
      const freight = stop.freight ?? "none";
      if (train.kind !== "freight" && freight !== "none") return fail("Only freight trains carry materials");
      if (station.exit !== null && freight !== "none") {
        return fail(`Trains fill up off the map at ${station.name}; it takes no Load or Unload`);
      }
    }
    train.stops = stops.map((s) => ({
      stationId: s.stationId,
      dwell: s.dwell,
      departures: [...new Set(s.departures)].sort((a, b) => a - b),
      freight: s.freight ?? "none",
    }));
    train.stopIndex = 0;
    // A train off the map picks its route when it comes back.
    if (train.status !== "away") planRoute(this, train);
    this.version++;
    return ok(undefined);
  }

  // ---- goal and exits ----

  /**
   * Berthing at an exit sends the train off the map. Otherwise this is about the goal: a town is
   * connected once a train runs between it and a different town, so arriving at a town's station
   * having last called at another town connects both.
   */
  onArrive(train: Train, stationId: number): void {
    const station = this.stations.get(stationId);
    if (station?.exit != null) {
      train.status = "away";
      train.departAt = this.time + OFF_MAP_MINUTES;
      return;
    }
    // The railway's train is not the player's, so its runs connect nothing.
    const townId = train.railway ? null : (station?.townId ?? null);
    if (townId === null) return;
    const from = train.lastTownId;
    train.lastTownId = townId;
    if (from === null || from === townId) return;
    this.markConnected(from);
    this.markConnected(townId);
  }

  private markConnected(townId: number): void {
    const goal = this.goal;
    if (!goal || goal.status !== "playing" || goal.connected.includes(townId)) return;
    goal.connected = [...goal.connected, townId].sort((a, b) => a - b);
    if (goal.connected.length === this.towns.length) {
      goal.status = "won";
      goal.endedAt = this.time;
    }
    this.version++;
  }

  /** Game time at which the goal is lost if not yet met. */
  get deadline(): number | null {
    return this.goal ? this.goal.deadlineDay * MINUTES_PER_DAY : null;
  }

  /** Advances the simulation by `dt` game minutes. */
  step(dt: number): void {
    const before = this.time;
    this.time += dt;
    for (let hour = Math.floor(before / 60) + 1; hour <= Math.floor(this.time / 60); hour++) this.produce();
    for (let q = Math.floor(before / BUILD_INTERVAL) + 1; q <= Math.floor(this.time / BUILD_INTERVAL); q++) {
      this.growTowns();
    }
    this.bringBackTrains();
    // Before trains move, so a train that arrived last step works its stop even if it leaves this step.
    this.handleFreight();
    this.transferFromDepots();
    for (const train of this.trains) stepTrain(this, train, dt);
    const goal = this.goal;
    if (goal?.status === "playing" && this.time >= this.deadline!) {
      goal.status = "lost";
      goal.endedAt = this.time;
      this.version++;
    }
  }

  /**
   * Trains whose time off the map is up come back onto the platform they left from, freight trains
   * fully loaded, once no other train is standing there.
   */
  private bringBackTrains(): void {
    for (const train of this.trains) {
      if (train.status !== "away" || this.time < train.departAt) continue;
      if (train.path.some((s) => this.occupant(train, s.tile))) continue;
      train.cargo = cargoCapacity(train);
      const stop = train.stops[train.stopIndex];
      if (stop && stop.stationId === this.stationOf[train.path[0]!.tile]) {
        // The trip off the map stands in for the dwell; scheduled departures still apply.
        train.status = "dwelling";
        train.departAt = nextDeparture(this.time, stop.departures);
      } else {
        // The timetable changed while it was away.
        planRoute(this, train);
      }
    }
  }

  // ---- freight ----

  /**
   * One hour of factory output. It goes into the yards of the stations collecting from the factory,
   * lowest id first; whatever does not fit is lost.
   */
  private produce(): void {
    for (const factory of this.factories) {
      let output = FACTORY_OUTPUT;
      for (const station of this.stations.values()) {
        if (output === 0) break;
        if (station.factoryId !== factory.id) continue;
        const added = Math.min(output, STOCKPILE_CAPACITY - station.stock);
        station.stock += added;
        output -= added;
      }
    }
  }

  /** Freight trains standing at a stop load from, or unload into, its yard as far as room allows. */
  private handleFreight(): void {
    for (const train of this.trains) {
      if (train.kind !== "freight" || train.status !== "dwelling") continue;
      const stop = train.stops[train.stopIndex];
      const station = stop ? this.stations.get(stop.stationId) : undefined;
      if (!stop || !station) continue;
      if (stop.freight === "load") {
        const moved = Math.min(station.stock, cargoCapacity(train) - train.cargo);
        station.stock -= moved;
        train.cargo += moved;
      } else if (stop.freight === "unload") {
        const moved = Math.min(train.cargo, STOCKPILE_CAPACITY - station.stock);
        train.cargo -= moved;
        station.stock += moved;
      }
    }
  }

  // ---- town growth ----

  /**
   * One building job per town, paid for with the materials in the yards of the freight stations
   * serving it: the cheapest-scoring new house or extra storey the stock covers, nearest the centre first.
   */
  private growTowns(): void {
    for (const town of this.towns) {
      const suppliers = [...this.stations.values()].filter((s) => s.kind === "freight" && s.townId === town.id);
      const budget = suppliers.reduce((sum, s) => sum + s.stock, 0);
      if (budget === 0) continue;
      const job = this.nextBuildingJob(town, budget);
      if (!job) continue;
      let owed = job.cost;
      for (const s of suppliers) {
        const taken = Math.min(owed, s.stock);
        s.stock -= taken;
        owed -= taken;
      }
      this.buildJob(town, job);
    }
  }

  /**
   * Builds `jobs` of a town's next building jobs straight away, without materials: for maps that
   * start with towns already grown. Stops early, returning how many it built, once the town is full.
   */
  developTown(town: Town, jobs: number): number {
    for (let done = 0; done < jobs; done++) {
      const job = this.nextBuildingJob(town, Infinity);
      if (!job) return done;
      this.buildJob(town, job);
    }
    return jobs;
  }

  /**
   * The building job a town takes next with `budget` tonnes to spend: the lowest-scoring of a new
   * house beside its others and a storey on one of its buildings, so it fills in near the centre
   * before building up.
   */
  private nextBuildingJob(town: Town, budget: number): { tile: number; cost: number; raise: boolean } | null {
    let best: { tile: number; cost: number; score: number; raise: boolean } | null = null;
    for (let y = town.y - GROWTH_RADIUS; y <= town.y + GROWTH_RADIUS; y++) {
      for (let x = town.x - GROWTH_RADIUS; x <= town.x + GROWTH_RADIUS; x++) {
        const t = this.index(x, y);
        if (t < 0) continue;
        const dist = Math.max(Math.abs(x - town.x), Math.abs(y - town.y));
        let job: { cost: number; score: number; raise: boolean } | null = null;
        if (this.buildingOf[t] === town.id) {
          const level = this.buildingLevel[t]!;
          if (level < maxLevelAt(dist)) job = { cost: STOREY_COST * (level + 1), score: dist * 2 + level * 3, raise: true };
        } else if (this.isOpen(t) && this.besideTown(x, y, town.id)) {
          job = { cost: STOREY_COST, score: dist * 2, raise: false };
        }
        if (job && job.cost <= budget && (!best || job.score < best.score)) best = { tile: t, ...job };
      }
    }
    return best;
  }

  private buildJob(town: Town, job: { tile: number; raise: boolean }): void {
    if (job.raise) {
      this.buildingLevel[job.tile]!++;
    } else {
      this.buildingOf[job.tile] = town.id;
      this.buildingLevel[job.tile] = 1;
      town.buildings.push(job.tile);
      if (this.terrain[job.tile] === "forest") this.terrain[job.tile] = "grass";
    }
    this.buildingsVersion++;
  }

  /** Whether a town could put a new house on `tile`: dry land with nothing built on it. */
  private isOpen(tile: number): boolean {
    return (
      this.terrain[tile] !== "water" &&
      this.track[tile] === 0 &&
      this.stationOf[tile] === -1 &&
      this.yardOf[tile] === -1 &&
      this.buildingOf[tile] === -1 &&
      this.factoryOf[tile] === -1
    );
  }

  /** Whether any of the 8 tiles around (x, y) has one of town `townId`'s buildings. */
  private besideTown(x: number, y: number, townId: number): boolean {
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (ox === 0 && oy === 0) continue;
        const n = this.index(x + ox, y + oy);
        if (n >= 0 && this.buildingOf[n] === townId) return true;
      }
    }
    return false;
  }
}

export function axisOf(d: Dir): Axis {
  return d === E || d === opposite(E) ? "x" : "y";
}
