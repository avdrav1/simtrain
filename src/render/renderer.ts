import { Container, Graphics, Text } from "pixi.js";
import { type Dir, edgesOf, opposite } from "../sim/dir";
import { CAR_LENGTH, type Train, pointBehindHead, segPoint } from "../sim/train";
import type { World } from "../sim/world";
import { toScreen } from "./iso";

export interface Overlay {
  hover: number | null;
  preview: number[];
  previewValid: boolean;
  selectedTrainId: number | null;
  selectedStationId: number | null;
}

type Pt = { x: number; y: number };

const GRASS = [0x6fae4f, 0x69a84b, 0x74b354];
const WATER = [0x3b78c4, 0x3772bd, 0x407fcb];
const FOREST_FLOOR = 0x4f8a3a;
const TREE = 0x2e6128;
const TREE_LIGHT = 0x3f7a34;
const BALLAST = 0x8c8174;
const SLEEPER = 0x5a4636;
const RAIL = 0xd4d7dc;
const PLATFORM = 0xbdb9ad;
const PLATFORM_EDGE = 0x8f8b80;
/** Pixel height of a car body above the rails. */
const CAR_HEIGHT = 7;
const CAR_HALF_WIDTH = 0.2;
const CAR_GAP = 0.08;
/** How far each rail sits from the track centreline, in tiles. */
const RAIL_OFFSET = 0.1;

/** Cheap per-tile hash so ground colour varies without storing anything. */
function tileNoise(tile: number): number {
  let h = Math.imul(tile ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) % 997;
}

function shade(color: number, factor: number): number {
  const r = Math.min(255, Math.round(((color >> 16) & 0xff) * factor));
  const g = Math.min(255, Math.round(((color >> 8) & 0xff) * factor));
  const b = Math.min(255, Math.round((color & 0xff) * factor));
  return (r << 16) | (g << 8) | b;
}

/**
 * Draws the world in isometric projection. Static layers (terrain, track, stations) are rebuilt only
 * when World.version changes; trains and the tool overlay are redrawn every frame.
 */
export class Renderer {
  readonly camera = new Container();
  private readonly terrainLayer = new Graphics();
  private readonly stationLayer = new Graphics();
  private readonly trackLayer = new Graphics();
  private readonly overlayLayer = new Graphics();
  private readonly trainLayer = new Graphics();
  private readonly labelLayer = new Container();
  private drawnVersion = -1;

  constructor(private readonly world: World) {
    this.camera.addChild(
      this.terrainLayer,
      this.stationLayer,
      this.trackLayer,
      this.overlayLayer,
      this.trainLayer,
      this.labelLayer,
    );
  }

  private tileCorners(tile: number): Pt[] {
    const x = tile % this.world.width;
    const y = Math.floor(tile / this.world.width);
    return [toScreen(x, y), toScreen(x + 1, y), toScreen(x + 1, y + 1), toScreen(x, y + 1)];
  }

  render(overlay: Overlay): void {
    if (this.drawnVersion !== this.world.version) {
      this.drawTerrain();
      this.drawStations(overlay.selectedStationId);
      this.drawTrack();
      this.drawnVersion = this.world.version;
    }
    this.drawOverlay(overlay);
    this.drawTrains(overlay.selectedTrainId);
  }

  /** Forces static layers to redraw next frame (e.g. selection highlight changed). */
  invalidate(): void {
    this.drawnVersion = -1;
  }

  private drawTerrain(): void {
    const g = this.terrainLayer.clear();
    const { width, height, terrain } = this.world;
    for (let tile = 0; tile < width * height; tile++) {
      const n = tileNoise(tile);
      const kind = terrain[tile];
      const color = kind === "water" ? WATER[n % 3]! : kind === "forest" ? FOREST_FLOOR : GRASS[n % 3]!;
      g.poly(this.tileCorners(tile)).fill(color);
    }
    // Trees go on top in back-to-front diagonal order so nearer trees overlap farther ones.
    for (let diag = 0; diag < width + height - 1; diag++) {
      for (let x = Math.max(0, diag - height + 1); x <= Math.min(width - 1, diag); x++) {
        const y = diag - x;
        const tile = y * width + x;
        if (terrain[tile] !== "forest") continue;
        const n = tileNoise(tile);
        for (const [ox, oy] of [
          [0.3, 0.35],
          [0.7, 0.4],
          [0.45, 0.72],
        ] as const) {
          const base = toScreen(x + ox + ((n % 7) - 3) * 0.02, y + oy);
          const h = 14 + (n % 5);
          g.poly([base.x - 6, base.y, base.x + 6, base.y, base.x, base.y - h]).fill(TREE);
          g.poly([base.x, base.y, base.x + 6, base.y, base.x, base.y - h]).fill(TREE_LIGHT);
        }
      }
    }
  }

  private drawStations(selectedId: number | null): void {
    const g = this.stationLayer.clear();
    for (const label of this.labelLayer.removeChildren()) label.destroy();
    for (const station of this.world.stations.values()) {
      const selected = station.id === selectedId;
      for (const tile of station.tiles) {
        g.poly(this.tileCorners(tile))
          .fill(PLATFORM)
          .stroke({ width: selected ? 2 : 1, color: selected ? 0xffffff : PLATFORM_EDGE });
      }
      const mid = station.tiles[Math.floor(station.tiles.length / 2)]!;
      const anchor = toScreen((mid % this.world.width) + 0.5, Math.floor(mid / this.world.width) + 0.5);
      const label = new Text({
        text: station.name,
        style: { fontFamily: "system-ui, sans-serif", fontSize: 13, fontWeight: "600", fill: 0xffffff, stroke: { color: 0x1b1f24, width: 4 } },
      });
      label.anchor.set(0.5, 1);
      label.position.set(anchor.x, anchor.y - 18);
      this.labelLayer.addChild(label);
    }
  }

