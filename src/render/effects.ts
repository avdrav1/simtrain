import { Container, Graphics, Text } from "pixi.js";
import { CARGO_INFO, type Cargo } from "../sim/industry";
import type { Station, World } from "../sim/world";
import { CARGO_COLORS } from "./colors";
import { CROWD_CALM, drawFigure } from "./figures";
import { project, toScreen, viewBox } from "./iso";

/** The font of every label on the map. */
export const LABEL_FONT = "system-ui, sans-serif";

/** How long a float rises and fades, in real milliseconds. */
const FLOAT_LIFE = 1_500;
/** How long a gold word over a station ("Paid off!") rises, in real milliseconds. */
const CHEER_LIFE = 2_200;
/**
 * Where a float starts over its anchor and how far it rises, in pixels. A cheer starts above the
 * takings it usually comes with and rises at the same pace, so the two never sit on top of each other.
 */
const FLOAT_START = 30;
const FLOAT_RISE = 40;
const CHEER_START = FLOAT_START + 30;
const CHEER_RISE = (FLOAT_RISE * CHEER_LIFE) / FLOAT_LIFE;

/** How high a float of `kind` stands over its anchor `age` ms after it started, in pixels (before zoom). */
export function floatHeight(kind: "earned" | "lost" | "land" | "cheer", age: number): number {
  return kind === "cheer" ? CHEER_START + (CHEER_RISE * age) / CHEER_LIFE : FLOAT_START + (FLOAT_RISE * age) / FLOAT_LIFE;
}
/** A float younger than this adds more of the same at its station, rather than another starting on top of it. */
const FLOAT_MERGE = 400;
/** Most floats on the map at once; past this the oldest is taken for the newest. */
const MAX_FLOATS = 16;
const TAKINGS_FILL = 0x9dff9d;
const FIRST_FILL = 0xffd479;
const LOST_FILL = 0xff8a80;
const LAND_FILL = 0xf2b134;
/** Takings in a panic: the HUD's warning amber, with a down arrow. */
const HARD_FILL = 0xffc75f;
/** A station whose riders gave up this recently shows its crowd in red. */
const LOST_SHOWS = 3_000;
/** How long a town's new building or storey flickers, in real milliseconds. */
const SITE_LIFE = 2_000;
/** Most building sites flickering at once; past this the oldest stops. */
const MAX_SITES = 40;
const SITE_COLOR = 0xffd479;
/** A growth trail from a yard to what its materials built: how long it fades over, and how long its cube takes to get there. */
const TRAIL_LIFE = 1_200;
const TRAIL_TRAVEL = 700;
/** A yard starts a trail at most this often, so a busy yard doesn't scribble over its town. */
const TRAIL_GAP = 2_500;
/** Most trails at once; past this the oldest goes. */
const MAX_TRAILS = 8;
/** A building further from its yard than this, in tiles either way, gets no trail. */
const TRAIL_REACH = 16;
/** A trail's dashes and the gaps between them, in pixels. */
const TRAIL_DASH = 7;
const TRAIL_SPACE = 5;
/** Half the width of a trail's cube, and its height, in pixels. */
const TRAIL_CUBE = 6;
/** Riders stepping aboard: how long each takes, how often a station sends more, and most at once. */
const WALK_LIFE = 600;
const WALK_GAP = 400;
const MAX_WALKERS = 32;
/** Below this zoom riders are too small to see stepping aboard. */
const WALK_ZOOM = 0.6;

/** How many figures step aboard for `riders` boarding: one for each ten or part, at most four. */
export function walkersFor(riders: number): number {
  return Math.min(4, Math.ceil(riders / 10));
}

/** Whether a yard and a building `dx`, `dy` tiles apart are near enough for a trail between them. */
export function trailFits(dx: number, dy: number): boolean {
  return Math.max(Math.abs(dx), Math.abs(dy)) <= TRAIL_REACH;
}

interface Float {
  label: Text;
  /** Station id for takings, riders lost and cheers; tile for land sold. */
  where: number;
  kind: "earned" | "lost" | "land" | "cheer";
  /** Dollars taken or land sold for, or riders who gave up. */
  amount: number;
  /** "First fare!" and the like for the game's first takings, or a cheer's words; null for any other. */
  first: string | null;
  /** Freight takings' tonnes and cargo, shown beside the money; null cargo for fares, or once two cargoes have added up. */
  tonnes: number;
  cargo: Cargo | null;
  /** Paid during a panic, at its lower rates. */
  hard: boolean;
  /** performance.now() when it started. */
  born: number;
  live: boolean;
}

