/**
 * The intro: what opening the page with no link to a particular game shows. A railway poster whose
 * picture is a living map, framed like a lithograph plate, with the name and a tagline. Its markup and
 * first paint are static in index.html, so the title is up before any script runs; this mounts on it.
 *
 * Beat 1, before any tap or key: the title over the map, the camera riding along with the trains,
 * and Begin. Browsers allow sound only after a gesture, so the first one (anywhere) is Begin:
 * beat 2 opens the frame out to full bleed, Freight starts (Sound's own unlock does that), the title
 * moves up, the dateline names the railroad and the choices come: Play (the next campaign map, in one
 * click) or More ways to play (the New game dialog). With a saved game the map is the player's own,
 * paused, and the choices are Continue and New game from the first paint.
 */

import { TILE_H, TILE_W, toGrid, toScreen } from "../render/iso";
import type { Renderer } from "../render/renderer";
import { CAMPAIGN } from "../sim/campaign";
import { JamWatch } from "../sim/intro";
import { MISSIONS } from "../sim/mission";
import { DEVELOPED_START_YEAR, MINUTES_PER_DAY, MONTHS } from "../sim/time";
import { CAR_LENGTH, type Train, pointBehindHead } from "../sim/train";
import type { Town, World } from "../sim/world";
import { telemetry } from "../telemetry/client";
import type { Controller, UiState } from "./controller";
import { type Hud, PHONE } from "./hud";
import { campaignProgress, levelOpen, mapNumber, nextLevel } from "./progress";
import { ARTIST, type Sound, type Track } from "./sound";
import { keyOf } from "./keys";

/**
 * Link parameters that go straight to a game, so the intro isn't shown. Keep in step with the list in
 * index.html's inline script, which decides before anything paints (test/intro.test.ts checks).
 */
export const INTRO_BLOCKING_PARAMS = ["campaign", "seed", "showcase", "run", "daily", "mission"] as const;

/** The scenery's look: game time October (month 9) at 14:00, full daylight and full autumn colour (see Renderer.scenery). */
export const INTRO_SCENERY_TIME = 9 * MINUTES_PER_DAY + 14 * 60;
/** The scenery's date, as the poster prints it. */
const SCENERY_DATE = `${MONTHS[Math.floor(INTRO_SCENERY_TIME / MINUTES_PER_DAY)]} ${DEVELOPED_START_YEAR}`;

/** Where the intro is: the map still being laid out, the poster at rest, the choices up, or the New game dialog open over it. */
export type IntroStage = "loading" | "poster" | "choices" | "dialog";

/** Keys that don't count as the first gesture: Tab moves between the buttons, and modifiers alone do nothing. */
const IGNORED_KEYS = new Set(["tab", "shift", "control", "alt", "meta"]);
/** When, from the first gesture, the dateline changes to the railroad's name and the choices come up (index.html, style.css). */
const DATELINE_SWAP_MS = 700;
const CHOICES_MS = 1500;
/** Real seconds between looks at the caption, and at jams. */
const CAPTION_SECONDS = 1;
const WATCH_SECONDS = 2;
/** The caption names a town once the camera's point is this many tiles from its centre. */
const CAPTION_TOWN_TILES = 10;
/** The loading caption admits it is taking a while after this long. */
const SLOW_LOAD_MS = 8000;

function smoothstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

function seconds(since: number): number {
  return Math.round((performance.now() - since) / 100) / 10;
}

/** "The Ashford & Coldwater Railroad", after the map's two most populous towns. */
export function railroadName(world: World): string {
  const towns = [...world.towns].sort((a, b) => world.population(b) - world.population(a));
  if (towns.length === 0) return "The railroad";
  return towns.length === 1 ? `The ${towns[0]!.name} Railroad` : `The ${towns[0]!.name} & ${towns[1]!.name} Railroad`;
}

/** "12 towns · 8 passenger and 14 freight trains running": the scenery in a line, leaving out trains when there are none. */
function trafficLine(world: World): string {
  const own = world.trains.filter((t) => !t.railway);
  const passenger = own.filter((t) => t.kind === "passenger").length;
  const freight = own.length - passenger;
  const towns = `${world.towns.length} ${world.towns.length === 1 ? "town" : "towns"}`;
  if (own.length === 0) return towns;
  const kinds = [...(passenger > 0 ? [`${passenger} passenger`] : []), ...(freight > 0 ? [`${freight} freight`] : [])].join(" and ");
  return `${towns} · ${kinds} ${own.length === 1 ? "train" : "trains"} running`;
}

/** Where a station is, in a word: its town or works, else its own name. */
function placeOf(world: World, stationId: number): string | null {
  const station = world.stations.get(stationId);
  if (!station) return null;
  if (station.townId !== null) return world.towns.find((t) => t.id === station.townId)?.name ?? station.name;
  if (station.factoryId !== null) return world.factories.find((f) => f.id === station.factoryId)?.name ?? station.name;
  return station.name;
}

