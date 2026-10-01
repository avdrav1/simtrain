import { type Dir, DIRS, E, S, bit, dirBetween, dx, dy, edgesOf, opposite } from "./dir";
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

export type Result<T = void> = { ok: true; value: T } | { ok: false; reason: string };

export type Axis = "x" | "y";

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
  axis: Axis;
  /** Platform tiles ordered west→east (axis x) or north→south (axis y). */
  tiles: number[];
  /** Town this station serves, fixed when it is built. */
  townId: number | null;
  /** Factory whose output this station collects, fixed when it is built. */
  factoryId: number | null;
  /** Tonnes of materials in the station's yard, at most STOCKPILE_CAPACITY. */
  stock: number;
  /**
   * Set on the stations where a line runs off the map: the direction it leaves by. Trains that
   * berth here leave the map and come back OFF_MAP_MINUTES later, freight trains fully loaded.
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
  /** Tiles covered by houses; track cannot be laid over them. */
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

  private buildingReason(tile: number): string | null {
    const townId = this.buildingOf[tile]!;
    if (townId >= 0) return `Cannot build over houses in ${this.towns.find((t) => t.id === townId)?.name ?? "town"}`;
    const factoryId = this.factoryOf[tile]!;
    if (factoryId >= 0) return `Cannot build over ${this.factories.find((f) => f.id === factoryId)?.name ?? "a factory"}`;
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

  checkStation(x: number, y: number, axis: Axis): string | null {
    const tiles = this.stationTiles(x, y, axis);
    if (!tiles) return "Station must fit on the map";
    for (const tile of tiles) {
      if (this.terrain[tile] === "water") return "Cannot build a station on water";
      const houses = this.buildingReason(tile);
      if (houses) return houses;
      if (this.stationOf[tile] !== -1) return "Overlaps another station";
      if (edgesOf(this.track[tile]!).some((d) => axisOf(d) !== axis)) {
        return "Platform must run along the existing track";
      }
    }
    return this.unaffordable(COSTS.station);
  }

  placeStation(x: number, y: number, axis: Axis): Result<Station> {
    const reason = this.checkStation(x, y, axis);
    if (reason) return fail(reason);
    const tiles = this.stationTiles(x, y, axis)!;
    const town = this.townNear(tiles);
    const factory = this.factoryNear(tiles);
    // Named after the town it serves, else the factory it collects from; later ones get a number.
    const namesake = town?.name ?? factory?.name;
    const earlier = [...this.stations.values()].filter((s) =>
      town ? s.townId === town.id : factory !== undefined && s.townId === null && s.factoryId === factory.id,
    ).length;
    const name =
      namesake === undefined ? `Station ${this.nextStationId}` : earlier === 0 ? namesake : `${namesake} ${earlier + 1}`;
    return ok(this.buildStation(tiles, axis, { name, townId: town?.id ?? null, factoryId: factory?.id ?? null, exit: null }));
  }

  /** A station whose outer end is at the map edge, where the line runs off the map in direction `exit`. */
  placeExit(x: number, y: number, exit: Dir, name: string): Result<Station> {
    const axis = axisOf(exit);
    const reason = this.checkStation(x, y, axis);
    if (reason) return fail(reason);
    const tiles = this.stationTiles(x, y, axis)!;
    const outer = exit === E || exit === S ? tiles[tiles.length - 1]! : tiles[0]!;
    if (this.neighbor(outer, exit) >= 0) return fail("An exit must end at the edge of the map");
    return ok(this.buildStation(tiles, axis, { name, townId: null, factoryId: null, exit }));
  }

  private buildStation(tiles: number[], axis: Axis, props: Pick<Station, "name" | "townId" | "factoryId" | "exit">): Station {
    const along = axis === "x" ? E : S;
    for (let i = 0; i + 1 < tiles.length; i++) this.connect(tiles[i]!, tiles[i + 1]!, along);
    const station: Station = { id: this.nextStationId++, axis, tiles, stock: 0, ...props };
    for (const tile of tiles) this.stationOf[tile] = station.id;
    this.stations.set(station.id, station);
    this.spend(COSTS.station);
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

  /** Removes the station on a tile (leaving its track), or else the track on it. Demolition is free. */
  bulldoze(x: number, y: number): Result<"station" | "track" | "nothing"> {
    const tile = this.index(x, y);
    if (tile < 0) return ok("nothing");
    const station = this.stations.get(this.stationOf[tile]!);
    if (station) {
      if (station.exit !== null) return fail(`${station.name} is where the line leaves the map; it cannot be removed`);
      const railway = this.trains.find((t) => t.railway && t.stops.some((s) => s.stationId === station.id));
      if (railway) return fail(`${railway.name} calls at ${station.name}; it cannot be removed`);
      if (station.tiles.some((t) => this.trainOnTile(t))) return fail(`A train is standing in ${station.name}`);
      for (const t of station.tiles) this.stationOf[t] = -1;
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

  checkTrain(stationId: number, cars: number): string | null {
    const station = this.stations.get(stationId);
    if (!station) return "No such station";
    if (!Number.isInteger(cars) || cars < 1 || cars > MAX_CARS) return `Trains have 1–${MAX_CARS} cars`;
    if (station.tiles.some((t) => this.trainOnTile(t))) return `${station.name} already has a train in it`;
    return this.unaffordable(trainCost(cars));
  }

  addTrain(stationId: number, cars: number, kind: TrainKind = "passenger"): Result<Train> {
    const reason = this.checkTrain(stationId, cars);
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
    const timetable = this.setTimetable(train.id, stops);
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
      if (!station) return fail("Timetable names a station that no longer exists");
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
    this.bringBackTrains();
    // Before trains move, so a train that arrived last step works its stop even if it leaves this step.
    this.handleFreight();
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
}

export function axisOf(d: Dir): Axis {
  return d === E || d === opposite(E) ? "x" : "y";
}
