import { AlphaFilter, Filter, GlProgram, Graphics, UniformGroup, defaultFilterVert } from "pixi.js";
import { RATING_GOOD } from "../sim/economy";
import { calledAt } from "../sim/status";
import { minuteOfDay } from "../sim/time";
import type { Station, World } from "../sim/world";
import { NIGHT_TINT, duskShift, multiply, skyTint } from "./daylight";
import { project, toScreen, toView, viewBox, viewTurns } from "./iso";
import { hash32, unit } from "./people";

/**
 * Streets lighting up at dusk. Platform lamps come on first; then the windows of a served town
 * light building by building over about twenty game minutes, out from its station; a town no train
 * of yours serves lights late and scattered, and stays darker all night. Winter evenings come
 * earlier and summer ones later (see duskShift).
 *
 * The night drawing of the buildings is still baked once (renderer.ts): each building's turn to
 * light (its "code", 0–63) is written into the blue of its lit panes, and while dusk fades the
 * night drawing in, one filter pass over it reads the code back and shows each pane dark glass
 * until its turn. Lights can never glow through a nearer building, since the bake already drew
 * that building over them, and no shapes are added to the scene for them. At full night, and
 * whenever dusk isn't running, nothing here costs anything.
 */

export type Tier = "dark" | "dim" | "lit" | "bright";
/** A building's place in the evening: its turn to light (0–47 out from the station, 48–63 late and scattered) and its town's tier. */
export interface Lamp {
  code: number;
  tier: Tier;
}

/**
 * Game minutes into the dusk fade the first windows light: by then the light is down to about three
 * quarters, so the street visibly lights up against the dark rather than over a daylit town.
 */
const LIGHTS_AFTER = 80;
/** Game minutes the served wave takes from the platforms to a town's edge. */
const SPREAD = 20;
/** A town with no service starts this long after the wave, and takes LATE_SPREAD to light. */
const LATE_START = 20;
const LATE_SPREAD = 30;
/** Each pane, and each lamp, warms up over this long, in game minutes. */
const PANE_RAMP = 1.5;
const LAMP_RAMP = 3;
/** An upgraded station's canopy: its posts' colour, and how high it stands (the lamps hang from it). */
export const CANOPY_POST = 0x4d5862;
export const CANOPY_HEIGHT = 14;
const LAMP_POST = 12;
const LAMP_HEAD = 0xffe2a0;
/** Below this zoom a lamp's post and head are under a pixel: only its glow shows, and each town glows as a whole. */
const LAMP_DETAIL_ZOOM = 0.35;
/** Where on the platform a lamp's pool of light lies, as a share of its width from the back: over the waiting crowd (people.ts). */
const POOL_ACROSS = 0.84;
/** A town's glow over the map at night, by how well you serve it: a served town reads brighter from afar. */
const TOWN_GLOW: Readonly<Record<Tier, number>> = { dark: 0, dim: 0.1, lit: 0.2, bright: 0.26 };
const TOWN_GLOW_COLOR = 0xffd27a;
/** The glass of an unlit window at night, as the bake paints it. */
const GLASS = multiply(0x7ea7c9, NIGHT_TINT);
const TIERS: readonly Tier[] = ["dark", "dim", "lit", "bright"];

/** When the evening's lights come on in `month` (-1 with seasons off), in minutes of the day: the dusk fade's start, the platform lamps, and the first windows. */
export function duskTimes(month: number): { duskStart: number; lampsOn: number; lightsOn: number } {
  const duskStart = 17 * 60 + duskShift(month);
  const lightsOn = duskStart + LIGHTS_AFTER;
  return { duskStart, lampsOn: lightsOn - 6, lightsOn };
}

/** How far the served wave has come at `minute`: 0 at the platforms, 1 at the town's edge; all lit after midnight. */
export function wave(minute: number, month: number): number {
  const m = minuteOfDay(minute);
  return m < 12 * 60 ? 99 : (m - duskTimes(month).lightsOn) / SPREAD;
}

