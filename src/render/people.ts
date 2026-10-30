import { Graphics } from "pixi.js";
import { E, N, S, W, bit } from "../sim/dir";
import { COMMUTE_BACK, COMMUTE_OUT, FACTORY_JOBS } from "../sim/economy";
import { FACTORY_SIZE } from "../sim/industry";
import { minuteOfDay } from "../sim/time";
import type { Station, WaitingGroup, World } from "../sim/world";
import { multiply } from "./daylight";
import { CROWD_ARRIVED, CROWD_CALM, CROWD_LEAVING, CROWD_RESTLESS, MAX_FIGURES, WALK_ZOOM, drawFigure } from "./figures";
import { fromView, project, toView, viewBox, viewTurns } from "./iso";
import { mix } from "./seasons";

/**
 * The people the simulation counts, drawn walking between their town and its platforms.
 *
 * The waiting crowd is worked out afresh every frame from `station.waiting` (nothing is kept), so it
 * is right across pause, load, rotation and any speed: each figure has a fixed slot on the platform,
 * and a group the hour's riders brought (stamped exactly on the hour) walks there from real doors in
 * town over the next minutes of game time. Riders who give up, riders turned away from a full
 * platform and riders getting off a train come from the map's moments and play out on real time,
 * as boarding does (effects.ts). Paths go only over open ground, never through buildings or water;
 * a station that reaches no door has nobody walking. Rendering only: nothing here touches the sim.
 */

/** Walking in from town, in tiles per game minute (1 tile a second at 1×). */
const WALK_PACE = 0.5;
/** Getting off, giving up and turning back, in tiles per real second; riders who gave up trudge slower. */
const STEP_PACE = 0.8;
const TRUDGE_PACE = 0.6;
/**
 * The real-time walks run this many times faster at most when the game is sped up, so at 4× and 8×
 * riders who gave up or got off are gone in a few seconds rather than lingering for game hours
 * among the next crowd; any faster and they would scurry.
 */
const MAX_HURRY = 4;
/** Riders who gave up stand a moment, red, before setting off, a little apart from each other. */
const HESITATE = 300;
/** How far a door may be from the platform's gates, in steps of path; works may be further. */
const HOME_REACH = 10;
const WORKS_REACH = 14;
/** Game minutes a batch of the hour's riders takes to set out: longer at the rush, when it is big. */
const STREAM = 10;
const STREAM_RUSH = 20;
/** Most figures walking in, on all stations together, drawn in one frame: nearest the view's centre first. */
const MAX_STREET = 160;
/** Most getting off, and most giving up or turned away, at once; the oldest go first. */
const MAX_ALIGHTING = 48;
const MAX_LEAVING = 24;
/** Doors kept per station, spread over the reachable ones. */
const MAX_DOORS = 12;
/** A station sends a new knot off its trains at most this often, in real ms, as boarding does. */
const ALIGHT_GAP = 400;
/**
 * The ten columns along a platform in the order they fill, so a thin crowd spreads along the front:
 * chosen so every count up to ten stands as evenly as it can (five figures every other column),
 * not in pairs.
 */
const COLUMN_ORDER = [4, 8, 0, 6, 2, 9, 3, 5, 1, 7];
/** How far across the platform each of the three rows stands, as a share of its width from the back. */
const ROW_ACROSS = [0.82, 0.72, 0.92];
/** Where riders getting off stand once down from the train. */
const ALIGHT_ACROSS = 0.86;

type Use = "home" | "shop" | "work" | "works";
const USE_OF: readonly Use[] = ["home", "shop", "work"];

/** A murmur3-style hash of up to four integers: the render's own randomness, the same every frame. */
export function hash32(a: number, b = 0, c = 0, d = 0): number {
  return mixIn(mixIn(mixIn(mixIn(0x9e3779b9, a), b), c), d) >>> 0;
}