/**
 * Brief things on the map, read from World.moments as they come: takings and riders giving up,
 * rising over their station, land a town bought rising from its tile, gold cheers, a flicker where
 * a town builds with a trail from the yard that fed it, and riders stepping aboard. Runs on real
 * time, so it plays out the same at any game speed.
 */
export class Effects {
  /** Rising labels over stations: takings, and riders lost. Above the trains and the map's names. */
  readonly floats = new Container();
  /** Outlines flickering round tiles where a town just built, and trails from the yards that fed them: over the buildings, under the trains. */
  readonly sites = new Graphics();
  /** Riders stepping from the platform into a train, over the crowds. */
  readonly walkers = new Graphics();
  /** The last moment read; earlier ones (made while the map was generated) never show. */
  private seen: number;
  private readonly pool: Float[] = [];
  /** When riders last gave up at each station, by station id. */
  private readonly lostAt = new Map<number, number>();
  /** Tiles a town built on lately, oldest first. */
  private builds: Array<{ tile: number; born: number }> = [];
  /** Trails from a yard to what a town built with its materials, oldest first. */
  private trails: Array<{ from: number; tile: number; cargo: Cargo; born: number }> = [];
  /** When each yard last started a trail, by station id. */
  private readonly trailAt = new Map<number, number>();
  /** Riders stepping aboard: where along their platform, in tiles. */
  private stepping: Array<{ stationId: number; along: number; born: number }> = [];
  /** When each station last sent riders aboard, by station id. */
  private readonly walkAt = new Map<number, number>();

  constructor(private readonly world: World) {
    this.seen = world.nextMomentId - 1;
  }

  /** Whether riders gave up at a station in the last few seconds. */
  recentlyLost(stationId: number, now: number): boolean {
    const at = this.lostAt.get(stationId);
    return at !== undefined && now - at < LOST_SHOWS;
  }

  /** Starts effects for new moments and moves the live ones on; `now` is performance.now(), `zoom` the camera's scale. */
  update(now: number, zoom: number): void {
    const { moments } = this.world;
    let i = moments.length;
    while (i > 0 && moments[i - 1]!.id > this.seen) i--;
    for (; i < moments.length; i++) {
      const m = moments[i]!;
      if (m.kind === "earned") {
        this.addFloat(m.stationId, "earned", m.amount, m.first ? (m.freight ? "First delivery paid!" : "First fare!") : null, now, m.tonnes ?? 0, m.cargo ?? null, m.hard ?? false);
      } else if (m.kind === "lost") {
        this.lostAt.set(m.stationId, now);
        this.addFloat(m.stationId, "lost", m.riders, null, now);
      } else if (m.kind === "built") {
        this.builds.push({ tile: m.tile, born: now });
        if (this.builds.length > MAX_SITES) this.builds.shift();
        if (m.from !== null && m.cargo !== null) this.addTrail(m.from, m.tile, m.cargo, now);
      } else if (m.kind === "land") {
        this.addFloat(m.tile, "land", m.amount, null, now);
      } else if (m.kind === "cheer") {
        this.addFloat(m.stationId, "cheer", 0, m.text, now);
      } else if (m.kind === "boarded" && zoom >= WALK_ZOOM) {
        this.addWalkers(m.stationId, m.riders, now);
      }
    }
    this.seen = this.world.nextMomentId - 1;

    for (const f of this.pool) {
      if (!f.live) continue;
      const age = now - f.born;
      const life = f.kind === "cheer" ? CHEER_LIFE : FLOAT_LIFE;
      const anchor = this.anchor(f);
      if (age >= life || !anchor) {
        f.live = false;
        f.label.visible = false;
        continue;
      }
      const t = age / life;
      f.label.visible = true;
      // Worked out every frame, so a float stays over its place when the map turns.
      f.label.position.set(anchor.x, anchor.y - floatHeight(f.kind, age) / zoom);
      f.label.scale.set(1 / zoom);
      f.label.alpha = 1 - t * t;
    }
    this.drawSites(now);
    this.drawWalkers(now, zoom);
  }