/** "Passenger train to Riverton", "Freight train · coal to Ashford": the train the camera is with, so passenger and freight are told apart. */
function trainLine(world: World, train: Train): string {
  const stop = train.stops[train.stopIndex];
  const to = stop ? placeOf(world, stop.stationId) : null;
  const where = to ? ` to ${to}` : "";
  if (train.kind === "passenger") return `Passenger train${where}`;
  return train.cargoKind ? `Freight train · ${train.cargoKind}${where}` : `Freight train${where}`;
}

/**
 * The intro's camera, never through the controller's panning, so nothing keeps it in view but itself.
 * Over the scenery it rides along with the trains: one at a time, a passenger train then a freight
 * train, for a while each, panning across to the next, so a train is always in the picture. Over a
 * saved game (paused, so nothing to follow) and for reduced motion it drifts round the ring of towns
 * instead: a closed spline through them in order round their middle, from the most populous, measured
 * along its length so it moves at an even speed on screen, easing down where it passes a town.
 */
export class IntroCamera {
  /** Points along the ring every SAMPLE_PX at scale 1, with how fast to go there. */
  private readonly table: Array<{ x: number; y: number; slow: number }> = [];
  private readonly length: number;
  /** The grid points the ring runs through. */
  private readonly knots: Array<{ x: number; y: number }>;
  /** How far along the ring, in pixels at scale 1. */
  private at = 0;
  /** What the camera is on, in pixels at scale 1. */
  private view = { x: 0, y: 0 };
  /** The train being followed, since when (real seconds), and the pan across to it while that lasts. */
  private follow: { id: number; since: number; pan: { from: { x: number; y: number }; seconds: number } | null } | null = null;
  /** Trains followed lately, so the camera moves on round the railway. */
  private readonly followed: number[] = [];
  /** Real seconds the followed train has had no other in the picture round it. */
  private alone = 0;
  /** How far the camera leans from the followed train towards the trains round it, in pixels at scale 1. */
  private lean = { x: 0, y: 0 };
  /** Real seconds since the camera began. */
  private elapsed = 0;
  private zoom: number;
  private glide: { from: number; to: number; since: number } | null = null;
  /** When beat 2 began (performance.now()): the picture's point rises to sit between the title and the choices. */
  private raisedAt: number | null = null;

