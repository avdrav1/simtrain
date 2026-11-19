import { type Dir, opposite } from "./dir";
import { type TrainDay, type TrainYear, emptyTrainDay, emptyTrainYear } from "./economy";
import { MODELS, type ModelId } from "./models";
import { type RouteStep, type Seg, type TrackView, findRoute, flip, isBerth, segIsValid } from "./route";
import { nextDeparture } from "./time";
import type { Cargo } from "./industry";
import type { Engine } from "./engines";

/** Length of one car, in tiles. Stations are 3 tiles, so a 3-car train exactly fills a platform. */
export const CAR_LENGTH = 1;
export const MAX_CARS = 3;
/** Tonnes of materials one freight car holds. */
/** Tonnes in each wagon of a Hauler, the first freight train; other models differ (see models.ts). */
export const WAGON_CAPACITY = MODELS.american_freight.perCar;
/** Cruising speed of a Local or Hauler in tiles per game minute; other models differ (see models.ts). */
export const TRAIN_SPEED = MODELS.american.speed;
/** How long a train that found no route waits before searching again. */
const ROUTE_RETRY_MINUTES = 1;

/** Passenger trains carry nothing yet; freight trains carry materials between station stockpiles. */
export type TrainKind = "passenger" | "freight";

/** What a freight train does with materials while it stands at a stop. */
export type FreightAction = "none" | "load" | "unload";

export interface Stop {
  stationId: number;
  /** Minimum minutes at the platform. */
  dwell: number;
  /** Minutes-of-day the train may leave, sorted. Empty: leave once the dwell is over. */
  departures: number[];
  /** Always "none" for passenger trains. */
  freight: FreightAction;
}

/** "away": off the map after berthing at a map-edge exit; the World brings it back. */
export type TrainStatus = "idle" | "running" | "dwelling" | "blocked" | "noRoute" | "away";

export interface Train {
  id: number;
  name: string;
  color: number;
  cars: number;
  kind: TrainKind;
  /** Tonnes aboard; always 0 for passenger trains. */
  cargo: number;
  /** What it is carrying, one cargo at a time; null while empty. */
  cargoKind: Cargo | null;
  /** The station the load aboard was last topped up at, for freight pay by distance; null while empty or unknown. */
  cargoFrom: number | null;
  /** What kind of train it is to run: speed, size of its cars and its costs (see models.ts). */
  model: ModelId;
  /** Riders aboard, by the station they boarded at; always empty on freight trains. */
  passengers: RiderGroup[];
  /** What it has done today and did yesterday, for the Lines report. */
  stats: { today: TrainDay; yesterday: TrainDay };
  /** The year so far, added up at each midnight, for the annual report. */
  year: TrainYear;
  /** Riders carried since it was bought. */
  carried: number;
  /** Segments under the train, head first. Covers exactly the train's length. */
  path: Seg[];
  /** Head position along path[0], 0 = entry edge, 1 = exit edge. */
  progress: number;
  stops: Stop[];
  /** Stop being travelled to, or dwelt at. */
  stopIndex: number;
  status: TrainStatus;
  /** Steps still to take before berthing at the current stop. */
  route: RouteStep[];
  /** While dwelling, when it may leave; while away, when it may come back onto the map. */
  departAt: number;
  retryAt: number;
  /** Train occupying the tile this one is waiting to enter, while status is "blocked". */
  blockedBy: number | null;
  /** Town of the last town station this train called at (or was placed in). */
  lastTownId: number | null;
  /** Run by the railway, not the player: it cannot be sold and its timetable cannot be changed. */
  railway: boolean;
  /** When it was built or last overhauled: how worn it is (see wear.ts). */
  builtAt: number;
  /** While broken down, when it can move again. */
  brokenUntil: number | null;
  /** The engine at its head: number, name and miles (see engines.ts). Flavour only. */
  engine: Engine;
  /**
   * What it has made and cost since it was bought, for paying for its train (see World.checkPaidOff);
   * null for the railway's trains and trains from games saved before this was kept: not tracked.
   */
  life: LineLife | null;
}