/** How far the lighting of the towns without service has come at `minute`, 0 to 1. */
export function late(minute: number, month: number): number {
  const m = minuteOfDay(minute);
  return m < 12 * 60 ? 99 : (m - duskTimes(month).lightsOn - LATE_START) / LATE_SPREAD;
}

/**
 * A served building's turn to light, 0–47: by its distance `d` from the town's nearest platform
 * over the town's reach `reach`, with a little `jitter` (0–1) so the wave never steps in rings.
 */
export function orderCode(d: number, reach: number, jitter: number): number {
  const r = Math.min(1, d / reach);
  return Math.round(47 * Math.max(0, Math.min(1, 0.75 * r + 0.25 * jitter)));
}

/** Where a town stands, for lighting: its tier and what its codes were worked out from. */
interface TownLight {
  tier: Tier;
  /** Lit and bright swap only after two hourly checks in the new band. */
  pending: Tier | null;
  count: number;
  key: string;
}

/**
 * Each town's tier, from the same tests the status markers use (see townIssue): no station or no
 * train of yours calling, dark; trains that go to no other town, dim; served, lit, and bright once
 * its service is Good. The rival's and the railway's trains don't count. Each building tile's code
 * is kept here; a town whose tier or platforms change has its night drawing redone.
 */
export class LightPlan {
  private codes = new Uint8Array(0);
  private tiers = new Uint8Array(0);
  private readonly towns = new Map<number, TownLight>();
  private version = -1;
  private buildings = -1;
  private hour = -1;

  /** Brings the plan up to date with the map; `dirty` is told the tile box of each town whose lights changed. */
  refresh(world: World, dirty: (x0: number, y0: number, x1: number, y1: number) => void): void {
    const hour = Math.floor(world.time / 60);
    if (world.version === this.version && world.buildingsVersion === this.buildings && hour === this.hour) return;
    const hourly = hour !== this.hour;
    this.version = world.version;
    this.buildings = world.buildingsVersion;
    this.hour = hour;
    const { width, height } = world;
    if (this.codes.length !== width * height) {
      this.codes = new Uint8Array(width * height);
      this.tiers = new Uint8Array(width * height);
      this.towns.clear();
    }
    this.codes.fill(255);
    const calls = calledAt(world);
    const links = world.links();
    const platforms = new Map<number, number[]>();
    for (const s of world.stations.values()) {
      if (s.kind !== "passenger" || s.townId === null) continue;
      const list = platforms.get(s.townId) ?? [];
      list.push(...s.tiles);
      platforms.set(s.townId, list);
    }
    const businessesOf = new Map<number, World["businesses"]>();
    for (const b of world.businesses) businessesOf.set(b.townId, [...(businessesOf.get(b.townId) ?? []), b]);
    for (const town of world.towns) {
      const stations = [...world.stations.values()].filter((s) => s.kind === "passenger" && s.townId === town.id);
      const now: Tier =
        stations.length === 0 || !stations.some((s) => calls.has(s.id))
          ? "dark"
          : !links.get(town.id)?.size
            ? "dim"
            : town.rating !== null && town.rating >= RATING_GOOD
              ? "bright"
              : "lit";
      let state = this.towns.get(town.id);
      if (!state) {
        state = { tier: now, pending: null, count: 0, key: "" };
        this.towns.set(town.id, state);
      } else if (now !== state.tier) {
        const band = (t: Tier) => t === "lit" || t === "bright";
        if (!band(now) || !band(state.tier)) {
          state.tier = now;
          state.pending = null;
        } else if (hourly) {
          // Lit and bright follow the rating, which wavers: only a change that holds for two checks shows.
          state.count = state.pending === now ? state.count + 1 : 1;
          state.pending = now;
          if (state.count >= 2) {
            state.tier = now;
            state.pending = null;
          }
        }
      } else state.pending = null;
      const tier = state.tier;
      const tiles = platforms.get(town.id) ?? [];
      const px = tiles.map((t) => t % width);
      const py = tiles.map((t) => Math.floor(t / width));
      const distance = (tile: number) => {
        const x = tile % width;
        const y = Math.floor(tile / width);
        let best = Infinity;
        for (let k = 0; k < px.length; k++) best = Math.min(best, Math.max(Math.abs(x - px[k]!), Math.abs(y - py[k]!)));
        return best;
      };
      const businesses = businessesOf.get(town.id) ?? [];
      let maxD = 0;
      if (tier !== "dark") {
        for (const t of town.buildings) maxD = Math.max(maxD, distance(t));
      }
      // Quantised, so a town growing by a house rarely moves everyone's turn.
      const reach = Math.max(8, 4 * Math.ceil(maxD / 4));
      const code = (tile: number, d: number) => (tier === "dark" ? 48 + (hash32(tile, 0x12) % 16) : orderCode(d, reach, unit(hash32(tile, 0x11))));
      const tierIndex = TIERS.indexOf(tier);
      let [x0, y0, x1, y1] = [width, height, -1, -1];
      const mark = (tile: number, c: number) => {
        this.codes[tile] = c;
        this.tiers[tile] = tierIndex;
        const x = tile % width;
        const y = Math.floor(tile / width);
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      };
      for (const t of town.buildings) if (world.buildingOf[t] === town.id) mark(t, code(t, tier === "dark" ? 0 : distance(t)));
      for (const b of businesses) {
        // A business lights all at once, at its nearest tile's turn.
        const c = code(b.tiles[0]!, tier === "dark" ? 0 : Math.min(...b.tiles.map(distance)));
        for (const t of b.tiles) mark(t, c);
      }
      const key = `${tier}:${reach}:${tiles.join(",")}`;
      if (key !== state.key) {
        state.key = key;
        if (x1 >= 0) dirty(x0 - 1, y0 - 1, x1 + 2, y1 + 2);
      }
    }
  }