  constructor(
    private readonly world: World,
    private readonly renderer: Renderer,
    private readonly canvas: HTMLCanvasElement,
    private readonly options: {
      /** "trains" to ride along with them, "ring" to drift round the towns. */
      mode: "trains" | "ring";
      /** On the ring: CSS pixels a second on screen. */
      speed: number;
      zoom: number;
      /** On the ring, start at the point nearest this grid point rather than at the most populous town. */
      from?: { x: number; y: number };
      /** Hold still on the most populous town: reduced motion. */
      still: boolean;
    },
  ) {
    this.zoom = options.zoom;
    const knots = ring(world);
    this.knots = knots;
    const points = knots.map((k) => toScreen(k.x, k.y));
    // Through every point, then resampled at an even spacing along the curve.
    const fine: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < points.length; i++) {
      const p = [-1, 0, 1, 2].map((k) => points[(i + k + points.length) % points.length]!);
      for (let j = 0; j < FINE_STEPS; j++) fine.push(catmullRom(p[0]!, p[1]!, p[2]!, p[3]!, j / FINE_STEPS));
    }
    let carried = 0;
    for (let i = 0; i < fine.length; i++) {
      const a = fine[i]!;
      const b = fine[(i + 1) % fine.length]!;
      const step = Math.hypot(b.x - a.x, b.y - a.y);
      while (carried <= step) {
        const k = step === 0 ? 0 : carried / step;
        this.table.push(this.sample(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k));
        carried += SAMPLE_PX;
      }
      carried -= step;
    }
    if (this.table.length === 0) this.table.push(this.sample(fine[0]?.x ?? 0, fine[0]?.y ?? 0));
    this.length = this.table.length * SAMPLE_PX;
    if (options.from) {
      const target = toScreen(options.from.x, options.from.y);
      let best = 0;
      this.table.forEach((p, i) => {
        const q = this.table[best]!;
        if (Math.hypot(p.x - target.x, p.y - target.y) < Math.hypot(q.x - target.x, q.y - target.y)) best = i;
      });
      this.at = best * SAMPLE_PX;
    }
    this.view = this.ringPoint();
    // The first train: a passenger train with company round it, near the most populous town.
    if (options.mode === "trains" && !options.still) {
      const first = this.nextTrain("freight");
      if (first) {
        this.follow = { id: first.id, since: 0, pan: null };
        this.followed.push(first.id);
        this.view = trainPoint(world, this.renderer.motion.drawn(first));
      }
    }
    this.apply();
  }

  /** A point of the ring, with how fast to go there. */
  private sample(x: number, y: number): { x: number; y: number; slow: number } {
    const g = toGrid(x, y);
    // Lingers where it passes a town, where the trains stop: down to 60% at the nearest point.
    const knot = Math.min(...this.knots.map((k) => Math.hypot(k.x - g.x, k.y - g.y)));
    return { x, y, slow: 0.6 + 0.4 * smoothstep(knot / SLOW_TILES) };
  }

  /** Glides the zoom to `to` over GLIDE_SECONDS, from `since` (performance.now()), and raises the picture's point for beat 2's layout. */
  glideTo(to: number, since = performance.now()): void {
    this.raisedAt = since;
    if (this.options.still) return;
    this.glide = { from: this.zoom, to, since };
  }

  /** The camera was held still for `ms` (under the New game dialog): its glide and rise take up where they were. */
  hold(ms: number): void {
    if (this.glide) this.glide.since += ms;
    if (this.raisedAt !== null) this.raisedAt += ms;
  }

  /** The train the camera is riding along with, if any. */
  get following(): Train | null {
    const id = this.follow?.id;
    return id === undefined ? null : (this.world.trains.find((t) => t.id === id) ?? null);
  }

  /** The town the camera is within `tiles` of the centre of, if any. */
  nearTown(tiles: number): Town | null {
    const g = toGrid(this.view.x, this.view.y);
    let best: Town | null = null;
    let distance = tiles;
    for (const town of this.world.towns) {
      const d = Math.hypot(town.x + 0.5 - g.x, town.y + 0.5 - g.y);
      if (d <= distance) {
        distance = d;
        best = town;
      }
    }
    return best;
  }

  update(dt: number): void {
    const step = Math.min(dt, 0.1);
    this.elapsed += step;
    if (this.options.still) {
      // Held where it started.
    } else if (this.options.mode === "trains" && this.follow) {
      this.followTrains(step);
    } else {
      const ease = smoothstep(this.elapsed / EASE_IN_SECONDS);
      this.at = (this.at + (this.options.speed * ease * this.ringSlow() * step) / this.zoom) % this.length;
      this.view = this.ringPoint();
    }
    if (this.glide) {
      const k = Math.min(1, (performance.now() - this.glide.since) / 1000 / GLIDE_SECONDS);
      this.zoom = this.glide.from + (this.glide.to - this.glide.from) * (0.5 - Math.cos(Math.PI * k) / 2);
      if (k >= 1) this.glide = null;
    }
    this.apply();
  }

  /**
   * Rides along with the train being followed, a little behind it so it leads the picture and the
   * picture doesn't jolt as it stops and starts, and leaning towards the trains round it so as many
   * are in view as can be. After a while, at its next stop, or sooner once it is out on its own, it
   * moves on to a busier train of the other kind that is under way, panning across to it.
   */
  private followTrains(dt: number): void {
    const follow = this.follow!;
    let train = this.world.trains.find((t) => t.id === follow.id);
    const held = this.elapsed - follow.since;
    const stopped = train ? train.status !== "running" : true;
    const company = train ? this.company(train) : null;
    this.alone = company && company.trains > 0 ? 0 : this.alone + dt;
    const lonely = held > ALONE_LEAST_SECONDS && this.alone > ALONE_SECONDS;
    if (!train || train.status === "away" || held > FOLLOW_MOST_SECONDS || (held > FOLLOW_SECONDS && stopped) || lonely) {
      const next = this.nextTrain(train?.kind ?? "freight");
      if (next && next.id !== train?.id) {
        const distance = Math.hypot(...pointDelta(trainPoint(this.world, this.renderer.motion.drawn(next)), this.view)) * this.zoom;
        this.follow = { id: next.id, since: this.elapsed, pan: { from: { ...this.view }, seconds: Math.min(PAN_MOST_SECONDS, Math.max(PAN_LEAST_SECONDS, distance / PAN_PX_PER_SECOND)) } };
        this.followed.push(next.id);
        if (this.followed.length > RECENT_TRAINS) this.followed.shift();
        this.alone = 0;
        train = next;
      } else if (train) follow.since = this.elapsed;
    }
    if (!train) return;
    // Part way towards the trains round it, eased so one coming into view doesn't jerk the picture.
    const own = trainPoint(this.world, this.renderer.motion.drawn(train));
    const round = (train.id === follow.id ? company : null) ?? this.company(train);
    const lean = round.trains > 0 ? { x: (round.middle.x - own.x) * LEAN, y: (round.middle.y - own.y) * LEAN } : { x: 0, y: 0 };
    const settle = 1 - Math.exp(-dt / LEAN_SECONDS);
    this.lean = { x: this.lean.x + (lean.x - this.lean.x) * settle, y: this.lean.y + (lean.y - this.lean.y) * settle };
    const target = { x: own.x + this.lean.x, y: own.y + this.lean.y };
    const pan = this.follow!.pan;
    if (pan) {
      const k = Math.min(1, (this.elapsed - this.follow!.since) / pan.seconds);
      const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      this.view = { x: pan.from.x + (target.x - pan.from.x) * e, y: pan.from.y + (target.y - pan.from.y) * e };
      if (k >= 1) this.follow!.pan = null;
      return;
    }
    // Eased in at the start, then a short lag behind the train.
    const ease = smoothstep(this.elapsed / EASE_IN_SECONDS);
    const pull = (1 - Math.exp(-dt / FOLLOW_LAG_SECONDS)) * Math.max(0.05, ease);
    this.view = { x: this.view.x + (target.x - this.view.x) * pull, y: this.view.y + (target.y - this.view.y) * pull };
  }

  /**
   * The next train to follow: of the other kind than `kind` if one is under way, not followed lately,
   * and of those the one with most else in the picture round it (other trains, a town), less a little for
   * each screen's width of panning to get there.
   */
  private nextTrain(kind: "passenger" | "freight"): Train | null {
    const own = this.world.trains.filter((t) => !t.railway && t.status !== "away" && t.path.length > 0);
    const moving = own.filter((t) => t.status === "running");
    const fresh = moving.filter((t) => !this.followed.includes(t.id));
    const pool = [fresh.filter((t) => t.kind !== kind), fresh, moving].find((list) => list.length > 0) ?? [];
    const here = this.follow ? this.view : toScreen(this.biggestTown().x + 0.5, this.biggestTown().y + 0.5);
    const w = this.canvas.clientWidth / (this.glide?.to ?? this.zoom);
    let best: Train | null = null;
    let score = -Infinity;
    for (const train of pool) {
      const at = trainPoint(this.world, this.renderer.motion.drawn(train));
      const round = this.company(train);
      const s = round.trains + (round.town ? 1 : 0) - Math.hypot(...pointDelta(at, here)) / w;
      if (s > score) {
        score = s;
        best = train;
      }
    }
    return best;
  }

  /**
   * What is in the picture round `train`, about the middle of the screen at the zoom it will be seen
   * at: how many other trains (and their middle), and whether a town.
   */
  private company(train: Train): { trains: number; middle: { x: number; y: number }; town: boolean } {
    const zoom = this.glide?.to ?? this.zoom;
    const w = (this.canvas.clientWidth / zoom) * 0.4;
    const h = (this.canvas.clientHeight / zoom) * 0.35;
    const at = trainPoint(this.world, this.renderer.motion.drawn(train));
    const near = (p: { x: number; y: number }) => Math.abs(p.x - at.x) < w && Math.abs(p.y - at.y) < h;
    const others = this.world.trains
      .filter((t) => t.id !== train.id && !t.railway && t.status !== "away" && t.path.length > 0)
      .map((t) => trainPoint(this.world, this.renderer.motion.drawn(t)))
      .filter(near);
    const middle = others.length === 0 ? at : { x: others.reduce((s, p) => s + p.x, 0) / others.length, y: others.reduce((s, p) => s + p.y, 0) / others.length };
    return { trains: others.length, middle, town: this.world.towns.some((t) => near(toScreen(t.x + 0.5, t.y + 0.5))) };
  }

  private biggestTown(): { x: number; y: number } {
    const towns = this.world.towns;
    if (towns.length === 0) return { x: this.world.width / 2, y: this.world.height / 2 };
    return towns.reduce((a, b) => (this.world.population(b) > this.world.population(a) ? b : a));
  }

  private ringPoint(): { x: number; y: number } {
    const i = Math.floor(this.at / SAMPLE_PX);
    const a = this.table[i % this.table.length]!;
    const b = this.table[(i + 1) % this.table.length]!;
    const k = this.at / SAMPLE_PX - i;
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  }

  private ringSlow(): number {
    return this.table[Math.floor(this.at / SAMPLE_PX) % this.table.length]!.slow;
  }

  /**
   * Puts what the camera is on where the layout wants it: between the title and Begin, a little low
   * (lower on an upright phone, right of the title on one on its side); in beat 2, as the title moves up
   * and the choices come in below, about the middle, so the train isn't behind them.
   */
  private apply(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const phone = matchMedia(PHONE).matches;
    const raised = this.raisedAt === null ? 0 : smoothstep((performance.now() - this.raisedAt) / RAISE_MS);
    const [fx, fy] = phone && w > h ? [0.68, 0.55] : phone ? [0.5, 0.62 - 0.12 * raised] : [0.5, 0.58 - 0.09 * raised];
    const view = this.inside(w, h, fx, fy);
    const cam = this.renderer.camera;
    cam.scale.set(this.zoom);
    cam.position.set(w * fx - view.x * this.zoom, h * fy - view.y * this.zoom);
  }

  /**
   * The camera's point moved as little as it takes for the whole screen to be over the map, so a train
   * or town near the map's edge isn't shown beside the dark beyond it. In view space (the map's own
   * diamond, turned to the screen) each half of the test is a range: the point is clamped into both.
   */
  private inside(w: number, h: number, fx: number, fy: number): { x: number; y: number } {
    const size = Math.min(this.world.width, this.world.height);
    const [hw, hh] = [TILE_W / 2, TILE_H / 2];
    // The screen's edges from the point, in pixels at scale 1.
    const left = (-fx * w) / this.zoom;
    const right = ((1 - fx) * w) / this.zoom;
    const top = (-fy * h) / this.zoom;
    const bottom = ((1 - fy) * h) / this.zoom;
    // u = 2 × the view's x, v = 2 × its y: each must stay within 0 and twice the map's size over the screen.
    const clamp = (value: number, low: number, high: number) => (low > high ? (low + high) / 2 : Math.min(high, Math.max(low, value)));
    const a = this.view.x / hw;
    const b = this.view.y / hh;
    const u = clamp(a + b, -(left / hw + top / hh), 2 * size - (right / hw + bottom / hh));
    const v = clamp(b - a, -(top / hh - right / hw), 2 * size - (bottom / hh - left / hw));
    return { x: ((u - v) / 2) * hw, y: ((u + v) / 2) * hh };
  }
}