/** A line's money since its train was bought: earned and running are added up at each midnight, as `year` is. */
export interface LineLife {
  earned: number;
  running: number;
  /** What its train has cost: its price, model changes and overhauls. */
  invested: number;
  /** When it had earned back what its train cost; null until then. */
  paidAt: number | null;
}

/** What a line has made, less its running, since its train was bought: the closed days plus today so far. */
export function lineNet(train: Pick<Train, "life" | "stats">): number {
  const life = train.life;
  if (!life) return 0;
  return life.earned + train.stats.today.earned - life.running - train.stats.today.running;
}

/** Riders who boarded together at station `from`, bound for town `to` (null: any other town, from older saves). */
export interface RiderGroup {
  count: number;
  from: number;
  to: number | null;
  /** The station they change trains at, or null once they are on the train to their town. */
  via: number | null;
}

/** What train stepping needs from the world beyond track topology. */
export interface TrainWorld extends TrackView {
  readonly time: number;
  /** What trains' speeds are multiplied by for the technology of the day. */
  speedFactor(): number;
  /** What `train`'s speed is multiplied by while its head is on `tile`: below 1 up a hill. */
  gradeFactor(train: Train, tile: number): number;
  /** Another train on `tile`, if any. */
  occupant(train: Train, tile: number): Train | undefined;
  /** Called each time a train berths at a timetabled stop; may send it off the map. */
  onArrive(train: Train, stationId: number): void;
  /**
   * Another train in the stretch of track guarded by a signal one or two steps along `route`,
   * which this one must wait for. Looking two steps ahead stops a train before a junction just
   * short of a signal, where it can still take the other side of a passing loop. Undefined when
   * the way is clear.
   */
  signalHold(train: Train, route: readonly RouteStep[]): { by: Train; block: number } | undefined;
  /** Whether `tile` is in signal block `block`. */
  inBlock(tile: number, block: number): boolean;
  /**
   * Single-track working: another train this one must wait for before entering the stretch of
   * single track a step or few along `route` (see World.lineHold). Undefined when the way is clear.
   */
  lineHold(train: Train, route: readonly RouteStep[]): { by: Train; section: number } | undefined;
  /** Whether `tile` is in single-track section `section`. */
  inSection(tile: number, section: number): boolean;
  /** The train this one would be held up for before the next stretch of single track were it to take `route`, without letting it in. */
  wouldHold(train: Train, route: readonly RouteStep[]): Train | undefined;
  /**
   * Another train standing on, or running through, the platform of `stationId` that this one is about
   * to run onto at `tile` to stop there: it waits short of the platform until that train is off it.
   */
  platformHold(train: Train, tile: number, stationId: number): Train | undefined;
}

/** A held-up train looks for a way round this often, in game minutes. */
const REROUTE_EVERY = 1;
/** How many steps longer than the way it was taking a way round may be: the other side of a passing loop, not the long way round the network. */
const REROUTE_SLACK = 6;

const EPS = 1e-9;

function trainLength(train: Train): number {
  return train.cars * CAR_LENGTH;
}

/** The segments under the train, head first: its path without the one it has just left behind. */
export function trainBody(train: Train): Seg[] {
  return train.path.slice(0, Math.ceil(trainLength(train) - EPS));
}

/** Tonnes of materials the train can hold, with each car carrying `factor` times its model's tonnes (whole tonnes). */
export function cargoCapacity(train: Pick<Train, "kind" | "cars" | "model">, factor = 1): number {
  return train.kind === "freight" ? train.cars * Math.floor(MODELS[train.model].perCar * factor) : 0;
}

/** How many segments the train covers: those under it from the head back to the one its tail is in. */
function segmentsUnder(train: Train): number {
  return Math.max(0, Math.ceil(trainLength(train) - train.progress - EPS)) + 1;
}

/** Drops segments the train has fully passed. */
function trimPath(train: Train): void {
  const needed = segmentsUnder(train);
  if (train.path.length > needed) train.path.length = needed;
}

