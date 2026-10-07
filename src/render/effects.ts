import { Container, Text } from "pixi.js";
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

interface Float {
  label: Text;
  stationId: number;
  amount: number;
  /** "First fare!" and the like for the game's first takings; null for any other. */
  first: string | null;
  /** performance.now() when it started. */
  born: number;
  live: boolean;
}

/**
 * Brief things on the map, read from World.moments as they come: takings rising over the station
 * they were paid at. Runs on real time, so it plays out the same at any game speed.
 */
export class Effects {
  /** Rising labels over stations: takings. Above the trains and the map's names. */
  readonly floats = new Container();
  /** The last moment read; earlier ones (made while the map was generated) never show. */
  private seen: number;
  private readonly pool: Float[] = [];

  constructor(private readonly world: World) {
    this.seen = world.nextMomentId - 1;
  }

  /** Starts floats for new moments and moves the live ones on; `now` is performance.now(), `zoom` the camera's scale. */
  update(now: number, zoom: number): void {
    const { moments } = this.world;
    let i = moments.length;
    while (i > 0 && moments[i - 1]!.id > this.seen) i--;
    for (; i < moments.length; i++) {
      const m = moments[i]!;
      if (m.kind === "earned") this.addFloat(m.stationId, m.amount, m.first ? (m.freight ? "First delivery paid!" : "First fare!") : null, now);
    }
    this.seen = this.world.nextMomentId - 1;

    for (const f of this.pool) {
      if (!f.live) continue;
      const age = now - f.born;
      const anchor = this.anchor(f.stationId);
      if (age >= FLOAT_LIFE || !anchor) {
        f.live = false;
        f.label.visible = false;
        continue;
      }
      const t = age / FLOAT_LIFE;
      f.label.visible = true;
      // Worked out every frame, so a float stays over its station when the map turns.
      f.label.position.set(anchor.x, anchor.y - (30 + 40 * t) / zoom);
      f.label.scale.set(1 / zoom);
      f.label.alpha = 1 - t * t;
    }
  }

  /** The middle of a station's platform on screen, or null if it is gone. */
  private anchor(stationId: number): { x: number; y: number } | null {
    const station = this.world.stations.get(stationId);
    if (!station) return null;
    const tile = station.tiles[Math.floor(station.tiles.length / 2)]!;
    const w = this.world.width;
    return toScreen((tile % w) + 0.5, Math.floor(tile / w) + 0.5);
  }

  private addFloat(stationId: number, amount: number, first: string | null, now: number): void {
    if (!this.world.stations.has(stationId)) return;
    const merging = this.pool.find((f) => f.live && f.stationId === stationId && now - f.born < FLOAT_MERGE);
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
      f = { label, stationId, amount, first, born: now, live: true };
      this.pool.push(f);
    }
    f ??= this.pool.reduce((oldest, p) => (p.born < oldest.born ? p : oldest));
    f.stationId = stationId;
    f.amount = amount;
    f.first = first;
    f.born = now;
    f.live = true;
    this.setText(f);
  }

  private setText(f: Float): void {
    const money = `+$${f.amount.toLocaleString("en-US")}`;
    f.label.text = f.first ? `${f.first} ${money}` : money;
    f.label.style.fontSize = f.first ? 22 : 15;
    f.label.style.fill = f.first ? FIRST_FILL : TAKINGS_FILL;
  }
}