/** The middle of a train, in pixels at scale 1: pass it the train as drawn, so the camera rides with it smoothly. */
function trainPoint(world: World, train: Train): { x: number; y: number } {
  const g = pointBehindHead(world.width, train, ((train.cars + 1) * CAR_LENGTH) / 2);
  return toScreen(g.x, g.y);
}

function pointDelta(a: { x: number; y: number }, b: { x: number; y: number }): [number, number] {
  return [a.x - b.x, a.y - b.y];
}

/**
 * The scenery's zoom in beat 1 and beat 2: out far enough for two or three lines to be in view at once,
 * so there are several trains in the picture, not one crossing the fields. A phone's engines draw
 * plainer at its zoom (below the renderer's 0.7), which is fine at that size.
 */
const ZOOM = { desktop: [0.72, 0.8], phone: [0.52, 0.58] } as const;
/** Real seconds the camera stays with a train before moving on at its next stop, and at the most. */
const FOLLOW_SECONDS = 12;
const FOLLOW_MOST_SECONDS = 24;
/** A train out on its own this long, once followed this long, is left for a busier one (real seconds). */
const ALONE_SECONDS = 3;
const ALONE_LEAST_SECONDS = 6;
/** How far towards the middle of the trains round it the camera leans, and how quickly, as a time constant in real seconds. */
const LEAN = 0.45;
const LEAN_SECONDS = 2;
/** How far behind its train the camera rides, as a time constant in real seconds. */
const FOLLOW_LAG_SECONDS = 0.7;
/** A pan across to the next train: about this many screen pixels a second, within these times. */
const PAN_PX_PER_SECOND = 700;
const PAN_LEAST_SECONDS = 1.5;
const PAN_MOST_SECONDS = 4;
/** How long the picture's point takes to rise in beat 2: as long as the frame takes to open (style.css). */
const RAISE_MS = 1400;
/** Trains the camera won't go back to straight away. */
const RECENT_TRAINS = 6;

