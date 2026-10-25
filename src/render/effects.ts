import { Container, Graphics, Text } from "pixi.js";
import type { World } from "../sim/world";
import { toScreen } from "./iso";

/** The font of every label on the map. */
export const LABEL_FONT = "system-ui, sans-serif";

/** How long a float rises and fades, in real milliseconds. */
const FLOAT_LIFE = 1_500;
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

interface Float {
  label: Text;
  /** Station id for takings and riders lost; tile for land sold. */
  where: number;
  kind: "earned" | "lost" | "land";
  /** Dollars taken or land sold for, or riders who gave up. */
  amount: number;
  /** "First fare!" and the like for the game's first takings; null for any other. */
  first: string | null;
  /** Paid during a panic, at its lower rates. */
  hard: boolean;
  /** performance.now() when it started. */
  born: number;
  live: boolean;
}

/**
 * Brief things on the map, read from World.moments as they come: takings and riders giving up,
 * rising over their station, land a town bought rising from its tile, and a flicker where a town
 * builds. Runs on real time, so it plays out the same at any game speed.
 */
export class Effects {
  /** Rising labels over stations: takings, and riders lost. Above the trains and the map's names. */
  readonly floats = new Container();
  /** Outlines flickering round tiles where a town just built: over the buildings, under the trains. */
  readonly sites = new Graphics();
  /** The last moment read; earlier ones (made while the map was generated) never show. */
  private seen: number;
  private readonly pool: Float[] = [];
  /** When riders last gave up at each station, by station id. */
  private readonly lostAt = new Map<number, number>();
  /** Tiles a town built on lately, oldest first. */
  private builds: Array<{ tile: number; born: number }> = [];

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
        this.addFloat(m.stationId, "earned", m.amount, m.first ? (m.freight ? "First delivery paid!" : "First fare!") : null, now, m.hard ?? false);
      } else if (m.kind === "lost") {
        this.lostAt.set(m.stationId, now);
        this.addFloat(m.stationId, "lost", m.riders, null, now);
      } else if (m.kind === "built") {
        this.builds.push({ tile: m.tile, born: now });
        if (this.builds.length > MAX_SITES) this.builds.shift();
      } else if (m.kind === "land") {
        this.addFloat(m.tile, "land", m.amount, null, now);
      }
    }
    this.seen = this.world.nextMomentId - 1;

    for (const f of this.pool) {
      if (!f.live) continue;
      const age = now - f.born;
      const anchor = this.anchor(f);
      if (age >= FLOAT_LIFE || !anchor) {
        f.live = false;
        f.label.visible = false;
        continue;
      }
      const t = age / FLOAT_LIFE;
      f.label.visible = true;
      // Worked out every frame, so a float stays over its place when the map turns.
      f.label.position.set(anchor.x, anchor.y - (30 + 40 * t) / zoom);
      f.label.scale.set(1 / zoom);
      f.label.alpha = 1 - t * t;
    }
    this.drawSites(now);
  }

  /** Each tile a town built on in the last two seconds, outlined in gold that flickers as it fades. */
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
  }

  /** Where a float rises from on screen: the middle of its station's platform, or its tile; null if its station is gone. */
  private anchor(f: Float): { x: number; y: number } | null {
    const w = this.world.width;
    if (f.kind === "land") return toScreen((f.where % w) + 0.5, Math.floor(f.where / w) + 0.5);
    const station = this.world.stations.get(f.where);
    if (!station) return null;
    const tile = station.tiles[Math.floor(station.tiles.length / 2)]!;
    return toScreen((tile % w) + 0.5, Math.floor(tile / w) + 0.5);
  }

  private addFloat(where: number, kind: Float["kind"], amount: number, first: string | null, now: number, hard = false): void {
    if (kind !== "land" && !this.world.stations.has(where)) return;
    const merging = this.pool.find((f) => f.live && f.where === where && f.kind === kind && now - f.born < FLOAT_MERGE);
    if (merging) {
      merging.amount += amount;
      this.setText(merging);
      return;
    }
    let f = this.pool.find((p) => !p.live);
    if (!f && this.pool.length < MAX_FLOATS) {
      const label = new Text({ text: "", style: { fontFamily: LABEL_FONT, fontWeight: "800", stroke: { color: 0x1b1f24, width: 4 } } });
      label.anchor.set(0.5, 1);
      label.visible = false;
      this.floats.addChild(label);
      f = { label, where, kind, amount, first, hard, born: now, live: true };
      this.pool.push(f);
    }
    f ??= this.pool.reduce((oldest, p) => (p.born < oldest.born ? p : oldest));
    f.where = where;
    f.kind = kind;
    f.amount = amount;
    f.first = first;
    f.hard = hard;
    f.born = now;
    f.live = true;
    this.setText(f);
  }

  private setText(f: Float): void {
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
    const money = `+$${f.amount.toLocaleString("en-US")}`;
    f.label.text = f.first ? `${f.first} ${money}` : f.hard ? `${money} ↓` : money;
    f.label.style.fontSize = f.first ? 22 : 15;
    f.label.style.fill = f.first ? FIRST_FILL : f.hard ? HARD_FILL : TAKINGS_FILL;
  }
}