/**
 * Turns the train around in place: the tail becomes the head. Tail sits in path[k] at
 * `progress + k - length` from that segment's entry, so the new head is at one minus that.
 * A train whose head has just reached the end of its tile still holds the segment its tail has
 * left (the path is only trimmed as the head enters a tile), so that is dropped first. Kept, the
 * turned train would start a tile back from where its tail stood and run that tile twice, since
 * its route on was planned from where it really stands.
 */
export function reversed(train: Train): { path: Seg[]; progress: number } {
  const length = trainLength(train);
  const under = train.path.slice(0, segmentsUnder(train));
  const k = under.length - 1;
  const tailProgress = Math.min(1, Math.max(0, train.progress + k - length));
  return { path: under.map(flip).reverse(), progress: 1 - tailProgress };
}

/** Grid-space point along a segment: a quadratic curve from entry edge through tile centre to exit edge. */
export function segPoint(width: number, seg: Seg, t: number): { x: number; y: number } {
  const cx = (seg.tile % width) + 0.5;
  const cy = Math.floor(seg.tile / width) + 0.5;
  const edge = (d: Dir) => ({ x: cx + [0, 0.5, 0, -0.5][d]!, y: cy + [-0.5, 0, 0.5, 0][d]! });
  const a = edge(seg.entry);
  const b = edge(seg.exit);
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * cx + t * t * b.x,
    y: u * u * a.y + 2 * u * t * cy + t * t * b.y,
  };
}

/** Grid-space point `distance` tiles behind the head, along the track. */
export function pointBehindHead(width: number, train: Train, distance: number): { x: number; y: number } {
  if (distance <= train.progress) return segPoint(width, train.path[0]!, train.progress - distance);
  const last = train.path.length - 1;
  const i = Math.min(last, Math.ceil(distance - train.progress - EPS));
  const t = Math.max(0, train.progress + i - distance);
  return segPoint(width, train.path[i]!, t);
}

function currentStop(train: Train): Stop | undefined {
  return train.stops[train.stopIndex];
}

function arrive(world: TrainWorld, train: Train, stop: Stop): void {
  train.status = "dwelling";
  train.route = [];
  train.departAt = nextDeparture(world.time + stop.dwell, stop.departures);
  world.onArrive(train, stop.stationId);
}

function failRoute(world: TrainWorld, train: Train): void {
  train.status = "noRoute";
  train.route = [];
  train.retryAt = world.time + ROUTE_RETRY_MINUTES;
}

/**
 * Chooses a route to the current stop. A train at rest may change ends straight away; one in motion
 * must first reach the end of its tile. En-route reversals happen only at platforms and buffer stops.
 */
export function planRoute(world: TrainWorld, train: Train): void {
  const stop = currentStop(train);
  if (!stop) {
    train.status = "idle";
    train.route = [];
    return;
  }
  const moving = train.progress < 1 - EPS;
  const route = findRoute(world, trainBody(train), stop.stationId, !moving, train.railway);
  if (route === null) {
    if (moving) {
      // Nothing ahead leads there: run to the end of this tile and plan again from rest, where
      // turning back is allowed. Failing here would strand the train mid-tile.
      train.route = [];
      train.status = "running";
      return;
    }
    failRoute(world, train);
    return;
  }
  train.route = route;
  if (route.length === 0 && !moving) {
    arrive(world, train, stop);
  } else {
    train.status = "running";
  }
}