/** Spline steps between two towns before the path is resampled. */
const FINE_STEPS = 96;
/** The path's resolution, in pixels at scale 1. */
const SAMPLE_PX = 4;
/** The camera slows within this many tiles of a town's centre. */
const SLOW_TILES = 6;
const EASE_IN_SECONDS = 3;
const GLIDE_SECONDS = 10;
/** With fewer than three towns the camera circles their middle at this radius, in tiles. */
const CIRCLE_TILES = 12;
/**
 * The path passes each town this far out from the towns' middle, not over its centre: towns stand
 * near the edges of a big map, and a camera on one there shows as much of the dark beyond the map as
 * of the town. The town is still well in view.
 */
const RING_PULL = 0.85;

/** The camera's way round, in grid space: near the town centres, in order round their middle, from the most populous. */
function ring(world: World): Array<{ x: number; y: number }> {
  const towns = world.towns;
  const middle =
    towns.length > 0
      ? { x: towns.reduce((s, t) => s + t.x + 0.5, 0) / towns.length, y: towns.reduce((s, t) => s + t.y + 0.5, 0) / towns.length }
      : { x: world.width / 2, y: world.height / 2 };
  if (towns.length < 3) {
    return Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * 2 * Math.PI;
      return { x: middle.x + CIRCLE_TILES * Math.cos(a), y: middle.y + CIRCLE_TILES * Math.sin(a) };
    });
  }
  // In order round the middle as seen on screen, so the ring has no seam.
  const centre = toScreen(middle.x, middle.y);
  const points = towns.map((t) => ({ town: t, p: toScreen(t.x + 0.5, t.y + 0.5) }));
  points.sort((a, b) => Math.atan2(a.p.y - centre.y, a.p.x - centre.x) - Math.atan2(b.p.y - centre.y, b.p.x - centre.x));
  const biggest = points.reduce((best, q, i) => (world.population(q.town) > world.population(points[best]!.town) ? i : best), 0);
  return [...points.slice(biggest), ...points.slice(0, biggest)].map(({ town }) => ({
    x: middle.x + (town.x + 0.5 - middle.x) * RING_PULL,
    y: middle.y + (town.y + 0.5 - middle.y) * RING_PULL,
  }));
}