  /** Each tile a town built on in the last two seconds, outlined in gold that flickers as it fades, and the trails to them. */
  private drawSites(now: number): void {
    const g = this.sites.clear();
    this.builds = this.builds.filter((b) => now - b.born < SITE_LIFE);
    const w = this.world.width;
    for (const { tile, born } of this.builds) {
      const age = now - born;
      const t = age / SITE_LIFE;
      const [x, y] = [tile % w, Math.floor(tile / w)];
      const corners = [toScreen(x, y), toScreen(x + 1, y), toScreen(x + 1, y + 1), toScreen(x, y + 1)];
      g.poly(corners.flatMap((p) => [p.x, p.y])).stroke({ width: 2, color: SITE_COLOR, alpha: (1 - t) * (0.6 + 0.4 * Math.sin(age / 90)) });
    }
    this.trails = this.trails.filter((tr) => now - tr.born < TRAIL_LIFE && this.world.stations.has(tr.from));
    for (const trail of this.trails) {
      const age = now - trail.born;
      const a = this.middle(this.world.stations.get(trail.from)!);
      const b = toScreen((trail.tile % w) + 0.5, Math.floor(trail.tile / w) + 0.5);
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 1) continue;
      const [ux, uy] = [(b.x - a.x) / length, (b.y - a.y) / length];
      // Short dashes, so it reads as a trail rather than another line of track.
      for (let d = 0; d < length; d += TRAIL_DASH + TRAIL_SPACE) {
        const e = Math.min(length, d + TRAIL_DASH);
        g.moveTo(a.x + ux * d, a.y + uy * d).lineTo(a.x + ux * e, a.y + uy * e);
      }
      g.stroke({ width: 2, color: SITE_COLOR, alpha: 0.9 * (1 - age / TRAIL_LIFE) });
      if (age < TRAIL_TRAVEL) {
        const f = age / TRAIL_TRAVEL;
        this.drawCube(g, a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, CARGO_COLORS[trail.cargo]);
      }
    }
  }

  /** A small cube of cargo standing at (x, y) in pixels: faces lit as the map's cubes are. */
  private drawCube(g: Graphics, x: number, y: number, [light, dark, roof]: [number, number, number]): void {
    const s = TRAIL_CUBE;
    const h = TRAIL_CUBE;
    const top = y - h;
    g.poly([x - s, top, x, top + s / 2, x, y + s / 2, x - s, y]).fill(light);
    g.poly([x, top + s / 2, x + s, top, x + s, y, x, y + s / 2]).fill(dark);
    g.poly([x, top - s / 2, x + s, top, x, top + s / 2, x - s, top]).fill(roof).stroke({ width: 1, color: 0x1b1f24, alpha: 0.6 });
  }

  /** Riders crossing from the front of their platform to the train, fading as they get in. */
  private drawWalkers(now: number, zoom: number): void {
    const g = this.walkers.clear();
    this.stepping = this.stepping.filter((s) => now - s.born < WALK_LIFE && this.world.stations.has(s.stationId));
    if (zoom < WALK_ZOOM) return;
    const w = this.world.width;
    for (const s of this.stepping) {
      const station = this.world.stations.get(s.stationId)!;
      const t = (now - s.born) / WALK_LIFE;
      // The same view-space platform the waiting crowd stands on (see Renderer.drawCrowds), so it follows the map's turn.
      const first = station.tiles[0]!;
      const [x0, y0] = [first % w, Math.floor(first / w)];
      const length = station.tiles.length;
      const v = station.axis === "x" ? viewBox(x0, y0, x0 + length, y0 + 1) : viewBox(x0, y0, x0 + 1, y0 + length);
      const alongViewX = v.x1 - v.x0 > v.y1 - v.y0;
      const across = 0.8 - 0.3 * t;
      const p = alongViewX ? project(v.x0 + s.along, v.y0 + across) : project(v.x0 + across, v.y0 + s.along);
      const alpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
      drawFigure(g, p.x, p.y, CROWD_CALM, alpha);
    }
  }

  /** The middle of a station's platform on screen. */
  private middle(station: Station): { x: number; y: number } {
    const w = this.world.width;
    const tile = station.tiles[Math.floor(station.tiles.length / 2)]!;
    return toScreen((tile % w) + 0.5, Math.floor(tile / w) + 0.5);
  }

  /** Where a float rises from on screen: the middle of its station's platform, or its tile; null if its station is gone. */
  private anchor(f: Float): { x: number; y: number } | null {
    const w = this.world.width;
    if (f.kind === "land") return toScreen((f.where % w) + 0.5, Math.floor(f.where / w) + 0.5);
    const station = this.world.stations.get(f.where);
    return station ? this.middle(station) : null;
  }

  /** A trail from yard `from` to `tile`, unless the yard started one a moment ago or the building is far off. */
  private addTrail(from: number, tile: number, cargo: Cargo, now: number): void {
    const station = this.world.stations.get(from);
    if (!station) return;
    const w = this.world.width;
    const mid = station.tiles[Math.floor(station.tiles.length / 2)]!;
    if (!trailFits((tile % w) - (mid % w), Math.floor(tile / w) - Math.floor(mid / w))) return;
    const last = this.trailAt.get(from);
    if (last !== undefined && now - last < TRAIL_GAP) return;
    this.trailAt.set(from, now);
    this.trails.push({ from, tile, cargo, born: now });
    if (this.trails.length > MAX_TRAILS) this.trails.shift();
  }

  /** A few riders stepping aboard at a station: one for every ten or so, unless it sent some a moment ago. */
  private addWalkers(stationId: number, riders: number, now: number): void {
    const station = this.world.stations.get(stationId);
    if (!station) return;
    const last = this.walkAt.get(stationId);
    if (last !== undefined && now - last < WALK_GAP) return;
    this.walkAt.set(stationId, now);
    for (let i = 0; i < walkersFor(riders); i++) {
      this.stepping.push({ stationId, along: Math.random() * station.tiles.length, born: now });
    }
    if (this.stepping.length > MAX_WALKERS) this.stepping.splice(0, this.stepping.length - MAX_WALKERS);
  }

  private addFloat(where: number, kind: Float["kind"], amount: number, first: string | null, now: number, tonnes = 0, cargo: Cargo | null = null, hard = false): void {
    if (kind !== "land" && !this.world.stations.has(where)) return;
    // Cheers never merge: each is its own moment.
    const merging = kind === "cheer" ? undefined : this.pool.find((f) => f.live && f.where === where && f.kind === kind && now - f.born < FLOAT_MERGE);
    if (merging) {
      merging.amount += amount;
      // The same cargo adds up its tonnes; a different one leaves only the money.
      if (merging.cargo !== null && merging.cargo === cargo) merging.tonnes += tonnes;
      else merging.cargo = null;
      this.setText(merging);
      return;
    }
    let f = this.pool.find((p) => !p.live);
    if (!f && this.pool.length < MAX_FLOATS) {
      const label = new Text({ text: "", style: { fontFamily: LABEL_FONT, fontWeight: "800", stroke: { color: 0x1b1f24, width: 4 } } });
      label.anchor.set(0.5, 1);
      label.visible = false;
      this.floats.addChild(label);
      f = { label, where, kind, amount, first, tonnes, cargo, hard, born: now, live: true };
      this.pool.push(f);
    }
    f ??= this.pool.reduce((oldest, p) => (p.born < oldest.born ? p : oldest));
    f.where = where;
    f.kind = kind;
    f.amount = amount;
    f.first = first;
    f.tonnes = tonnes;
    f.cargo = cargo;
    f.hard = hard;
    f.born = now;
    f.live = true;
    this.setText(f);
  }

  private setText(f: Float): void {
    if (f.kind === "cheer") {
      f.label.text = f.first ?? "";
      f.label.style.fontSize = 20;
      f.label.style.fill = FIRST_FILL;
      return;
    }
    if (f.kind === "lost") {
      f.label.text = `${f.amount.toLocaleString("en-US")} gave up`;
      f.label.style.fontSize = 15;
      f.label.style.fill = LOST_FILL;
      return;
    }
    if (f.kind === "land") {
      f.label.text = `+$${f.amount.toLocaleString("en-US")}`;
      f.label.style.fontSize = 15;
      f.label.style.fill = LAND_FILL;
      return;
    }
    const load = f.cargo !== null && f.tonnes > 0 ? ` · ${f.tonnes.toLocaleString("en-US")} t ${CARGO_INFO[f.cargo].name.toLowerCase()}` : "";
    const money = `+$${f.amount.toLocaleString("en-US")}${load}`;
    f.label.text = f.first ? `${f.first} ${money}` : f.hard ? `${money} ↓` : money;
    f.label.style.fontSize = f.first ? 22 : 15;
    f.label.style.fill = f.first ? FIRST_FILL : f.hard ? HARD_FILL : TAKINGS_FILL;
  }
}
