import { type Container, Graphics, Text } from "pixi.js";
import { type Dir, edgesOf, opposite } from "../sim/dir";
import { RIVAL_COLOR } from "../sim/rival";
import { segPoint } from "../sim/train";
import type { World } from "../sim/world";
import { LABEL_FONT } from "./effects";
import { toScreen } from "./iso";

/**
 * The rival railroad on the map (see src/sim/rival.ts): its track on oxblood ballast, its platforms
 * and their names, and a line it is surveying as a dashed line with when it opens. Drawn with the
 * player's track and stations, whenever World.version changes.
 */

const RAIL = 0xd4d7dc;
const SLEEPER = 0x3a1a20;
const RAIL_OFFSET = 0.1;
/** A survey's dashes and gaps, in tiles along it. */
const DASH = 0.35;
const LABEL_STROKE = 0x1b1f24;
/** Its names on the map: the oxblood lifted enough to read on the land at night. */
const LABEL_FILL = 0xe0899a;

function shade(color: number, factor: number): number {
  const r = Math.min(255, Math.round(((color >> 16) & 0xff) * factor));
  const g = Math.min(255, Math.round(((color >> 8) & 0xff) * factor));
  const b = Math.min(255, Math.round((color & 0xff) * factor));
  return (r << 16) | (g << 8) | b;
}

type Pt = { x: number; y: number };

/**
 * Its track, into the player's track layer before the player's own is drawn over it, so at a crossing
 * the player's piece lies on top. A platform's far end stops at a buffer.
 */
export function drawRivalTrack(g: Graphics, world: World): void {
  const layer = world.rivalLayer;
  const { width } = world;
  if (layer) {
    const pieces: Array<{ tile: number; entry: Dir; exit: Dir; to: number }> = [];
    for (const tile of layer.tiles) {
      const edges = edgesOf(layer.track[tile]!);
      if (edges.length === 1) pieces.push({ tile, entry: edges[0]!, exit: opposite(edges[0]!), to: 0.5 });
      for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; j++) pieces.push({ tile, entry: edges[i]!, exit: edges[j]!, to: 1 });
    }
    const samples = pieces.map((p) => {
      const pts: Array<{ p: Pt; n: Pt }> = [];
      const steps = p.entry === opposite(p.exit) ? 2 : 8;
      for (let s = 0; s <= steps; s++) {
        const t = (s / steps) * p.to;
        const a = segPoint(width, p, Math.max(0, t - 0.01));
        const b = segPoint(width, p, Math.min(1, t + 0.01));
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        pts.push({ p: segPoint(width, p, t), n: { x: -(b.y - a.y) / len, y: (b.x - a.x) / len } });
      }
      return { piece: p, pts };
    });
    const polyline = (pts: Pt[]) => {
      const first = toScreen(pts[0]!.x, pts[0]!.y);
      g.moveTo(first.x, first.y);
      for (const q of pts.slice(1)) {
        const s = toScreen(q.x, q.y);
        g.lineTo(s.x, s.y);
      }
    };
    for (const { pts } of samples) polyline(pts.map((q) => q.p));
    g.stroke({ width: 14, color: RIVAL_COLOR, cap: "round", join: "round" });
    for (const { pts } of samples) polyline(pts.map((q) => q.p));
    g.stroke({ width: 10, color: shade(RIVAL_COLOR, 0.45), cap: "round", join: "round" });
    for (const { pts } of samples) {
      for (let s = 0; s < pts.length; s += pts.length > 3 ? 2 : 1) {
        const { p, n } = pts[s]!;
        const a = toScreen(p.x + n.x * 0.17, p.y + n.y * 0.17);
        const b = toScreen(p.x - n.x * 0.17, p.y - n.y * 0.17);
        g.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
    }
    g.stroke({ width: 2.5, color: SLEEPER });
    for (const side of [1, -1]) {
      for (const { pts } of samples) polyline(pts.map(({ p, n }) => ({ x: p.x + n.x * RAIL_OFFSET * side, y: p.y + n.y * RAIL_OFFSET * side })));
    }
    g.stroke({ width: 1.5, color: RAIL });
    for (const { piece, pts } of samples) {
      if (piece.to >= 1) continue;
      const { p, n } = pts[pts.length - 1]!;
      const a = toScreen(p.x + n.x * 0.2, p.y + n.y * 0.2);
      const b = toScreen(p.x - n.x * 0.2, p.y - n.y * 0.2);
      g.moveTo(a.x, a.y).lineTo(b.x, b.y);
    }
    g.stroke({ width: 4, color: RIVAL_COLOR });
  }
  // A surveyed line: dashes along the middle of its tiles, tile centre to tile centre.
  const survey = world.rival?.survey;
  if (!survey) return;
  const centre = (t: number): Pt => ({ x: (t % width) + 0.5, y: Math.floor(t / width) + 0.5 });
  for (let i = 0; i + 1 < survey.path.length; i++) {
    const [a, b] = [centre(survey.path[i]!), centre(survey.path[i + 1]!)];
    for (let f = 0; f < 1; f += DASH * 2) {
      const p = toScreen(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f);
      const q = toScreen(a.x + (b.x - a.x) * Math.min(1, f + DASH), a.y + (b.y - a.y) * Math.min(1, f + DASH));
      g.moveTo(p.x, p.y).lineTo(q.x, q.y);
    }
  }
  g.stroke({ width: 4, color: RIVAL_COLOR, alpha: 0.6, cap: "round" });
}

