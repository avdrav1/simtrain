import { AlphaFilter, Filter, GlProgram, Graphics, UniformGroup, defaultFilterVert } from "pixi.js";
import { RATING_GOOD } from "../sim/economy";
import { calledAt } from "../sim/status";
import { minuteOfDay } from "../sim/time";
import type { Station, World } from "../sim/world";
import { NIGHT_TINT, duskShift, multiply, skyTint } from "./daylight";
import { toScreen } from "./iso";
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
/** Below this zoom a lamp's post and head are under a pixel: only its glow shows. */
const LAMP_DETAIL_ZOOM = 0.35;
/** The glass of an unlit window at night, as the bake paints it. */
const GLASS = multiply(0x7ea7c9, NIGHT_TINT);
const TIERS: readonly Tier[] = ["dark", "dim", "lit", "bright"];

/** When the evening's lights come on in `month` (-1 with seasons off), in minutes of the day: the dusk fade's start, the platform lamps, and the first windows. */
export function duskTimes(month: number): { duskStart: number; lampsOn: number; lightsOn: number } {
  const duskStart = 17 * 60 + duskShift(month);
  const lightsOn = duskStart + 20;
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
  private stopsVersion = -1;
  private readonly served = new Set<number>();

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
      }
      return;
    }
    g.clear();
    g.visible = true;
    if (this.stopsVersion !== this.world.version) {
      this.stopsVersion = this.world.version;
      this.served.clear();
      // A lamp means the platform is in use: any train's, yours or the railway's.
      for (const train of this.world.trains) for (const stop of train.stops) this.served.add(stop.stationId);
    }
    const post = multiply(CANOPY_POST, skyTint(light));
    const w = this.world.width;
    for (const id of this.served) {
      const station = this.world.stations.get(id);
      if (!station || station.exit !== null || (station.kind !== "passenger" && station.kind !== "freight")) continue;
      const mid = station.tiles[station.tiles.length >> 1]!;
      const c = toScreen((mid % w) + 0.5, Math.floor(mid / w) + 0.5);
      if (c.x < view.left || c.x > view.right || c.y < view.top || c.y > view.bottom) continue;
      const town = this.townOf(station);
      const ts = town ? toScreen(town.x + 0.5, town.y + 0.5) : c;
      const canopy = station.kind === "passenger" && station.level >= 1;
      // Lamp k counts from the end of the platform nearer the town.
      const order = [...station.tiles].sort((a, b) => far(a) - far(b));
      function far(tile: number): number {
        return town ? Math.hypot((tile % w) - town.x, Math.floor(tile / w) - town.y) : 0;
      }
      for (let k = 0; k < order.length; k++) {
        const alpha = evening ? Math.max(0, Math.min(1, (m - (lampsOn + 0.25 * k)) / LAMP_RAMP)) : Math.min(1, 3 * dark);
        if (alpha <= 0) continue;
        const p = this.lampSpot(order[k]!, ts);
        g.ellipse(p.x, p.y, 14, 7).fill({ color: LAMP_HEAD, alpha: 0.22 * alpha });
        if (zoom < LAMP_DETAIL_ZOOM) continue;
        const top = canopy ? CANOPY_HEIGHT : LAMP_POST;
        // On an upgraded station the lamp hangs on its canopy's post.
        if (!canopy) g.rect(p.x - 0.75, p.y - top, 1.5, top).fill({ color: post, alpha });
        g.circle(p.x, p.y - top, 2.2).fill({ color: LAMP_HEAD, alpha });
      }
    }
  }

  /** Of a platform tile's two front corners (where an upgraded station's canopy posts stand), the one towards the town at screen point `toward`. */
  private lampSpot(tile: number, toward: { x: number; y: number }): { x: number; y: number } {
    const w = this.world.width;
    const [x, y] = [tile % w, Math.floor(tile / w)];
    // The same two corners, picked the same way, as the renderer's canopy posts.
    const corners = [toScreen(x, y), toScreen(x + 1, y), toScreen(x + 1, y + 1), toScreen(x, y + 1)].sort((a, b) => b.y - a.y);
    const [a, b] = [corners[0]!, corners[1]!];
    return Math.hypot(a.x - toward.x, a.y - toward.y) <= Math.hypot(b.x - toward.x, b.y - toward.y) ? a : b;
  }

  /** The town a station's lamps face: its own, or the nearest. */
  private townOf(station: Station): { x: number; y: number } | undefined {
    if (station.townId !== null) return this.world.towns.find((t) => t.id === station.townId);
    const w = this.world.width;
    const mid = station.tiles[station.tiles.length >> 1]!;
    return this.world.nearestTown(mid % w, Math.floor(mid / w));
  }
}