  private drawTrack(): void {
    const g = this.trackLayer.clear();
    const { width, track } = this.world;
    const pieces: Array<{ tile: number; entry: Dir; exit: Dir; to: number }> = [];
    for (let tile = 0; tile < track.length; tile++) {
      const edges = edgesOf(track[tile]!);
      if (edges.length === 1) {
        // Dead end: half a tile of track ending at a buffer stop.
        pieces.push({ tile, entry: edges[0]!, exit: opposite(edges[0]!), to: 0.5 });
      }
      for (let i = 0; i < edges.length; i++) {
        for (let j = i + 1; j < edges.length; j++) pieces.push({ tile, entry: edges[i]!, exit: edges[j]!, to: 1 });
      }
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
    g.stroke({ width: 11, color: BALLAST, cap: "round", join: "round" });

    for (const { pts } of samples) {
      for (let s = 0; s < pts.length; s += pts.length > 3 ? 2 : 1) {
        const { p, n } = pts[s]!;
        const a = toScreen(p.x + n.x * 0.17, p.y + n.y * 0.17);
        const b = toScreen(p.x - n.x * 0.17, p.y - n.y * 0.17);
        g.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
      if (pts.length === 3) {
        // Straight pieces only sample their ends; add sleepers between.
        const mid = pts[1]!;
        for (const f of [-0.25, 0.25]) {
          const dir = { x: mid.n.y, y: -mid.n.x };
          const c = { x: mid.p.x + dir.x * f, y: mid.p.y + dir.y * f };
          const a = toScreen(c.x + mid.n.x * 0.17, c.y + mid.n.y * 0.17);
          const b = toScreen(c.x - mid.n.x * 0.17, c.y - mid.n.y * 0.17);
          g.moveTo(a.x, a.y).lineTo(b.x, b.y);
        }
      }
    }
    g.stroke({ width: 2.5, color: SLEEPER });

    for (const side of [1, -1]) {
      for (const { pts } of samples) {
        polyline(pts.map(({ p, n }) => ({ x: p.x + n.x * RAIL_OFFSET * side, y: p.y + n.y * RAIL_OFFSET * side })));
      }
    }
    g.stroke({ width: 1.5, color: RAIL });

    for (const { piece, pts } of samples) {
      if (piece.to === 1) continue;
      const { p, n } = pts[pts.length - 1]!;
      const a = toScreen(p.x + n.x * 0.2, p.y + n.y * 0.2);
      const b = toScreen(p.x - n.x * 0.2, p.y - n.y * 0.2);
      g.moveTo(a.x, a.y).lineTo(b.x, b.y);
    }
    g.stroke({ width: 4, color: 0xc0392b });
  }

  private drawOverlay(overlay: Overlay): void {
    const g = this.overlayLayer.clear();
    const color = overlay.previewValid ? 0x4caf50 : 0xe53935;
    for (const tile of overlay.preview) g.poly(this.tileCorners(tile)).fill({ color, alpha: 0.4 });
    if (overlay.hover !== null) {
      g.poly(this.tileCorners(overlay.hover)).stroke({ width: 1.5, color: 0xffffff, alpha: 0.8 });
    }
  }

  private drawTrains(selectedId: number | null): void {
    const g = this.trainLayer.clear();
    const { width } = this.world;
    const cars: Array<{ depth: number; train: Train; corners: Pt[] }> = [];
    for (const train of this.world.trains) {
      for (let i = 0; i < train.cars; i++) {
        const front = pointBehindHead(width, train, i * CAR_LENGTH + CAR_GAP / 2);
        const back = pointBehindHead(width, train, (i + 1) * CAR_LENGTH - CAR_GAP / 2);
        const len = Math.hypot(front.x - back.x, front.y - back.y) || 1;
        const nx = (-(front.y - back.y) / len) * CAR_HALF_WIDTH;
        const ny = ((front.x - back.x) / len) * CAR_HALF_WIDTH;
        const corners = [
          toScreen(front.x + nx, front.y + ny),
          toScreen(front.x - nx, front.y - ny),
          toScreen(back.x - nx, back.y - ny),
          toScreen(back.x + nx, back.y + ny),
        ];
        cars.push({ depth: front.x + front.y + back.x + back.y, train, corners });
      }
    }
    cars.sort((a, b) => a.depth - b.depth);
    for (const { train, corners } of cars) {
      g.poly(corners).fill(shade(train.color, 0.55));
      // Side walls: join each base edge to the raised roof edge.
      for (let k = 0; k < 4; k++) {
        const a = corners[k]!;
        const b = corners[(k + 1) % 4]!;
        g.poly([a.x, a.y, b.x, b.y, b.x, b.y - CAR_HEIGHT, a.x, a.y - CAR_HEIGHT]).fill(shade(train.color, 0.7));
      }
      const roof = corners.map((c) => ({ x: c.x, y: c.y - CAR_HEIGHT }));
      g.poly(roof).fill(train.color);
      if (train.id === selectedId) g.poly(roof).stroke({ width: 2, color: 0xffffff });
    }
  }
}