/**
 * Its platforms, as slabs in a darker oxblood, into the station layer; and their names ("Ashford ·
 * A&K") and a survey's pill ("A&K · opens Jun 1876") into the label layer. Returns the platform names,
 * which hide when zoomed far out as station names do.
 */
export function drawRivalStations(g: Graphics, labels: Container, world: World): Text[] {
  const rival = world.rival;
  const layer = world.rivalLayer;
  const names: Text[] = [];
  const { width } = world;
  const corners = (t: number) => {
    const [x, y] = [t % width, Math.floor(t / width)];
    return [toScreen(x, y), toScreen(x + 1, y), toScreen(x + 1, y + 1), toScreen(x, y + 1)];
  };
  const label = (text: string, at: Pt, size: number) => {
    const name = new Text({ text, style: { fontFamily: LABEL_FONT, fontSize: size, fontWeight: "700", fill: LABEL_FILL, stroke: { color: LABEL_STROKE, width: 4 } } });
    name.anchor.set(0.5, 1);
    name.position.set(at.x, at.y);
    labels.addChild(name);
    return name;
  };
  if (rival && layer) {
    for (const line of rival.lines) {
      for (const [ends, townId] of [[line.path.slice(0, 3), line.fromTownId], [line.path.slice(-3), line.toTownId]] as const) {
        for (const t of ends) g.poly(corners(t)).fill(shade(RIVAL_COLOR, 0.6)).stroke({ width: 1, color: shade(RIVAL_COLOR, 0.4) });
        const mid = ends[1]!;
        const at = toScreen((mid % width) + 0.5, Math.floor(mid / width) + 0.5);
        const town = world.towns.find((t) => t.id === townId)?.name ?? "";
        names.push(label(`${town} · ${rival.short}`, { x: at.x, y: at.y - 30 }, 13));
      }
    }
  }
  const survey = rival?.survey;
  if (survey && survey.path.length > 0) {
    const mid = survey.path[Math.floor(survey.path.length / 2)]!;
    const at = toScreen((mid % width) + 0.5, Math.floor(mid / width) + 0.5);
    const pill = label(`${rival!.short} · opens ${world.dayName(survey.buildDay, true)}`, { x: at.x, y: at.y - 12 }, 12);
    const back = new Graphics()
      .roundRect(pill.x - pill.width / 2 - 8, pill.y - pill.height - 3, pill.width + 16, pill.height + 6, 9)
      .fill({ color: LABEL_STROKE, alpha: 0.75 })
      .stroke({ width: 1.5, color: RIVAL_COLOR });
    labels.addChildAt(back, labels.getChildIndex(pill));
  }
  return names;
}

