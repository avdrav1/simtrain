import { type Dir, DIRS, E, S, bit, dirBetween, dx, dy, edgesOf, opposite } from "./dir";
import type { Terrain } from "./terrain";
import { MINUTES_PER_DAY } from "./time";
import {
  MAX_CARS,
  type Stop,
  type Train,
  type TrainWorld,
  createTrainAt,
  planRoute,
  stepTrain,
} from "./train";

export type Result<T = void> = { ok: true; value: T } | { ok: false; reason: string };

export type Axis = "x" | "y";

/** Platform length in tiles. */
export const STATION_LENGTH = 3;

export interface Station {
  id: number;
  name: string;
  axis: Axis;
  /** Platform tiles ordered west→east (axis x) or north→south (axis y). */
  tiles: number[];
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
  readonly stations = new Map<number, Station>();
  readonly trains: Train[] = [];
  time = 6 * 60;
  /** Bumped on every change to terrain, track, stations or trains, so views know to redraw. */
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
  }

  index(x: number, y: number): number {
    return x >= 0 && y >= 0 && x < this.width && y < this.height ? y * this.width + x : -1;
  }

  neighbor(tile: number, d: Dir): number {
    return this.index((tile % this.width) + dx(d), Math.floor(tile / this.width) + dy(d));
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

  /** Why the track along `path` cannot be laid, or null if it can. */
  checkTrack(path: ReadonlyArray<readonly [number, number]>): string | null {
    if (path.length < 2) return "Drag across at least two tiles to lay track";
    for (let i = 0; i < path.length; i++) {
      const [x, y] = path[i]!;
      const tile = this.index(x, y);
      if (tile < 0) return "Track must stay on the map";
      if (this.terrain[tile] === "water") return "Cannot lay track on water";
      const station = this.stations.get(this.stationOf[tile]!);
      if (!station) continue;
      for (const j of [i - 1, i + 1]) {
        const other = path[j];
        if (!other) continue;
        const d = dirBetween(x, y, other[0], other[1])!;
        if (axisOf(d) !== station.axis) return `Track cannot branch off inside ${station.name}`;
      }
    }
    return null;
  }

  layTrack(path: ReadonlyArray<readonly [number, number]>): Result<number> {
    const reason = this.checkTrack(path);
    if (reason) return fail(reason);
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, ay] = path[i]!;
      const [bx, by] = path[i + 1]!;
      this.connect(this.index(ax, ay), this.index(bx, by), dirBetween(ax, ay, bx, by)!);
    }
    this.version++;
    return ok(path.length);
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
      if (this.stationOf[tile] !== -1) return "Overlaps another station";
      if (edgesOf(this.track[tile]!).some((d) => axisOf(d) !== axis)) {
        return "Platform must run along the existing track";
      }
    }
    return null;
  }

  placeStation(x: number, y: number, axis: Axis): Result<Station> {
    const reason = this.checkStation(x, y, axis);
    if (reason) return fail(reason);
    const tiles = this.stationTiles(x, y, axis)!;
    const along = axis === "x" ? E : S;
    for (let i = 0; i + 1 < tiles.length; i++) this.connect(tiles[i]!, tiles[i + 1]!, along);
    const station: Station = { id: this.nextStationId++, name: "", axis, tiles };
    station.name = `Station ${station.id}`;
    for (const tile of tiles) this.stationOf[tile] = station.id;
    this.stations.set(station.id, station);
    this.version++;
    return ok(station);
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

  /** Removes the station on a tile (leaving its track), or else the track on it. */
  bulldoze(x: number, y: number): Result<"station" | "track" | "nothing"> {
    const tile = this.index(x, y);
    if (tile < 0) return ok("nothing");
    const station = this.stations.get(this.stationOf[tile]!);
    if (station) {
      if (station.tiles.some((t) => this.trainOnTile(t))) return fail(`A train is standing in ${station.name}`);
      for (const t of station.tiles) this.stationOf[t] = -1;
      this.stations.delete(station.id);
      for (const train of this.trains) {
        const target = train.stops[train.stopIndex];
        train.stops = train.stops.filter((s) => s.stationId !== station.id);
        if (target?.stationId === station.id || train.stopIndex >= train.stops.length) {
          train.stopIndex = 0;
          planRoute(this, train);
        } else {
          train.stopIndex = train.stops.indexOf(target!);
        }
      }
      this.version++;
      return ok("station");
    }
    if (this.track[tile] === 0) return ok("nothing");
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

  trainOnTile(tile: number): Train | undefined {
    return this.trains.find((t) => t.path.some((s) => s.tile === tile));
  }

  occupant(train: Train, tile: number): Train | undefined {
    return this.trains.find((t) => t !== train && t.path.some((s) => s.tile === tile));
  }

  addTrain(stationId: number, cars: number): Result<Train> {
    const station = this.stations.get(stationId);
    if (!station) return fail("No such station");
    if (!Number.isInteger(cars) || cars < 1 || cars > MAX_CARS) return fail(`Trains have 1–${MAX_CARS} cars`);
    if (station.tiles.some((t) => this.trainOnTile(t))) return fail(`${station.name} already has a train in it`);
    const id = this.nextTrainId++;
    const color = TRAIN_COLORS[(id - 1) % TRAIN_COLORS.length]!;
    const train = createTrainAt(id, color, cars, station.tiles, station.axis === "x" ? E : S);
    this.trains.push(train);
    this.version++;
    return ok(train);
  }

  removeTrain(id: number): Result {
    const i = this.trains.findIndex((t) => t.id === id);
    if (i < 0) return fail("No such train");
    this.trains.splice(i, 1);
    this.version++;
    return ok(undefined);
  }

  /** Replaces a train's timetable and sends it towards the first stop. */
  setTimetable(trainId: number, stops: Stop[]): Result {
    const train = this.trains.find((t) => t.id === trainId);
    if (!train) return fail("No such train");
    for (const stop of stops) {
      if (!this.stations.has(stop.stationId)) return fail("Timetable names a station that no longer exists");
      if (!Number.isFinite(stop.dwell) || stop.dwell < 0) return fail("Dwell time must be zero or more minutes");
      if (stop.departures.some((d) => !Number.isInteger(d) || d < 0 || d >= MINUTES_PER_DAY)) {
        return fail("Departure times must be within the day");
      }
    }
    train.stops = stops.map((s) => ({ ...s, departures: [...new Set(s.departures)].sort((a, b) => a - b) }));
    train.stopIndex = 0;
    planRoute(this, train);
    this.version++;
    return ok(undefined);
  }

  /** Advances the simulation by `dt` game minutes. */
  step(dt: number): void {
    this.time += dt;
    for (const train of this.trains) stepTrain(this, train, dt);
  }
}

export function axisOf(d: Dir): Axis {
  return d === E || d === opposite(E) ? "x" : "y";
}