/** One step of the murmur3 finaliser, folding `x` into `h`. */
function mixIn(h: number, x: number): number {
  h = Math.imul(h ^ (x | 0), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return h ^ (h >>> 16);
}

/** A hash as a number from 0 up to 1. */
export function unit(h: number): number {
  return (h >>> 8) / 16777216;
}

function smoothstep(t: number): number {
  const x = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}

/**
 * How many figures each waiting group shows of a crowd of `figures`: its share of the riders, by
 * largest remainder, ties to the older group. Written into `out`, oldest group first.
 */
export function figureShares(groups: readonly Pick<WaitingGroup, "count">[], figures: number, perFigure: number, out: number[] = []): number[] {
  out.length = groups.length;
  let sum = 0;
  for (let k = 0; k < groups.length; k++) {
    out[k] = Math.floor(groups[k]!.count / perFigure);
    sum += out[k]!;
  }
  // More riders than room (riders changing trains are let in over it): the newest show fewer.
  for (let k = groups.length - 1; k >= 0 && sum > figures; k--) {
    const cut = Math.min(out[k]!, sum - figures);
    out[k]! -= cut;
    sum -= cut;
  }
  while (sum < figures) {
    let best = -1;
    let bestFrac = -1;
    for (let k = 0; k < groups.length; k++) {
      const frac = groups[k]!.count / perFigure - out[k]!;
      if (frac > bestFrac + 1e-9) {
        best = k;
        bestFrac = frac;
      }
    }
    if (best < 0 || bestFrac <= 0) break;
    out[best]!++;
    sum++;
  }
  return out;
}

/** Where slot `i` of a platform `length` tiles long stands: tiles along it, and share of its width across. Never depends on the crowd's size. */
export function slotPoint(i: number, length: number): { along: number; across: number } {
  return { along: ((COLUMN_ORDER[i % 10]! + 0.5) * length) / 10, across: ROW_ACROSS[Math.floor(i / 10) % 3]! };
}

/**
 * Riders the hour's close brings (stamped exactly on the hour) walk in from town; riders changing
 * trains arrive from another train and stand at once. A change made exactly on the hour mark walks
 * in from town too: rare, and harmless.
 */
export function walksFromTown(since: number): boolean {
  return since % 60 === 0;
}

/** Which way a batch of riders stamped at `since` was going: out to work, home from it, or neither. */
export function batchKind(since: number): "out" | "back" | "other" {
  const hour = Math.floor(minuteOfDay(since - 1) / 60);
  return hour in COMMUTE_OUT ? "out" : hour in COMMUTE_BACK ? "back" : "other";
}

/** The first published departure from `departures` (minutes of the day, sorted) after `since` and within the hour, or null. */
export function departureAfter(departures: readonly number[], since: number): number | null {
  if (departures.length === 0) return null;
  const m = minuteOfDay(since);
  const next = departures.find((d) => d > m);
  const ahead = next !== undefined ? next - m : departures[0]! + 1440 - m;
  return ahead > 0 && ahead <= 60 ? since + ahead : null;
}

/**
 * How long after its batch was stamped a figure sets out, in game minutes: spread over the stream,
 * or, when a train is published to leave within the hour and there is time, so it is on the
 * platform two minutes before it.
 */
export function walkDelay(h: number, rush: boolean, since: number, walk: number, departure: number | null): number {
  if (departure !== null) {
    const spare = departure - since - walk - 2;
    if (spare >= 2) return unit(h) * spare;
  }
  return unit(h) * (rush ? STREAM_RUSH : STREAM);
}

/**
 * Where a figure walking in is `age` game minutes after its batch was stamped: below 0 still at home,
 * from 0 up to 1 its eased way along the path, 1 standing in its slot.
 */
export function walkIn(age: number, delay: number, walk: number): number {
  if (age < delay) return -1;
  if (age >= delay + walk) return 1;
  return Math.min(0.9999, smoothstep((age - delay) / walk));
}

/** How many figures get off for `riders` arriving in a town of `population`: one for each ten or part, more at a big town. */
export function alightersFor(riders: number, population: number): number {
  const cap = population < 1000 ? 4 : population < 3000 ? 6 : 8;
  return Math.min(cap, Math.ceil(riders / 10));
}

/** A platform in view space: where it starts, which way it runs, how long; its middle on screen and which way (screen x) its town lies. */
type Platform = Pick<StationPaths, "vx0" | "vy0" | "alongViewX" | "length" | "midX" | "midY" | "townSide">;

function platformOf(world: World, station: Station): Platform {
  const w = world.width;
  const first = station.tiles[0]!;
  const [x0, y0] = [first % w, Math.floor(first / w)];
  const length = station.tiles.length;
  const v = station.axis === "x" ? viewBox(x0, y0, x0 + length, y0 + 1) : viewBox(x0, y0, x0 + 1, y0 + length);
  const alongViewX = v.x1 - v.x0 > v.y1 - v.y0;
  const mid = project((v.x0 + v.x1) / 2, (v.y0 + v.y1) / 2);
  const town = station.townId === null ? undefined : world.towns.find((t) => t.id === station.townId);
  let townSide = 0;
  if (town) {
    const tv = toView(town.x + 0.5, town.y + 0.5);
    townSide = project(tv.x, tv.y).x >= mid.x ? 1 : -1;
  }
  return { vx0: v.x0, vy0: v.y0, alongViewX, length, midX: mid.x, midY: mid.y, townSide };
}

/** A path from a door to the platform: points in grid tiles, smoothed, with how far along each is and whether a building hides it. */
interface Door {
  tile: number;
  use: Use;
  xs: Float32Array;
  ys: Float32Array;
  /** Tiles along the path to each point. */
  cum: Float32Array;
  /** 1 where a tall building, business or factory stands in front of the point as the view shows it. */
  hidden: Uint8Array;
  /** The track tile each point is on, or -1: a figure there is hidden while a train stands on it. */
  rail: Int32Array;
  /** Whether the door is nearer the town's middle than the platform is: riders who give up head that way. */
  townward: boolean;
  /** Which way (screen x, -1 or 1) the door lies from the platform: a figure walking there leans that way. */
  lean: number;
  length: number;
  /** Tiles along the platform (view space) of the platform tile it steps onto. */
  gateAlong: number;
}

/** What a station's people need: its doors, which kinds of door to pick for which hour, and its platform in view space. */
interface StationPaths {
  doors: Door[];
  byTile: Map<number, number>;
  home: number[];
  /** Shops and workplaces: where people come from in the evening, and go to in the morning. */
  jobs: number[];
  works: number[];
  /** Every door but the works. */
  town: number[];
  /** The evening's walk-ins: shops, workplaces and the works. */
  evening: number[];
  all: number[];
  /** Share of the town's jobs at works its people can walk to. */
  worksShare: number;
  /** Published departures from this station, minutes of the day, sorted. */
  departures: number[];
  vx0: number;
  vy0: number;
  alongViewX: boolean;
  length: number;
  /** The platform's middle on screen, and which way (screen x) the town is from it. */
  midX: number;
  midY: number;
  townSide: number;
}

/** Things a figure might be doing that last on real time: getting off, giving up, turned away. */
interface Mover {
  kind: "alight" | "leave" | "turned";
  stationId: number;
  /** The door it goes to or comes from, by tile; -1 for none (getting off at a station that reaches no door). */
  door: number;
  /** peopleNow when it starts. */
  born: number;
  /** Where on the platform it starts, view tiles along and share across. */
  along: number;
  across: number;
  /** ms it stands before walking off (getting off, giving up). */
  pause: number;
  /** Tiles of its way it skips: riders giving up at speed set off from the platform's edge, clear of the crowd. */
  skip: number;
}

/** Scratch for one figure walking in this frame. */
interface Walker {
  paths: StationPaths;
  door: Door;
  /** Tiles along its whole way, door to slot, and how far it has come. */
  total: number;
  at: number;
  along: number;
  across: number;
  side: number;
  /** Squared screen distance of its station from the view's centre, for the budget. */
  rank: number;
}

const scratch = { x: 0, y: 0, alpha: 1, dx: 0, dy: 0 };

/** Walk-ins, riders giving up, riders turned away and riders getting off, for the renderer. */
export class People {
  /** Everyone walking: over the buildings (a figure behind a tall one fades out), under the trains. */
  readonly layer = new Graphics();
  /** Real ms run while the game is not paused: every real-time walk here, so pause freezes them. */
  private now = 0;
  private last: number | null = null;
  private zoom = 1;
  private speed = 1;
  private seen: number;
  /** What the cached paths were built for: the map's versions, the view's turn and the map's size. */
  private builtFor = [-1, -1, -1, -1];
  /** Tiles trains stand on this frame, gathered the first time a walker is on track; null until then. */
  private trainTiles: Set<number> | null = null;
  /** The figures' colours under this frame's sky (the layer is not tinted: riders getting off are tinted less, so they read at night). */
  private calm = CROWD_CALM;
  private leaving = CROWD_LEAVING;
  private arrived = CROWD_ARRIVED;
  private tint = 0xffffff;
  private readonly cache = new Map<number, StationPaths | null>();
  private readonly platforms = new Map<number, Platform>();
  private movers: Mover[] = [];
  private readonly alightAt = new Map<number, number>();
  private readonly walkers: Walker[] = [];
  private walking = 0;
  private readonly shares: number[] = [];
  private cleared = false;
  /** BFS scratch, grown as needed. */
  private dist = new Int16Array(0);
  private steps = new Int16Array(0);
  private parent = new Int32Array(0);

  constructor(private readonly world: World) {
    this.seen = world.nextMomentId - 1;
  }

  /**
   * Starts a frame: moves the people clock on unless paused (faster when the game is sped up, up to
   * MAX_HURRY), and forgets last frame's walkers.
   */
  frame(now: number, zoom: number, paused: boolean, speed = 1): void {
    // A long gap (a hidden tab) is not walked through all at once.
    if (this.last !== null && !paused) this.now += Math.min(250, Math.max(0, now - this.last)) * Math.min(MAX_HURRY, Math.max(1, speed));
    this.last = now;
    this.zoom = zoom;
    this.speed = speed;
    this.walking = 0;
    this.trainTiles = null;
    const w = this.world;
    const b = this.builtFor;
    if (b[0] !== w.version || b[1] !== w.buildingsVersion || b[2] !== viewTurns() || b[3] !== w.width * 65536 + w.height) {
      b[0] = w.version;
      b[1] = w.buildingsVersion;
      b[2] = viewTurns();
      b[3] = w.width * 65536 + w.height;
      this.cache.clear();
      this.platforms.clear();
    }
  }

  /** The sky's tint this frame (white by day): everyone takes it, riders getting off only half of it. */
  sky(tint: number): void {
    if (tint === this.tint) return;
    this.tint = tint;
    this.calm = multiply(CROWD_CALM, tint);
    this.leaving = multiply(CROWD_LEAVING, tint);
    this.arrived = multiply(CROWD_ARRIVED, mix(tint, 0xffffff, 0.5));
  }

  /**
   * One station's waiting riders in their slots on the platform, into `g`, `color` showing their mood;
   * `box` grows to hold every figure standing. Figures still walking in are kept for `update` to draw.
   */
  drawStanding(g: Graphics, station: Station, color: number, box: { x0: number; x1: number; y0: number; y1: number }, still = false): void {
    const world = this.world;
    const room = world.waitingRoom(station);
    const count = world.waitingAt(station);
    const figures = Math.min(MAX_FIGURES, Math.ceil((MAX_FIGURES * count) / room));
    const perFigure = room / MAX_FIGURES;
    // `still` (a picture of the map): everyone stands in their slot, nobody walking or shuffling.
    const moving = !still && this.zoom >= WALK_ZOOM;
    const paths = moving ? this.pathsFor(station) : null;
    const geo = paths ?? this.platform(station);
    const shares = figureShares(station.waiting, figures, perFigure, this.shares);
    const period = color === CROWD_CALM ? 4000 : color === CROWD_RESTLESS ? 1600 : 800;
    const headDx = color === CROWD_LEAVING ? geo.townSide : 0;
    let i = 0;
    for (let k = 0; k < station.waiting.length; k++) {
      const group = station.waiting[k]!;
      const walks = paths !== null && paths.doors.length > 0 && walksFromTown(group.since);
      const age = world.time - group.since;
      const kind = walks ? batchKind(group.since) : "other";
      const rush = kind !== "other";
      const pool = walks ? this.pool(paths, kind === "out" ? "out" : kind === "back" ? "back" : "other") : null;
      const departure = walks ? departureAfter(paths.departures, group.since) : null;
      let pairDelay = 0;
      let pairDoor = 0;
      for (let j = 0; j < shares[k]!; j++, i++) {
        if (i >= MAX_FIGURES) break;
        const along = ((COLUMN_ORDER[i % 10]! + 0.5) * geo.length) / 10;
        const across = ROW_ACROSS[Math.floor(i / 10) % 3]!;
        if (walks && pool) {
          const h = hash32(station.id, group.since, j, group.to ?? -1);
          // Two abreast at the rush: an odd figure now and then sets out with the one before.
          const pair = rush && j % 2 === 1 && unit(hash32(h, 7)) < 0.4;
          const doorIndex = pair ? pairDoor : pool[h % pool.length]!;
          const door = paths.doors[doorIndex]!;
          const total = door.length + this.legLength(paths, door, along, across);
          const walk = Math.min(total, HOME_REACH + 2) / WALK_PACE;
          const delay = pair ? pairDelay + 0.25 / WALK_PACE : walkDelay(h, rush, group.since, walk, departure);
          pairDelay = delay;
          pairDoor = doorIndex;
          const p = walkIn(age, delay, walk);
          if (p < 0) continue;
          if (p < 1) {
            const nextPairs = rush && j % 2 === 0 && j + 1 < shares[k]! && unit(hash32(hash32(station.id, group.since, j + 1, group.to ?? -1), 7)) < 0.4;
            const side = pair ? -0.12 : nextPairs ? 0.12 : (unit(h) - 0.5) * 0.16;
            this.addWalker(paths, door, total, p * total, along, across, side);
            continue;
          }
        }
        const pt = this.platformPoint(geo, along, across);
        let x = pt.x;
        if (moving) {
          const hh = hash32(station.id, i);
          if ((this.now + (hh % period)) % period < 400) x += hh & 1 ? 1 : -1;
        }
        drawFigure(g, x, pt.y, color, 1, moving ? headDx : 0);
        box.x0 = Math.min(box.x0, pt.x - 6);
        box.x1 = Math.max(box.x1, pt.x + 6);
        box.y0 = Math.min(box.y0, pt.y - 18);
        box.y1 = Math.max(box.y1, pt.y + 2);
      }
    }
  }

  /**
   * Takes in the moments since last frame (riders giving up, turned away, getting off) at stations
   * within `view` (world pixels), and draws everyone walking.
   */
  update(view: { left: number; top: number; right: number; bottom: number }): void {
    const { moments } = this.world;
    let i = moments.length;
    while (i > 0 && moments[i - 1]!.id > this.seen) i--;
    for (; i < moments.length; i++) {
      const m = moments[i]!;
      if (this.zoom < WALK_ZOOM || (m.kind !== "lost" && m.kind !== "alighted")) continue;
      const station = this.world.stations.get(m.stationId);
      if (!station || station.kind !== "passenger" || station.townId === null) continue;
      const geo = this.platform(station);
      if (geo.midX < view.left || geo.midX > view.right || geo.midY < view.top || geo.midY > view.bottom) continue;
      const paths = this.pathsFor(station);
      // Riders getting off show even where no door is in reach: they step down and go no further.
      if (m.kind === "alighted") this.addAlighting(station, paths, m.id, m.trainId, m.riders);
      else if (paths && paths.doors.length > 0) this.addLeaving(station, paths, m.id, m.riders, m.full === true);
    }
    this.seen = this.world.nextMomentId - 1;

    const g = this.layer;
    if (this.zoom < WALK_ZOOM) {
      if (!this.cleared) g.clear();
      this.cleared = true;
      if (this.movers.length > 0) this.movers = this.movers.filter((m) => this.now - m.born < 15_000);
      return;
    }
    g.clear();
    this.cleared = false;
    const cx = (view.left + view.right) / 2;
    const cy = (view.top + view.bottom) / 2;
    for (let k = 0; k < this.walking; k++) {
      const w = this.walkers[k]!;
      w.rank = (w.paths.midX - cx) ** 2 + (w.paths.midY - cy) ** 2;
    }
    this.drawWalkers(g);
    this.drawMovers(g);
  }

  /** The figures walking in this frame, nearest the view's centre first up to MAX_STREET. */
  private drawWalkers(g: Graphics): void {
    const n = this.walking;
    if (n > MAX_STREET) {
      // Only the pool's live part is sorted; the rest are last frame's leftovers.
      const live = this.walkers.slice(0, n).sort((a, b) => a.rank - b.rank);
      for (let k = 0; k < n; k++) this.walkers[k] = live[k]!;
    }
    for (let k = 0; k < Math.min(n, MAX_STREET); k++) {
      const w = this.walkers[k]!;
      const pt = this.routePoint(w.paths, w.door, w.at, w.along, w.across, w.side);
      // Out of the door over the first 0.3 tile, and a bob at each step.
      const alpha = pt.alpha * Math.min(1, w.at / 0.3);
      if (alpha <= 0.02) continue;
      const bob = 1.2 * Math.abs(Math.sin((Math.PI * w.at) / 0.18));
      drawFigure(g, pt.x, pt.y - bob, this.calm, alpha);
    }
  }

  /** Draws everyone getting off, giving up or turned away, dropping those who have gone indoors. */
  private drawMovers(g: Graphics): void {
    const now = this.now;
    const movers = this.movers;
    let kept = 0;
    for (let k = 0; k < movers.length; k++) {
      const m = movers[k]!;
      if (this.drawMover(g, m, now)) movers[kept++] = m;
    }
    movers.length = kept;
  }

  /** Whether a train stands on track `tile` (-1 for none): walkers there are hidden under it rather than drawn over it. */
  private underTrain(tile: number): boolean {
    if (tile < 0) return false;
    if (!this.trainTiles) {
      this.trainTiles = new Set();
      for (const list of [this.world.trains, this.world.rivalTrains]) {
        for (const t of list) if (t.status !== "away") for (const s of t.path) this.trainTiles.add(s.tile);
      }
    }
    return this.trainTiles.has(tile);
  }

  /** Draws one mover; false once it has gone indoors (or its station or door has gone). */
  private drawMover(g: Graphics, m: Mover, now: number): boolean {
    const station = this.world.stations.get(m.stationId);
    if (!station) return false;
    const paths = this.pathsFor(station);
    const geo = paths ?? this.platform(station);
    const doorIndex = paths && m.door >= 0 ? paths.byTile.get(m.door) : undefined;
    const door = doorIndex === undefined ? null : paths!.doors[doorIndex]!;
    if (m.door >= 0 && !door) return false;
    const age = now - m.born;
    if (age < 0) return true;
    if (m.kind === "alight") {
      if (age > 15_000) return false;
      const pause = m.pause;
      if (age < 260) {
        const t = age / 260;
        // Down from the car floor with a little overshoot, out from the track to the front of the platform.
        const c1 = 1.70158;
        const back = 1 + (c1 + 1) * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
        const across = 0.5 + (m.across - 0.5) * (1 - Math.pow(1 - t, 2));
        const pt = this.platformPoint(geo, m.along, across);
        drawFigure(g, pt.x, pt.y - 6 * (1 - back), this.arrived, Math.min(1, age / 120));
        return true;
      }
      const standing = age - 260;
      if (standing < pause || !door || !paths) {
        // Gathered on the platform a moment, shifting on their feet; with nowhere to go, they fade where they stand.
        if (!door && standing > pause + 400) return false;
        const alpha = !door && standing > pause ? 1 - (standing - pause) / 400 : 1;
        const pt = this.platformPoint(geo, m.along, m.across);
        const shift = Math.floor(standing / 400) % 2 === 1 && (hash32(m.door, m.born) & 1) === 1 ? 1 : 0;
        drawFigure(g, pt.x + shift, pt.y, this.arrived, alpha);
        return true;
      }
      const total = door.length + this.legLength(paths, door, m.along, m.across);
      const walked = ((standing - pause) / 1000) * STEP_PACE;
      if (walked >= total) return false;
      const p = walked / total;
      const pt = this.routePoint(paths, door, total - walked, m.along, m.across, 0);
      const alpha = pt.alpha * (p < 0.75 ? 1 : 1 - (p - 0.75) / 0.25);
      if (alpha > 0.02) drawFigure(g, pt.x, pt.y - 1.2 * Math.abs(Math.sin((Math.PI * walked) / 0.18)), this.arrived, alpha);
      return true;
    }
    if (!door || !paths) return false;
    const walked = (age / 1000) * STEP_PACE;
    if (m.kind === "leave") {
      if (age > 12_000) return false;
      const total = door.length + this.legLength(paths, door, m.along, m.across);
      // A moment standing, head turned for home; then a slower walk, still leaning that way.
      const gone = m.skip + (Math.max(0, age - m.pause) / 1000) * TRUDGE_PACE;
      if (gone >= total) return false;
      const p = gone / total;
      const pt = this.routePoint(paths, door, total - gone, m.along, m.across, 0);
      const alpha = pt.alpha * (1 - smoothstep((p - 0.6) / 0.4)) * (m.skip > 0 ? Math.min(1, age / 200) : 1);
      const bob = age < m.pause ? 0 : 1.2 * Math.abs(Math.sin((Math.PI * gone) / 0.18));
      if (alpha > 0.02) drawFigure(g, pt.x, pt.y - bob, this.leaving, alpha, door.lean);
      return true;
    }
    // Turned away: out from the door towards the station, a stop as they see it is full, then home again.
    const out = 0.55 * door.length;
    const turnAt = (out / STEP_PACE) * 1000;
    let at: number;
    let color = this.calm;
    let alpha = 1;
    if (age < turnAt) at = walked;
    else if (age < turnAt + 300) {
      at = out;
      color = mix(this.calm, this.leaving, (age - turnAt) / 300);
    } else {
      const back = ((age - turnAt - 300) / 1000) * STEP_PACE;
      if (back >= out) return false;
      at = out - back;
      color = this.leaving;
      const p = back / out;
      alpha = p < 0.75 ? 1 : 1 - (p - 0.75) / 0.25;
    }
    const pt = this.routePoint(paths, door, at, m.along, m.across, 0);
    const a = pt.alpha * alpha * Math.min(1, at / 0.3 + (age < turnAt ? 0 : 1));
    if (a > 0.02) drawFigure(g, pt.x, pt.y - (at === out ? 0 : 1.2 * Math.abs(Math.sin((Math.PI * at) / 0.18))), color, a);
    return true;
  }

  /**
   * Riders who gave up walk home from the front slots, at least two of them so it shows, towards the
   * town; riders turned away from a full platform come out and go back.
   */
  private addLeaving(station: Station, paths: StationPaths, momentId: number, riders: number, full: boolean): void {
    const perFigure = this.world.waitingRoom(station) / MAX_FIGURES;
    const kindPool = this.pool(paths, batchKind(full ? this.world.time : this.world.time + 1));
    // Home lies in town: not across the line, and not out past the platform's far end.
    const townward = full ? kindPool : kindPool.filter((k) => paths.doors[k]!.townward);
    const pool = townward.length > 0 ? townward : kindPool;
    const n = full ? Math.min(3, Math.ceil(riders / perFigure)) : Math.min(8, Math.max(2, Math.ceil(riders / perFigure)));
    // Sped up, they set off from the platform's edge, so they never stand among the next crowd.
    const fast = this.speed > 2;
    let born = this.now;
    for (let k = 0; k < n; k++) {
      const h = hash32(station.id, momentId, k);
      const door = paths.doors[pool[h % pool.length]!]!;
      const slot = slotPoint(k, paths.length);
      // They set out a little apart, so they don't walk as one.
      this.movers.push({
        kind: full ? "turned" : "leave",
        stationId: station.id,
        door: door.tile,
        born,
        along: slot.along,
        across: slot.across,
        pause: full || fast ? 0 : HESITATE,
        skip: !full && fast ? this.legLength(paths, door, slot.along, slot.across) : 0,
      });
      born += full ? 350 : 200 + (h % 150);
    }
    const leaving = this.movers.filter((m) => m.kind !== "alight");
    if (leaving.length > MAX_LEAVING) {
      const drop = new Set(leaving.slice(0, leaving.length - MAX_LEAVING));
      this.movers = this.movers.filter((m) => !drop.has(m));
    }
  }

  /**
   * A knot of riders off a train: out of its cars onto the platform, a moment's pause, then off into
   * town. In the morning they head for shops and workplaces, some to the works; in the evening home.
   */
  private addAlighting(station: Station, paths: StationPaths | null, momentId: number, trainId: number, riders: number): void {
    const last = this.alightAt.get(station.id);
    if (last !== undefined && this.now - last < ALIGHT_GAP) return;
    this.alightAt.set(station.id, this.now);
    const town = this.world.towns.find((t) => t.id === station.townId);
    const n = alightersFor(riders, town ? this.world.population(town) : 0);
    const length = station.tiles.length;
    const train = this.world.trains.find((t) => t.id === trainId);
    const span = Math.min(train ? train.cars : length, length);
    const minute = minuteOfDay(this.world.time);
    const morning = minute >= 360 && minute < 600;
    const evening = minute >= 960 && minute < 1200;
    let toWorks = 0;
    if (paths && paths.works.length > 0) {
      if (morning) toWorks = Math.min(3, Math.max(n >= 2 && paths.worksShare > 0 ? 1 : 0, Math.round(n * paths.worksShare)));
      else if (!evening && paths.worksShare >= 0.1 && n >= 4) toWorks = 1;
    }
    const pool = paths ? (morning ? paths.jobs : evening ? paths.home : paths.town) : [];
    const fallback = pool.length > 0 ? pool : (paths?.town ?? []);
    for (let k = 0; k < n; k++) {
      const h = hash32(station.id, momentId, k);
      let door = -1;
      if (paths && k >= n - toWorks) door = paths.doors[paths.works[h % paths.works.length]!]!.tile;
      else if (paths && fallback.length > 0) door = paths.doors[fallback[h % fallback.length]!]!.tile;
      const along = length / 2 - span / 2 + ((k + 0.5) * span) / n;
      this.movers.push({ kind: "alight", stationId: station.id, door, born: this.now + k * 90, along, across: ALIGHT_ACROSS, pause: 350 + (h % 200), skip: 0 });
    }
    const alighting = this.movers.filter((m) => m.kind === "alight");
    if (alighting.length > MAX_ALIGHTING) {
      const drop = new Set(alighting.slice(0, alighting.length - MAX_ALIGHTING));
      this.movers = this.movers.filter((m) => !drop.has(m));
    }
  }

  private addWalker(paths: StationPaths, door: Door, total: number, at: number, along: number, across: number, side: number): void {
    let w = this.walkers[this.walking];
    if (!w) {
      w = { paths, door, total, at, along, across, side, rank: 0 };
      this.walkers.push(w);
    }
    w.paths = paths;
    w.door = door;
    w.total = total;
    w.at = at;
    w.along = along;
    w.across = across;
    w.side = side;
    w.rank = 0;
    this.walking++;
  }

  /** Doors for walk-ins of a batch going `kind`: homes in the morning, shops, workplaces and works in the evening, any but the works otherwise. */
  private pool(paths: StationPaths, kind: "out" | "back" | "other"): number[] {
    const pool = kind === "out" ? paths.home : kind === "back" ? paths.evening : paths.town;
    return pool.length > 0 ? pool : paths.all;
  }

  /** The platform in view space, on its own: for stations whose paths aren't wanted. Kept until the map changes. */
  private platform(station: Station): Platform {
    let geo = this.platforms.get(station.id);
    if (!geo) {
      geo = platformOf(this.world, station);
      this.platforms.set(station.id, geo);
    }
    return geo;
  }

  /** The platform point `along`, `across` on screen. */
  private platformPoint(geo: Platform, along: number, across: number): { x: number; y: number } {
    return geo.alongViewX ? project(geo.vx0 + along, geo.vy0 + across) : project(geo.vx0 + across, geo.vy0 + along);
  }

  /** Tiles from where a door's path meets the platform to a point on it: along the front to the gate's tile, then across. */
  private legLength(paths: StationPaths, door: Door, along: number, across: number): number {
    const end = toView(door.xs[door.xs.length - 1]!, door.ys[door.ys.length - 1]!);
    const ea = paths.alongViewX ? end.x - paths.vx0 : end.y - paths.vy0;
    const ec = paths.alongViewX ? end.y - paths.vy0 : end.x - paths.vx0;
    return Math.hypot(door.gateAlong - ea, across - ec) + Math.abs(along - door.gateAlong);
  }

  /**
   * The screen point `at` tiles along a figure's way from `door` to its spot on the platform
   * (`along`, `across`), `side` tiles to one side of the path, and how much of it a building leaves showing.
   */
  private routePoint(paths: StationPaths, door: Door, at: number, along: number, across: number, side: number): typeof scratch {
    const out = scratch;
    if (at <= door.length) {
      const { xs, ys, cum, hidden } = door;
      let k = 1;
      while (k < cum.length - 1 && cum[k]! < at) k++;
      const seg = cum[k]! - cum[k - 1]! || 1;
      const t = Math.max(0, Math.min(1, (at - cum[k - 1]!) / seg));
      const dx = (xs[k]! - xs[k - 1]!) / seg;
      const dy = (ys[k]! - ys[k - 1]!) / seg;
      const gx = xs[k - 1]! + (xs[k]! - xs[k - 1]!) * t - dy * side;
      const gy = ys[k - 1]! + (ys[k]! - ys[k - 1]!) * t + dx * side;
      const v = toView(gx, gy);
      const p = project(v.x, v.y);
      out.x = p.x;
      out.y = p.y;
      // Fades behind a tall building over the stretch between a point in the open and one hidden;
      // gone while a train stands on the track it is crossing.
      out.alpha = this.underTrain(door.rail[k - 1]!) || this.underTrain(door.rail[k]!) ? 0 : 1 - (hidden[k - 1]! * (1 - t) + hidden[k]! * t);
      return out;
    }
    const end = toView(door.xs[door.xs.length - 1]!, door.ys[door.ys.length - 1]!);
    const ea = paths.alongViewX ? end.x - paths.vx0 : end.y - paths.vy0;
    const ec = paths.alongViewX ? end.y - paths.vy0 : end.x - paths.vx0;
    const first = Math.hypot(door.gateAlong - ea, across - ec);
    let u = at - door.length;
    let a: number;
    let c: number;
    if (u < first) {
      const t = first > 0 ? u / first : 1;
      a = ea + (door.gateAlong - ea) * t;
      c = ec + (across - ec) * t;
    } else {
      u -= first;
      const rest = Math.abs(along - door.gateAlong);
      const t = rest > 0 ? Math.min(1, u / rest) : 1;
      a = door.gateAlong + (along - door.gateAlong) * t;
      c = across;
    }
    const p = this.platformPoint(paths, a, c);
    out.x = p.x;
    out.y = p.y;
    out.alpha = 1;
    return out;
  }

  /** The station's paths, built the first time it is wanted since the map last changed; null if it has no town. */
  private pathsFor(station: Station): StationPaths | null {
    let paths = this.cache.get(station.id);
    if (paths === undefined) {
      paths = station.kind === "passenger" && station.townId !== null && station.exit === null ? buildPaths(this.world, station, this) : null;
      this.cache.set(station.id, paths);
    }
    return paths;
  }

  /** BFS scratch at least `n` cells big. */
  scratchFor(n: number): { dist: Int16Array; steps: Int16Array; parent: Int32Array } {
    if (this.dist.length < n) {
      this.dist = new Int16Array(n);
      this.steps = new Int16Array(n);
      this.parent = new Int32Array(n);
    }
    return { dist: this.dist, steps: this.steps, parent: this.parent };
  }

  /** Whether a station has anywhere to walk to: for tests and the page's checks. */
  doorsOf(station: Station): Array<{ tile: number; use: Use; points: Array<[number, number]> }> {
    const paths = this.pathsFor(station);
    if (!paths) return [];
    return paths.doors.map((d) => ({ tile: d.tile, use: d.use, points: Array.from(d.xs, (x, k) => [x, d.ys[k]!] as [number, number]) }));
  }
}

/** Whether people can walk over `tile`: open ground with nothing built on it, or track and yards; never another station's platform. */
export function walkable(world: World, tile: number): boolean {
  const t = world.terrain[tile];
  if (t !== "grass" && t !== "forest" && t !== "hill" && t !== "marsh") return false;
  if (world.buildingOf[tile]! >= 0 || world.businessOf[tile]! >= 0 || world.factoryOf[tile]! !== -1) return false;
  // Track and yards are crossed as at a level crossing; platforms are not walked over.
  return world.stationOf[tile] === -1;
}

/** Whether a figure at a point just behind `tile` (as the view shows it) would be hidden by what stands on it. */
function hides(world: World, tile: number): boolean {
  if (world.businessOf[tile]! >= 0 || world.factoryOf[tile]! !== -1) return true;
  return world.buildingOf[tile]! >= 0 && world.buildingLevel[tile]! >= 2;
}

/**
 * A station's doors and the paths to them: from the platform's gates (the open tiles beside it on
 * the town's side) out over open ground, cheapest first; a door is a building of the station's own
 * town (or a business in it) beside a tile reached, and a works its town's nearest to. A path is
 * never made up: with no door reached, nobody walks here.
 */
function buildPaths(world: World, station: Station, people: People): StationPaths {
  const { width, height } = world;
  const town = world.towns.find((t) => t.id === station.townId)!;
  const xs = station.tiles.map((t) => t % width);
  const ys = station.tiles.map((t) => Math.floor(t / width));
  const R = WORKS_REACH + 1;
  const wx0 = Math.max(0, Math.min(...xs) - R);
  const wy0 = Math.max(0, Math.min(...ys) - R);
  const wx1 = Math.min(width - 1, Math.max(...xs) + R);
  const wy1 = Math.min(height - 1, Math.max(...ys) + R);
  const ww = wx1 - wx0 + 1;
  const wh = wy1 - wy0 + 1;
  const { dist, steps, parent } = people.scratchFor(ww * wh);
  dist.fill(-1, 0, ww * wh);
  const local = (x: number, y: number) => (x < wx0 || x > wx1 || y < wy0 || y > wy1 ? -1 : (y - wy0) * ww + (x - wx0));

  // Gates: the open tiles beside the platform on the town's side, else the other side, else past its ends.
  const across = station.axis === "x" ? [0, 1] : [1, 0];
  const mid = station.tiles.length >> 1;
  const nearSide = Math.hypot(xs[mid]! - across[0]! - town.x, ys[mid]! - across[1]! - town.y) <= Math.hypot(xs[mid]! + across[0]! - town.x, ys[mid]! + across[1]! - town.y) ? -1 : 1;
  const gateOf = new Map<number, number>();
  const tryGate = (x: number, y: number, platform: number) => {
    const tile = world.index(x, y);
    if (tile >= 0 && walkable(world, tile) && !gateOf.has(tile)) gateOf.set(tile, platform);
  };
  for (const side of [nearSide, -nearSide]) {
    for (let k = 0; k < station.tiles.length; k++) tryGate(xs[k]! + side * across[0]!, ys[k]! + side * across[1]!, station.tiles[k]!);
    if (gateOf.size > 0) break;
  }
  if (gateOf.size === 0) {
    const along = station.axis === "x" ? [1, 0] : [0, 1];
    const last = station.tiles.length - 1;
    tryGate(xs[0]! - along[0]!, ys[0]! - along[1]!, station.tiles[0]!);
    tryGate(xs[last]! + along[0]!, ys[last]! + along[1]!, station.tiles[last]!);
  }
  // Cheapest paths out from the gates (a bucket queue over small costs). Track and yards cost far
  // more than open ground, and a walker on a rail never steps on along it to the next rail: people
  // cross the line where they must, square on, and never walk down it.
  const buckets: number[][] = [];
  for (const gate of gateOf.keys()) {
    const l = local(gate % width, Math.floor(gate / width));
    if (l < 0) continue;
    dist[l] = 0;
    steps[l] = 0;
    parent[l] = -1;
    (buckets[0] ??= []).push(l);
  }
  for (let c = 0; c < buckets.length; c++) {
    const bucket = buckets[c];
    if (!bucket) continue;
    for (let q = 0; q < bucket.length; q++) {
      const l = bucket[q]!;
      if (dist[l] !== c || steps[l]! >= WORKS_REACH) continue;
      const x = wx0 + (l % ww);
      const y = wy0 + Math.floor(l / ww);
      const here = world.index(x, y);
      const onRail = isRail(world, here);
      for (let d = 0; d < 4; d++) {
        const [dx, dy] = NEIGHBOURS[d]!;
        const n = local(x + dx, y + dy);
        if (n < 0) continue;
        const tile = world.index(x + dx, y + dy);
        if (!walkable(world, tile)) continue;
        const rail = isRail(world, tile);
        if (onRail && rail && (world.track[here]! & STEP_BIT[d]!) !== 0) continue;
        const cost = c + (rail ? TRACK_COST : GROUND_COST);
        if (dist[n]! >= 0 && dist[n]! <= cost) continue;
        dist[n] = cost;
        steps[n] = steps[l]! + 1;
        parent[n] = l;
        (buckets[cost] ??= []).push(n);
      }
    }
  }

  /** The nearest reached tile beside `tile` within `reach`, as a local index, or -1. */
  const reached = (tile: number, reach: number): number => {
    const x = tile % width;
    const y = Math.floor(tile / width);
    let best = -1;
    for (const [dx, dy] of NEIGHBOURS) {
      const n = local(x + dx, y + dy);
      if (n >= 0 && dist[n]! >= 0 && steps[n]! <= reach && (best < 0 || dist[n]! < dist[best]!)) best = n;
    }
    return best;
  };
  /** How many lines (runs of track or yard) the way from local cell `l` back to its gate crosses. */
  const crossings = (l: number): number => {
    let count = 0;
    let wasRail = false;
    for (; l >= 0; l = parent[l]!) {
      const rail = isRail(world, world.index(wx0 + (l % ww), wy0 + Math.floor(l / ww)));
      if (rail && !wasRail) count++;
      wasRail = rail;
    }
    return count;
  };
  const candidates: Array<{ tile: number; via: number; use: Use }> = [];
  for (const tile of town.buildings) {
    if (local(tile % width, Math.floor(tile / width)) < 0 || world.buildingOf[tile] !== town.id) continue;
    const via = reached(tile, HOME_REACH);
    if (via >= 0 && crossings(via) <= 1) candidates.push({ tile, via, use: USE_OF[world.buildingUse[tile]!] ?? "home" });
  }
  for (const business of world.businesses) {
    if (business.townId !== town.id) continue;
    for (const tile of business.tiles) {
      const via = reached(tile, HOME_REACH);
      if (via >= 0 && crossings(via) <= 1) candidates.push({ tile, via, use: "shop" });
    }
  }
  candidates.sort((a, b) => dist[a.via]! - dist[b.via]! || a.tile - b.tile);
  const step = Math.max(1, Math.floor(candidates.length / MAX_DOORS));
  const chosen: Array<{ tile: number; via: number; use: Use }> = [];
  for (let k = 0; k < candidates.length && chosen.length < MAX_DOORS; k += step) chosen.push(candidates[k]!);
  let worksDoors = 0;
  for (const f of world.factories) {
    if (f.closed || world.nearestTown(f.x + 1, f.y + 1)?.id !== town.id) continue;
    let best: { tile: number; via: number } | null = null;
    for (let oy = 0; oy < FACTORY_SIZE; oy++) {
      for (let ox = 0; ox < FACTORY_SIZE; ox++) {
        const tile = world.index(f.x + ox, f.y + oy);
        if (tile < 0) continue;
        const via = reached(tile, WORKS_REACH);
        if (via >= 0 && crossings(via) <= 1 && (!best || dist[via]! < dist[best.via]!)) best = { tile, via };
      }
    }
    if (best) {
      chosen.push({ ...best, use: "works" });
      worksDoors++;
    }
  }

  const geo = platformOf(world, station);
  const doors: Door[] = [];
  for (const c of chosen) {
    const raw: number[] = [];
    const vx = wx0 + (c.via % ww);
    const vy = wy0 + Math.floor(c.via / ww);
    // Out of the building's face onto the tile beside it, then back along the search to a gate.
    raw.push(((c.tile % width) + vx) / 2 + 0.5, (Math.floor(c.tile / width) + vy) / 2 + 0.5);
    let l = c.via;
    let gate = -1;
    while (l >= 0) {
      const x = wx0 + (l % ww);
      const y = wy0 + Math.floor(l / ww);
      raw.push(x + 0.5, y + 0.5);
      if (parent[l]! < 0) gate = world.index(x, y);
      l = parent[l]!;
    }
    const platform = gateOf.get(gate)!;
    const px = platform % width;
    const py = Math.floor(platform / width);
    const gx = gate % width;
    const gy = Math.floor(gate / width);
    // The edge where it steps onto the platform.
    raw.push((px + gx) / 2 + 0.5, (py + gy) / 2 + 0.5);
    const pts = chaikin(raw);
    const n = pts.length / 2;
    const door: Door = {
      tile: c.tile,
      use: c.use,
      xs: new Float32Array(n),
      ys: new Float32Array(n),
      cum: new Float32Array(n),
      hidden: new Uint8Array(n),
      rail: new Int32Array(n),
      townward: Math.hypot((c.tile % width) - town.x, Math.floor(c.tile / width) - town.y) < Math.hypot(xs[mid]! - town.x, ys[mid]! - town.y),
      lean: 0,
      length: 0,
      gateAlong: 0,
    };
    for (let k = 0; k < n; k++) {
      door.xs[k] = pts[2 * k]!;
      door.ys[k] = pts[2 * k + 1]!;
      if (k > 0) door.cum[k] = door.cum[k - 1]! + Math.hypot(door.xs[k]! - door.xs[k - 1]!, door.ys[k]! - door.ys[k - 1]!);
      const on = world.index(Math.floor(door.xs[k]!), Math.floor(door.ys[k]!));
      door.rail[k] = on >= 0 && isRail(world, on) ? on : -1;
      const v = toView(door.xs[k]!, door.ys[k]!);
      const fx = Math.floor(v.x);
      const fy = Math.floor(v.y);
      for (const [ox, oy] of FRONT) {
        const gp = fromView(fx + ox + 0.5, fy + oy + 0.5);
        const tile = world.index(Math.floor(gp.x), Math.floor(gp.y));
        if (tile >= 0 && hides(world, tile)) door.hidden[k] = 1;
      }
    }
    door.length = door.cum[n - 1]!;
    const front = toView(door.xs[0]!, door.ys[0]!);
    door.lean = project(front.x, front.y).x >= geo.midX ? 1 : -1;
    const pv = toView(px + 0.5, py + 0.5);
    door.gateAlong = geo.alongViewX ? pv.x - geo.vx0 : pv.y - geo.vy0;
    doors.push(door);
  }

  const byUse = (...uses: Use[]) => doors.flatMap((d, k) => (uses.includes(d.use) ? [k] : []));
  const departures = new Set<number>();
  for (const train of world.trains) {
    for (const stop of train.stops) if (stop.stationId === station.id) for (const d of stop.departures) departures.add(d);
  }
  const jobs = world.jobs(town);
  return {
    doors,
    byTile: new Map(doors.map((d, k) => [d.tile, k])),
    home: byUse("home"),
    jobs: byUse("shop", "work"),
    works: byUse("works"),
    town: byUse("home", "shop", "work"),
    evening: byUse("shop", "work", "works"),
    all: doors.map((_, k) => k),
    worksShare: jobs > 0 ? (FACTORY_JOBS * worksDoors) / jobs : 0,
    departures: [...departures].sort((a, b) => a - b),
    ...geo,
  };
}

/** What a step costs in the search for paths: over open ground, and onto track or a yard (a crossing is a long way round's worth). */
const GROUND_COST = 2;
const TRACK_COST = 40;

const NEIGHBOURS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
/** The track edge each of NEIGHBOURS leaves by: east, west, south, north. */
const STEP_BIT = [bit(E), bit(W), bit(S), bit(N)];

/** Whether trains run over `tile`: track, a yard, or the rival's line. */
function isRail(world: World, tile: number): boolean {
  return world.track[tile] !== 0 || world.yardOf[tile] !== -1 || world.rivalAt(tile);
}
/** The view tiles in front of a point: what stands there is drawn over it. */
const FRONT: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0, 1],
  [1, 1],
];

/** One pass of corner cutting over a polyline of x, y pairs, keeping its ends: so corners aren't robotic. */
function chaikin(pts: number[]): number[] {
  const n = pts.length / 2;
  if (n < 3) return pts;
  const out = [pts[0]!, pts[1]!];
  for (let k = 0; k + 1 < n; k++) {
    const [ax, ay, bx, by] = [pts[2 * k]!, pts[2 * k + 1]!, pts[2 * k + 2]!, pts[2 * k + 3]!];
    if (k > 0) out.push(0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by);
    if (k + 2 < n) out.push(0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by);
  }
  out.push(pts[2 * n - 2]!, pts[2 * n - 1]!);
  return out;
}