/** A centripetal Catmull-Rom spline from p1 to p2 at `u` (0–1), shaped by p0 and p3: no loops or cusps between close points. */
function catmullRom(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  u: number,
): { x: number; y: number } {
  const knot = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(1e-3, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
  const t0 = 0;
  const t1 = t0 + knot(p0, p1);
  const t2 = t1 + knot(p1, p2);
  const t3 = t2 + knot(p2, p3);
  const t = t1 + (t2 - t1) * u;
  const mix = (a: { x: number; y: number }, b: { x: number; y: number }, ta: number, tb: number) => ({
    x: ((tb - t) * a.x + (t - ta) * b.x) / (tb - ta),
    y: ((tb - t) * a.y + (t - ta) * b.y) / (tb - ta),
  });
  const a1 = mix(p0, p1, t0, t1);
  const a2 = mix(p1, p2, t1, t2);
  const a3 = mix(p2, p3, t2, t3);
  const b1 = mix(a1, a2, t0, t2);
  const b2 = mix(a2, a3, t1, t3);
  return mix(b1, b2, t1, t2);
}

/** What the intro is drawn over once the world is there. */
interface Scene {
  world: World;
  renderer: Renderer;
  controller: Controller;
  hud: Hud;
  ui: UiState;
  /** Why a saved game couldn't be read, under the choices. */
  problem: string | null;
  /** The saved game is continued: unpause, and welcome the player back. */
  onContinue: () => void;
}

export class Intro {
  private readonly root: HTMLElement;
  private readonly html = document.documentElement;
  private readonly mounted = performance.now();
  private readonly saved: boolean;
  private readonly sound: Sound;
  private readonly el: {
    dateline: HTMLElement;
    dateFirst: HTMLElement;
    play: HTMLButtonElement;
    more: HTMLButtonElement;
    resume: HTMLButtonElement;
    fresh: HTMLButtonElement;
    problem: HTMLElement;
    caption: HTMLElement;
    track: HTMLElement;
    music: HTMLButtonElement;
  };
  private scene: Scene | null = null;
  private camera: IntroCamera | null = null;
  /** When the first gesture came (performance.now()), once it has. */
  private begunAt: number | null = null;
  private ready = false;
  private dialog = false;
  /** Continued: the game is the player's again. */
  private done = false;
  /** Leaving the page for a game: no intro_end. */
  private gone = false;
  /** More ways to play was pressed before the HUD was built. */
  private wantsDialog = false;
  private frames = 0;
  private sinceCaption = 0;
  private sinceWatch = 0;
  private readonly watch = new JamWatch();
  /** Trains taken off the scenery by the jam watch. */
  private jams = 0;
  private trackTitle: string | null = null;
  private readonly reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(opts: { saved: boolean; sound: Sound; play: () => void }) {
    this.root = document.getElementById("intro")!;
    this.saved = opts.saved;
    this.sound = opts.sound;
    // index.html decides first; a link that turned out to lead nowhere (?campaign=99), or a save read differently, is put right here.
    this.html.classList.add("intro");
    this.html.classList.toggle("intro-saved", opts.saved);
    this.html.classList.toggle("intro-quiet", !opts.sound.music);
    const find = <T extends HTMLElement>(selector: string) => this.root.querySelector<T>(selector)!;
    this.el = {
      dateline: find(".intro-dateline"),
      dateFirst: find(".intro-date-first"),
      play: find(".intro-play"),
      more: find(".intro-more"),
      resume: find(".intro-continue"),
      fresh: find(".intro-new"),
      problem: find(".intro-problem"),
      caption: find(".intro-caption-text"),
      track: find(".intro-track"),
      music: find(".intro-music"),
    };

    // Play: the next campaign map, or the steel mission once it is open.
    const progress = campaignProgress();
    const finale = levelOpen(CAMPAIGN.length, progress);
    const level = nextLevel(progress);
    this.el.play.querySelector(".intro-sub")!.textContent = finale ? `The ${MISSIONS.steel.name.toLowerCase()}` : `${mapNumber(level)} · ${CAMPAIGN[level]!.name}`;
    this.el.play.onclick = () => {
      this.click("play", finale ? "steel" : level + 1);
      this.leaving();
      opts.play();
    };
    this.el.more.onclick = () => {
      this.click("more");
      this.openDialog();
    };
    this.el.resume.onclick = () => {
      if (!this.scene) return;
      this.click("continue");
      this.dismiss();
      this.scene.onContinue();
    };
    this.el.fresh.onclick = () => {
      if (!this.scene) return;
      this.click("new");
      this.openDialog();
    };
    this.el.music.onclick = () => {
      this.sound.setMusic(!this.sound.music);
      this.showCredit();
    };
    // Where the browser lets the page play before any tap, the credit and the switch show on the poster too.
    this.sound.onPlaying = () => this.showCredit();
    this.showCredit();

    // Beat 1: a tap anywhere, or a key, begins.
    this.root.addEventListener("pointerdown", (e) => {
      const target = e.target as Element;
      // The music switch on the poster is the one tap that doesn't begin.
      if (target.closest(".intro-credit")) return;
      if (this.begunAt === null && !this.saved) this.begin(target.closest(".intro-begin-button") ? "button" : "tap");
    });
    this.root.querySelector<HTMLButtonElement>(".intro-begin-button")!.onclick = () => this.begin("button");
    // Keys stop here while the intro is up, so the game's shortcuts don't reach the map behind; Sound's own
    // listener on the window still hears them, to start the music.
    addEventListener(
      "keydown",
      (e) => {
        if (this.done || e.key === "Tab") return;
        if (this.dialog) {
          // The dialog's own keys work as ever, but Space isn't the game's pause behind it: the map stays as it is.
          if (e.key === " " && !(e.target instanceof Element && e.target.closest("input, textarea, select"))) e.stopPropagation();
          return;
        }
        e.stopPropagation();
        if (this.begunAt !== null || this.saved || IGNORED_KEYS.has(keyOf(e))) return;
        // Enter or Space on Begin presses it as well: keep the page from scrolling.
        if (e.key === " ") e.preventDefault();
        this.begin("key");
      },
      { capture: true },
    );

    telemetry.track("intro_view", {
      saved: this.saved,
      touch: matchMedia("(pointer: coarse)").matches,
      screen: `${innerWidth}x${innerHeight}`,
      ref: telemetry.source.ref,
      via: telemetry.source.via,
      referrer: telemetry.source.referrer,
      music: this.sound.music,
    });
    // The client says when the page is left only once the game has started it (telemetry.start); the intro may be left before.
    addEventListener("pagehide", () => {
      if (this.gone || this.done) return;
      this.gone = true;
      telemetry.track("intro_end", { stage: this.stage, seconds: seconds(this.mounted), saved: this.saved, ready: this.ready, jams: this.jams });
      telemetry.flush();
    });
    setTimeout(() => {
      if (!this.ready) this.el.caption.textContent = "Laying out the railroad… almost there";
    }, SLOW_LOAD_MS);
  }

  /** Whether the intro still owns the page: until the saved game is continued. */
  get active(): boolean {
    return !this.done;
  }

  get stage(): IntroStage {
    if (this.dialog) return "dialog";
    if (this.begunAt !== null || this.saved) return "choices";
    return this.ready ? "poster" : "loading";
  }

  /**
   * The world has arrived: the scenery behind a first visit, or the saved game (paused). The map fades in
   * after its first frame (see frame).
   */
  attach(world: World, renderer: Renderer, controller: Controller, hud: Hud, ui: UiState, opts: { problem: string | null; onContinue: () => void; focus?: { x: number; y: number } }): void {
    this.scene = { world, renderer, controller, hud, ui, problem: opts.problem, onContinue: opts.onContinue };
    const phone = matchMedia(PHONE).matches;
    this.camera = new IntroCamera(
      world,
      renderer,
      document.querySelector("#game canvas")!,
      this.saved
        ? { mode: "ring", speed: 8, zoom: Math.min(1.1, Math.max(0.75, renderer.camera.scale.x)), still: this.reduced, ...(opts.focus ? { from: opts.focus } : {}) }
        : { mode: "trains", speed: 14, zoom: phone ? ZOOM.phone[0] : ZOOM.desktop[0], still: this.reduced },
    );
    if (this.begunAt !== null) this.camera.glideTo(phone ? ZOOM.phone[1] : ZOOM.desktop[1], this.begunAt);
    if (this.saved) {
      this.el.resume.querySelector(".intro-sub")!.textContent = hud.summary();
      for (const b of [this.el.resume, this.el.fresh]) b.removeAttribute("aria-disabled");
    }
    if (opts.problem) {
      this.el.problem.textContent = opts.problem;
      this.el.problem.hidden = false;
    }
    // Begun while the map was laid out: the dateline can name the railroad now.
    if (this.begunAt !== null && performance.now() - this.begunAt >= DATELINE_SWAP_MS) this.swapDateline(this.datelineName());
    if (this.wantsDialog) this.openDialog();
  }

  /** Each frame, before the map is drawn: the camera, and now and then the caption and the jam watch. */
  frame(dt: number): void {
    if (this.done || !this.scene || !this.camera) return;
    // The first frame has been drawn by the time the second comes: fade the map in.
    if (++this.frames === 2) {
      this.ready = true;
      this.root.classList.add("ready");
      this.updateCaption();
    }
    // Under the New game dialog the picture holds still, until Back.
    if (this.dialog) return;
    this.camera.update(dt);
    this.sinceCaption += dt;
    if (this.sinceCaption >= CAPTION_SECONDS) {
      this.sinceCaption = 0;
      this.updateCaption();
    }
    // Only the scenery is watched: a saved game's trains are the player's.
    this.sinceWatch += dt;
    if (!this.saved && this.sinceWatch >= WATCH_SECONDS) {
      this.sinceWatch = 0;
      const stuck = this.watch.check(this.scene.world);
      if (stuck !== null && this.scene.world.removeTrain(stuck).ok) this.jams++;
    }
  }

  /** A track has started: the credit names it while the intro is up. */
  credit(track: Track): void {
    this.trackTitle = track.title;
    this.showCredit();
  }

  /** The page is going to a game (Play, or Start in the dialog): no intro_end. */
  leaving(): void {
    this.gone = true;
    this.sound.leaveForGame();
  }

  /** Beat 2 (first visits): the frame opens, the music starts, the choices come. */
  private begin(how: "button" | "tap" | "key"): void {
    if (this.begunAt !== null || this.saved) return;
    this.begunAt = performance.now();
    this.root.classList.add("begun");
    telemetry.track("intro_begin", { seconds: seconds(this.mounted), ready: this.ready, how });
    this.camera?.glideTo(matchMedia(PHONE).matches ? ZOOM.phone[1] : ZOOM.desktop[1], this.begunAt);
    setTimeout(() => this.swapDateline(this.scene ? this.datelineName() : `${SCENERY_DATE} · A railroad game`), this.reduced ? 0 : DATELINE_SWAP_MS);
    setTimeout(() => this.el.play.focus({ preventScroll: true }), this.reduced ? 300 : CHOICES_MS);
  }

  private datelineName(): string {
    return `${railroadName(this.scene!.world)} · ${SCENERY_DATE}`;
  }

  /** Crossfades the dateline to `text`. */
  private swapDateline(text: string): void {
    if (this.el.dateFirst.textContent === text) return;
    this.el.dateline.classList.add("swapping");
    setTimeout(() => {
      this.el.dateFirst.textContent = text;
      this.el.dateline.classList.remove("swapping");
    }, 200);
  }

  /**
   * The caption under the picture: once the choices are up, the town the camera is passing, else the
   * train it is with; before them, or with neither, the railway at work.
   */
  private updateCaption(): void {
    const { world } = this.scene!;
    const later = this.begunAt !== null || this.saved;
    const town = later ? this.camera!.nearTown(CAPTION_TOWN_TILES) : null;
    const train = later && !this.saved ? this.camera!.following : null;
    const text = town
      ? `${town.name} · ${world.population(town).toLocaleString("en-US")} people`
      : train
        ? trainLine(world, train)
        : this.saved
          ? ""
          : `${SCENERY_DATE} · ${trafficLine(world)}`;
    const caption = this.el.caption;
    if (caption.textContent === text || caption.classList.contains("fading")) return;
    // A town comes and goes slowly; the loading line gives way quickly.
    const ms = this.begunAt !== null ? 600 : 300;
    caption.style.transitionDuration = `${ms / 2}ms`;
    caption.classList.add("fading");
    setTimeout(() => {
      caption.textContent = text;
      caption.classList.remove("fading");
    }, ms / 2);
  }

  /**
   * The music credit and its switch: the track playing while the music is on, and Music off or Music on.
   * In beat 1 they only show once the music is heard (`intro-playing`), in place of the "with music" hint.
   */
  private showCredit(): void {
    const on = this.sound.music;
    this.el.track.textContent = on && this.trackTitle ? `♪ ${this.trackTitle} · ${ARTIST}` : "";
    this.el.music.textContent = on ? "Music off" : "Music on";
    this.html.classList.toggle("intro-quiet", !on);
    this.html.classList.toggle("intro-playing", this.sound.playing || (!on && this.heard));
    if (this.sound.playing) this.heard = true;
  }

  /** Whether the music has been heard on the poster: switched off there, the switch stays to turn it back on. */
  private heard = false;

  /** More ways to play (or New game with a save): the New game dialog, with Back to return here. */
  private openDialog(): void {
    const scene = this.scene;
    if (!scene) {
      // The HUD isn't built until the map is: it opens as soon as it is.
      this.wantsDialog = true;
      this.el.more.querySelector(".intro-label")!.textContent = "More ways to play …";
      return;
    }
    this.wantsDialog = false;
    this.el.more.querySelector(".intro-label")!.textContent = "More ways to play";
    this.dialog = true;
    this.root.hidden = true;
    const openedAt = performance.now();
    scene.hud.showScenario({
      saved: this.saved,
      problem: this.saved ? null : scene.problem,
      back: () => {
        this.dialog = false;
        this.root.hidden = false;
        this.click("back");
        // The camera carries on where it stopped, its zoom glide too.
        this.camera?.hold(performance.now() - openedAt);
        // The scenery runs again; a saved game stays paused until it is continued, whatever was pressed in the dialog.
        scene.ui.paused = this.saved;
      },
      ...(this.saved
        ? {
            resume: () => {
              this.dialog = false;
              this.click("continue");
              this.dismiss(false);
              scene.onContinue();
            },
          }
        : {}),
    });
  }

  /** Continue: the intro fades (unless the dialog has already put it out of sight) and the game is the player's. */
  private dismiss(fade = true): void {
    this.done = true;
    const end = () => {
      this.root.hidden = true;
      this.html.classList.remove("intro", "intro-saved", "intro-quiet", "intro-playing");
    };
    if (!fade) return end();
    this.root.classList.add("leaving");
    setTimeout(end, 400);
  }

  private click(button: "play" | "more" | "back" | "continue" | "new", level: number | "steel" | null = null): void {
    telemetry.track("intro_click", { button, seconds: seconds(this.mounted), ready: this.ready, saved: this.saved, level, jams: this.jams });
  }
}