  /** The lighting of the building on `tile`, if a town has one there. */
  lampFor(tile: number): Lamp | undefined {
    const code = this.codes[tile];
    if (code === undefined || code === 255) return undefined;
    return { code, tier: TIERS[this.tiers[tile]!]! };
  }

  tierOf(townId: number): Tier | undefined {
    return this.towns.get(townId)?.tier;
  }
}

const FRAGMENT = `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform float uAlpha;
uniform float uWave;
uniform float uLate;
uniform float uRampW;
uniform float uRampL;
uniform float uEvening;
uniform vec3 uGlass;

void main()
{
    vec4 c = texture(uTexture, vTextureCoord);
    // Only a lit pane is full red with a warm green: everything else in the night drawing is darkened.
    bool pane = c.a > 0.996 && c.r > 0.996 && c.g > 0.75;
    if (!pane) { finalColor = c * uAlpha; return; }
    float q = floor(c.b * 255.0 + 0.5) - 96.0;
    float on = q < 48.0 ? clamp((uWave - q / 47.0) * uRampW, 0.0, 1.0)
                        : clamp((uLate - (q - 48.0) / 15.0) * uRampL, 0.0, 1.0);
    // A lit window shows clearly while the night is still faint; at dawn it fades out with the night.
    float a = uEvening > 0.5 ? min(1.0, 0.6 + 1.4 * uAlpha) : min(1.0, 2.5 * uAlpha);
    // Incandescent bulbs warm up: orange first, then their own colour.
    vec3 warm = mix(vec3(1.0, 0.69, 0.44), c.rgb, smoothstep(0.0, 1.0, on));
    vec3 lit = warm * a;
    vec3 glass = uGlass * uAlpha;
    finalColor = vec4(mix(glass, lit, on), mix(uAlpha, a, on));
}
`;

/**
 * The one pass that fades the night drawing in at dusk and dawn (as an AlphaFilter would) and lights
 * each pane in its turn. WebGL only; elsewhere Lights keeps a plain AlphaFilter and every window
 * lights at once, as before.
 */
export class DuskFilter extends Filter {
  private readonly u: { uAlpha: number; uWave: number; uLate: number; uRampW: number; uRampL: number; uEvening: number; uGlass: Float32Array };