function move(world: TrainWorld, train: Train, dt: number): void {
  // Spends time rather than distance: the speed is worked out afresh for each tile the head is on.
  let time = dt;
  while (time > EPS) {
    const rate = MODELS[train.model].speed * world.speedFactor() * world.gradeFactor(train, train.path[0]!.tile);
    const room = 1 - train.progress;
    if (time * rate < room) {
      train.progress += time * rate;
      train.engine.miles += time * rate;
      return;
    }
    time -= room / rate;
    train.progress = 1;
    train.engine.miles += room;

    const stop = currentStop(train);
    if (!stop) {
      train.status = "idle";
      return;
    }
    if (train.route.length === 0) {
      if (isBerth(world, train.path[0]!, stop.stationId)) {
        arrive(world, train, stop);
      } else {
        planRoute(world, train);
      }
      return;
    }
    const step = train.route[0]!;
    if (step === "reverse") {
      const turned = reversed(train);
      train.path = turned.path;
      train.progress = turned.progress;
      trimPath(train);
      train.route.shift();
      continue;
    }
    // Track ahead may have been bulldozed since the route was planned.
    if (!segIsValid(world, step)) {
      planRoute(world, train);
      if (train.status !== "running") return;
      continue;
    }
    const next = step;
    const inTheWay = world.occupant(train, next.tile);
    const hold = inTheWay ? undefined : world.signalHold(train, train.route);
    const line = inTheWay || hold ? undefined : world.lineHold(train, train.route);
    const platform = inTheWay || hold || line ? undefined : world.platformHold(train, next.tile, stop.stationId);
    const occupant = inTheWay ?? hold?.by ?? line?.by ?? platform;
    if (occupant) {
      if (train.status !== "blocked") train.retryAt = world.time + REROUTE_EVERY;
      train.status = "blocked";
      train.blockedBy = occupant.id;
      // Held at a signal or before single track: every so often, look for another way to the stop
      // that keeps clear of the track it is waiting for, such as the free side of a passing loop: one
      // hardly longer, that doesn't run into a train coming the other way. A train held up by another
      // just in front of it waits, as it always has.
      if ((hold || line) && world.time >= train.retryAt) {
        train.retryAt = world.time + REROUTE_EVERY;
        const avoid = hold ? (tile: number) => world.inBlock(tile, hold.block) : (tile: number) => world.inSection(tile, line!.section);
        const around = findRoute(world, trainBody(train), stop.stationId, false, train.railway, avoid);
        const first = around?.[0];
        if (around && first && first !== "reverse" && (first.tile !== next.tile || first.exit !== next.exit) && around.length <= train.route.length + REROUTE_SLACK && !world.wouldHold(train, around)) train.route = around;
      }
      return;
    }
    train.status = "running";
    train.blockedBy = null;
    train.route.shift();
    train.path.unshift(next);
    train.progress = 0;
    trimPath(train);
  }
}

export function stepTrain(world: TrainWorld, train: Train, dt: number): void {
  switch (train.status) {
    case "idle":
    case "away":
      return;
    case "dwelling":
      if (world.time >= train.departAt) {
        train.stopIndex = (train.stopIndex + 1) % train.stops.length;
        planRoute(world, train);
      }
      return;
    case "noRoute":
      if (world.time >= train.retryAt) planRoute(world, train);
      return;
    case "running":
    case "blocked":
      move(world, train, dt);
      return;
  }
}

/** A freshly placed train at rest, head at the end of `tiles` travelling in direction `dir`. */
export function createTrainAt(
  id: number,
  color: number,
  cars: number,
  kind: TrainKind,
  tilesTailToHead: readonly number[],
  dir: Dir,
  model: ModelId,
): Train {
  const path = tilesTailToHead.map((tile) => ({ tile, entry: opposite(dir), exit: dir })).reverse();
  const train: Train = {
    id,
    name: `Train ${id}`,
    color,
    cars,
    kind,
    model,
    cargo: 0,
    cargoKind: null,
    cargoFrom: null,
    passengers: [],
    stats: { today: emptyTrainDay(), yesterday: emptyTrainDay() },
    year: emptyTrainYear(),
    carried: 0,
    path,
    progress: 1,
    stops: [],
    stopIndex: 0,
    status: "idle",
    route: [],
    departAt: 0,
    retryAt: 0,
    blockedBy: null,
    lastTownId: null,
    railway: false,
    builtAt: 0,
    brokenUntil: null,
    // The world issues the real one when it places the train.
    engine: { no: 0, name: "", since: 0, home: null, miles: 0 },
    life: { earned: 0, running: 0, invested: 0, paidAt: null },
  };
  trimPath(train);
  return train;
}

export function occupiedTiles(train: Train): number[] {
  return train.path.map((s) => s.tile);
}