  constructor() {
    const uniforms = new UniformGroup({
      uAlpha: { value: 0, type: "f32" },
      uWave: { value: 0, type: "f32" },
      uLate: { value: 0, type: "f32" },
      uRampW: { value: SPREAD / PANE_RAMP, type: "f32" },
      uRampL: { value: LATE_SPREAD / PANE_RAMP, type: "f32" },
      uEvening: { value: 0, type: "f32" },
      uGlass: { value: new Float32Array([((GLASS >> 16) & 0xff) / 255, ((GLASS >> 8) & 0xff) / 255, (GLASS & 0xff) / 255]), type: "vec3<f32>" },
    });
    super({ glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment: FRAGMENT, name: "dusk-filter" }), resources: { duskUniforms: uniforms } });
    this.u = uniforms.uniforms as DuskFilter["u"];
  }

  /** Night drawing shown `dark` (0–1) at `minute` of `month`. */
  set(dark: number, minute: number, month: number): void {
    this.u.uAlpha = dark;
    this.u.uWave = wave(minute, month);
    this.u.uLate = late(minute, month);
    this.u.uEvening = minuteOfDay(minute) >= 12 * 60 ? 1 : 0;
  }
}

/** A station's lamps, worked out when the map or the view's turn changes: in the order they light, each one's foot and the middle of its pool of light, on screen. */
interface StationLamps {
  /** The platform's middle on screen, for culling. */
  x: number;
  y: number;
  /** Lamp k's foot at (posts[2k], posts[2k+1]) and its pool at (pools[2k], pools[2k+1]). */
  posts: Float32Array;
  pools: Float32Array;
  /** An upgraded station's lamps hang on its canopy posts. */
  canopy: boolean;
}

/** A town's glow at map scale: its middle and reach on screen. */
interface TownGlow {
  id: number;
  x: number;
  y: number;
  rx: number;
  ry: number;
}

/** The evening's lights for the renderer: the plan, the night drawing's filter, and the platform lamps. */
export class Lights {
  readonly plan = new LightPlan();
  /** Platform lamps, drawn only while they are lit; never tinted by the sky. */
  readonly lampLayer = new Graphics();
  /** The plain fade, made when first wanted (a filter's program needs a browser). */
  private fade: AlphaFilter | null = null;
  private dusk: DuskFilter | null = null;
  private warned = false;
  private minute = 12 * 60;
  private month = -1;
  /** The lamps of every platform a train calls at, and the towns' glows, for the map and view turn they were worked out for. */
  private readonly lamps = new Map<number, StationLamps>();
  private lampsFor = [-1, -1];
  private glows: TownGlow[] = [];
  private glowsFor = [-1, -1];
  /** What the lamps were last drawn for: once they have all warmed up, an unchanged night is not drawn again. */
  private readonly drawn = new Float64Array(9).fill(NaN);
  private readonly next = new Float64Array(9);

  constructor(private readonly world: World) {
    this.lampLayer.visible = false;
  }

  /** Lights each window in its turn where the renderer draws with WebGL; anything else lights them all at once. */
  stage(webgl: boolean): void {
    if (webgl) this.dusk ??= new DuskFilter();
    else if (!this.warned) {
      this.warned = true;
      console.warn("Dusk lighting needs WebGL: windows light all at once");
    }
  }

  /** The time of day the lights are for: the game's own, or the intro's fixed scenery time. */
  setClock(minute: number, month: number): void {
    this.minute = minute;
    this.month = month;
  }

  /** The filter that fades the night drawing in at `dark` (0–1), ready for this moment. */
  filterFor(dark: number): Filter {
    if (this.dusk) {
      this.dusk.set(dark, this.minute, this.month);
      return this.dusk;
    }
    this.fade ??= new AlphaFilter();
    this.fade.alpha = dark;
    return this.fade;
  }

  /**
   * Draws the platform lamps for `light` (0–1, 1 by day), on stations within `view` (world pixels):
   * on in turn from the end nearest the town from a little before the first windows, out at dawn.
   * Zoomed out to the map, each town you serve also glows, brighter the better you serve it.
   */
  update(light: number, view: { left: number; top: number; right: number; bottom: number }, zoom: number): void {
    const g = this.lampLayer;
    const dark = 1 - light;
    const m = minuteOfDay(this.minute);
    const evening = m >= 12 * 60;
    const { lampsOn } = duskTimes(this.month);
    if (dark <= 0 || (evening && m < lampsOn)) {
      if (g.visible) {
        g.clear();
        g.visible = false;
        this.drawn.fill(NaN);
      }
      return;
    }
    const world = this.world;
    if (this.lampsFor[0] !== world.version || this.lampsFor[1] !== viewTurns()) this.placeLamps();
    const detail = zoom >= LAMP_DETAIL_ZOOM;
    // Every lamp has warmed up an hour after the first: from then on only the view, the dark and the map change the picture.
    const clock = evening ? Math.min(m, lampsOn + 60) : -1;
    const glow = detail ? 0 : evening ? Math.max(0, Math.min(1, wave(this.minute, this.month))) : 1;
    const next = this.next;
    next[0] = view.left;
    next[1] = view.top;
    next[2] = view.right;
    next[3] = view.bottom;
    next[4] = dark;
    next[5] = clock;
    next[6] = glow;
    next[7] = world.version + world.buildingsVersion * 1e6;
    next[8] = Math.floor(world.time / 60) * 4 + viewTurns();
    if (!this.changed() && g.visible) return;
    g.clear();
    g.visible = true;
    if (!detail && glow > 0) this.drawTownGlows(g, view, dark * glow);
    const post = multiply(CANOPY_POST, skyTint(light));
    for (const lamps of this.lamps.values()) {
      if (lamps.x < view.left || lamps.x > view.right || lamps.y < view.top || lamps.y > view.bottom) continue;
      const count = lamps.posts.length / 2;
      for (let k = 0; k < count; k++) {
        const alpha = evening ? Math.max(0, Math.min(1, (m - (lampsOn + 0.25 * k)) / LAMP_RAMP)) : Math.min(1, 3 * dark);
        if (alpha <= 0) continue;
        const [px, py] = [lamps.posts[2 * k]!, lamps.posts[2 * k + 1]!];
        // The pool falls on the platform where the crowd stands, reaching back to the lamp's foot.
        g.ellipse(lamps.pools[2 * k]!, lamps.pools[2 * k + 1]!, 20, 10).fill({ color: LAMP_HEAD, alpha: 0.26 * alpha });
        if (!detail) continue;
        const top = lamps.canopy ? CANOPY_HEIGHT : LAMP_POST;
        // On an upgraded station the lamp hangs on its canopy's post.
        if (!lamps.canopy) g.rect(px - 0.75, py - top, 1.5, top).fill({ color: post, alpha });
        g.circle(px, py - top, 2.2).fill({ color: LAMP_HEAD, alpha });
      }
    }
  }

  /** Whether any of what the lamps were last drawn for has changed, remembering the new values. */
  private changed(): boolean {
    let changed = false;
    for (let k = 0; k < this.next.length; k++) {
      if (this.drawn[k] !== this.next[k]) changed = true;
      this.drawn[k] = this.next[k]!;
    }
    return changed;
  }

  /** Each served town's soft glow at map scale, `strength` (0–1) of its tier's. */
  private drawTownGlows(g: Graphics, view: { left: number; top: number; right: number; bottom: number }, strength: number): void {
    const world = this.world;
    if (this.glowsFor[0] !== world.buildingsVersion || this.glowsFor[1] !== viewTurns()) {
      this.glowsFor = [world.buildingsVersion, viewTurns()];
      this.glows = [];
      for (const town of world.towns) {
        if (town.buildings.length === 0) continue;
        let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
        for (const t of town.buildings) {
          const p = toScreen((t % world.width) + 0.5, Math.floor(t / world.width) + 0.5);
          x0 = Math.min(x0, p.x);
          x1 = Math.max(x1, p.x);
          y0 = Math.min(y0, p.y);
          y1 = Math.max(y1, p.y);
        }
        this.glows.push({ id: town.id, x: (x0 + x1) / 2, y: (y0 + y1) / 2, rx: (x1 - x0) / 2 + 48, ry: (y1 - y0) / 2 + 24 });
      }
    }
    for (const t of this.glows) {
      const tier = this.plan.tierOf(t.id);
      const a = tier ? TOWN_GLOW[tier] * strength : 0;
      if (a <= 0 || t.x + t.rx < view.left || t.x - t.rx > view.right || t.y + t.ry < view.top || t.y - t.ry > view.bottom) continue;
      // Three nested pools: brightest in the middle, soft at the edge.
      for (const r of [1, 0.7, 0.4]) g.ellipse(t.x, t.y, t.rx * r, t.ry * r).fill({ color: TOWN_GLOW_COLOR, alpha: a / 3 });
    }
  }

  /**
   * Works out every lamp: one on each platform tile of a station a train calls at (any train's,
   * yours, the railway's or the rival's: a lamp means the platform is in use), at the tile's front
   * corner, where an upgraded station's canopy has a post, and on the side the waiting crowd stands;
   * counted from the end of the platform nearer its town.
   */
  private placeLamps(): void {
    const world = this.world;
    this.lampsFor = [world.version, viewTurns()];
    this.lamps.clear();
    const served = new Set<number>();
    for (const train of world.trains) for (const stop of train.stops) served.add(stop.stationId);
    const w = world.width;
    for (const id of served) {
      const station = world.stations.get(id);
      if (!station || station.exit !== null || (station.kind !== "passenger" && station.kind !== "freight")) continue;
      const town = this.townOf(station);
      const far = (tile: number) => (town ? Math.hypot((tile % w) - town.x, Math.floor(tile / w) - town.y) : 0);
      const order = [...station.tiles].sort((a, b) => far(a) - far(b));
      const first = station.tiles[0]!;
      const [x0, y0] = [first % w, Math.floor(first / w)];
      const n = station.tiles.length;
      // Which way the platform runs on screen, as the crowd's slots take it.
      const box = station.axis === "x" ? viewBox(x0, y0, x0 + n, y0 + 1) : viewBox(x0, y0, x0 + 1, y0 + n);
      const alongViewX = box.x1 - box.x0 > box.y1 - box.y0;
      const posts = new Float32Array(2 * n);
      const pools = new Float32Array(2 * n);
      for (let k = 0; k < n; k++) {
        const tile = order[k]!;
        const v = toView((tile % w) + 0.5, Math.floor(tile / w) + 0.5);
        const [fx, fy] = [Math.floor(v.x), Math.floor(v.y)];
        // The front corner: lowest on screen, on the crowd's edge of the platform.
        const foot = project(fx + 1, fy + 1);
        const pool = alongViewX ? project(fx + 0.7, fy + POOL_ACROSS) : project(fx + POOL_ACROSS, fy + 0.7);
        posts[2 * k] = foot.x;
        posts[2 * k + 1] = foot.y;
        pools[2 * k] = pool.x;
        pools[2 * k + 1] = pool.y;
      }
      const mid = station.tiles[n >> 1]!;
      const c = toScreen((mid % w) + 0.5, Math.floor(mid / w) + 0.5);
      this.lamps.set(id, { x: c.x, y: c.y, posts, pools, canopy: station.kind === "passenger" && station.level >= 1 });
    }
  }

  /** The town a station's lamps count from: its own, or the nearest. */
  private townOf(station: Station): { x: number; y: number } | undefined {
    if (station.townId !== null) return this.world.towns.find((t) => t.id === station.townId);
    const w = this.world.width;
    const mid = station.tiles[station.tiles.length >> 1]!;
    return this.world.nearestTown(mid % w, Math.floor(mid / w));
  }
}
