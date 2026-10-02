import { Container, Graphics, Text } from "pixi.js";
import { type Dir, edgesOf, opposite } from "../sim/dir";
import { FACTORY_CATCHMENT, FACTORY_SIZE, type Factory } from "../sim/industry";
import { CAR_LENGTH, type Train, WAGON_CAPACITY, pointBehindHead, segPoint } from "../sim/train";
import { CATCHMENT, type Station, type World } from "../sim/world";
import { toScreen } from "./iso";

export interface Overlay {
  hover: number | null;
  preview: number[];
  previewValid: boolean;
  /** Outline each town's and factory's catchment, so the player can see where a station will count. */
  showCatchments: boolean;
  selectedTrainId: number | null;
  selectedStationId: number | null;
  selectedFactoryId: number | null;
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
const FREIGHT_PLATFORM = 0xb8a582;
const YARD = 0x9a917c;
const YARD_EDGE = 0x7a7262;
const WALL_LIGHT = 0xeee3cf;
const WALL_DARK = 0xc9b99f;
const ROOFS = [0xb5523b, 0x8c5a3c, 0x4f6d8f, 0x7a7a7a, 0xa0663a];
/** Buildings of 2–4 storeys: [height px, inset, light wall, dark wall, roof]. One storey is a plain house, see drawHouse. */
const TALL_BUILDINGS: Record<number, [number, number, number, number, number]> = {
  2: [22, 0.14, 0xe4d6bd, 0xbfae92, 0x8a8580],
  3: [36, 0.13, 0xd3dbe2, 0xa7b4bf, 0x6f7a84],
  4: [54, 0.12, 0xb9c7d6, 0x8c9db0, 0x56616d],
};
/** Vertical spacing of window bands on buildings taller than one storey, in pixels. */
const WINDOW_BAND = 7;
const FACTORY_WALL_LIGHT = 0xb0704f;
const FACTORY_WALL_DARK = 0x8a5238;
const FACTORY_ROOF = 0x5d636b;
const CHIMNEY_LIGHT = 0x9a9ea5;
const CHIMNEY_DARK = 0x767b82;
const CHIMNEY_TOP = 0x3d4247;
const MATERIALS = 0xc9a46b;
/** Materials are drawn as plain white cubes, as in A-Train: one per this many tonnes, rounded up. */
const TONNES_PER_CUBE = 10;
/** Cube edge, in tiles, and height, in pixels. */
const CUBE_SIZE = 0.3;
const CUBE_HEIGHT = 10;
const CUBE_COLORS: [number, number, number] = [0xe6e9ec, 0xc3c8cd, 0xfafbfc];
const CUBE_EDGE = 0x8f979f;
/** Where cubes sit in a yard tile: a 2×2 grid, stacked in layers. */
const CUBE_SLOTS: ReadonlyArray<readonly [number, number]> = [
  [0.28, 0.28],
  [0.72, 0.28],
  [0.28, 0.72],
  [0.72, 0.72],
];
/** Pixels above a platform's centre that its name sits, clear of a full stockpile behind it. */
const STATION_LABEL_RISE = 50;
const TOWN_OUTLINE = 0xfff2c4;
const FACTORY_OUTLINE = 0xffb562;
const LABEL_FONT = "system-ui, sans-serif";
/** Pixel height of a car body above the rails. */
const CAR_HEIGHT = 7;
/** Freight wagons are open and lower than passenger cars. */
const WAGON_HEIGHT = 4;
/** How far, in tiles from its entry edge, an exit's last track tile is drawn: on past the map edge. */
const EXIT_OVERHANG = 1.8;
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
 * when World.version changes, buildings also when World.buildingsVersion does; trains, stockpiles
 * and the tool overlay are redrawn every frame.
 */
export class Renderer {
  readonly camera = new Container();
  private readonly terrainLayer = new Graphics();
  private readonly stationLayer = new Graphics();
  private readonly trackLayer = new Graphics();
  /** Trees and houses. Tall things only hide what is behind them, so they sit above all flat layers. */
  private readonly objectLayer = new Graphics();
  /** Stockpiled materials; redrawn every frame because stock changes without World.version moving. */
  private readonly materialLayer = new Graphics();
  private readonly overlayLayer = new Graphics();
  private readonly trainLayer = new Graphics();
  private readonly labelLayer = new Container();
  private drawnVersion = -1;
  private drawnBuildings = -1;
  /** Stockpile labels under each freight station; their text follows the stock every frame. */
  private stockLabels: Array<{ station: Station; label: Text }> = [];

  constructor(private readonly world: World) {
    this.camera.addChild(
      this.terrainLayer,
      this.stationLayer,
      this.trackLayer,
      this.objectLayer,
      this.materialLayer,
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
      this.drawGround();
      this.drawObjects();
      this.drawStations(overlay.selectedStationId);
      this.drawTrack();
      this.drawnVersion = this.world.version;
      this.drawnBuildings = this.world.buildingsVersion;
    } else if (this.drawnBuildings !== this.world.buildingsVersion) {
      this.drawObjects();
      this.drawnBuildings = this.world.buildingsVersion;
    }
    this.drawMaterials();
    this.drawOverlay(overlay);
    this.drawTrains(overlay.selectedTrainId);
    for (const { station, label } of this.stockLabels) {
      const text = `${station.stock} t`;
      if (label.text !== text) label.text = text;
      label.visible = station.stock > 0;
    }
  }

  /** Forces static layers to redraw next frame (e.g. selection highlight changed). */
  invalidate(): void {
    this.drawnVersion = -1;
    this.drawnBuildings = -1;
  }

  private drawGround(): void {
    const g = this.terrainLayer.clear();
    const { width, height, terrain } = this.world;
    for (let tile = 0; tile < width * height; tile++) {
      const n = tileNoise(tile);
      const kind = terrain[tile];
      const color = kind === "water" ? WATER[n % 3]! : kind === "forest" ? FOREST_FLOOR : GRASS[n % 3]!;
      g.poly(this.tileCorners(tile)).fill(color);
    }
  }

  /** Trees, houses and factories, back-to-front in diagonal order so nearer ones overlap farther ones. */
  drawObjects(): void {
    const { width, height, terrain } = this.world;
    const objects = this.objectLayer.clear();
    for (let diag = 0; diag < width + height - 1; diag++) {
      for (let x = Math.max(0, diag - height + 1); x <= Math.min(width - 1, diag); x++) {
        const y = diag - x;
        const tile = y * width + x;
        if (this.world.buildingOf[tile]! >= 0) {
          this.drawHouse(objects, x, y, tileNoise(tile), this.world.buildingLevel[tile]!);
          continue;
        }
        const factory = this.world.factories[this.world.factoryOf[tile]! - 1];
        if (factory) {
          // Drawn once, at its nearest tile, so it overlaps everything behind its whole footprint.
          if (x === factory.x + FACTORY_SIZE - 1 && y === factory.y + FACTORY_SIZE - 1) this.drawFactory(objects, factory);
          continue;
        }
        if (terrain[tile] !== "forest") continue;
        const n = tileNoise(tile);
        for (const [ox, oy] of [
          [0.3, 0.35],
          [0.7, 0.4],
          [0.45, 0.72],
        ] as const) {
          const base = toScreen(x + ox + ((n % 7) - 3) * 0.02, y + oy);
          const h = 14 + (n % 5);
          objects.poly([base.x - 6, base.y, base.x + 6, base.y, base.x, base.y - h]).fill(TREE);
          objects.poly([base.x, base.y, base.x + 6, base.y, base.x, base.y - h]).fill(TREE_LIGHT);
        }
      }
    }
  }

  /**
   * An axis-aligned box from grid corner (x0, y0) to (x1, y1), standing `base` pixels up and `h` tall.
   * Only the two walls facing the viewer (south-west and south-east) are visible.
   */
  private drawBox(g: Graphics, x0: number, y0: number, x1: number, y1: number, base: number, h: number, colors: [number, number, number]): void {
    const [light, dark, roof] = colors;
    const north = toScreen(x0, y0);
    const east = toScreen(x1, y0);
    const south = toScreen(x1, y1);
    const west = toScreen(x0, y1);
    const lo = base;
    const hi = base + h;
    g.poly([west.x, west.y - lo, south.x, south.y - lo, south.x, south.y - hi, west.x, west.y - hi]).fill(light);
    g.poly([south.x, south.y - lo, east.x, east.y - lo, east.x, east.y - hi, south.x, south.y - hi]).fill(dark);
    g.poly([north.x, north.y - hi, east.x, east.y - hi, south.x, south.y - hi, west.x, west.y - hi]).fill(roof);
  }

  /** A building of `level` storeys inset within its tile: a small house with a coloured roof, or a taller block with window bands. */
  private drawHouse(g: Graphics, x: number, y: number, n: number, level: number): void {
    const tall = TALL_BUILDINGS[level];
    const [height, inset, light, dark, roof] = tall ?? [
      9 + (n % 9),
      0.16 + (n % 3) * 0.03,
      WALL_LIGHT,
      WALL_DARK,
      ROOFS[n % ROOFS.length]!,
    ];
    this.drawBox(g, x + inset, y + inset, x + 1 - inset, y + 1 - inset, 0, height, [light, dark, roof]);
    if (!tall) return;
    const east = toScreen(x + 1 - inset, y + inset);
    const south = toScreen(x + 1 - inset, y + 1 - inset);
    const west = toScreen(x + inset, y + 1 - inset);
    for (let h = 5; h <= height - 4; h += WINDOW_BAND) {
      g.moveTo(west.x, west.y - h).lineTo(south.x, south.y - h);
    }
    g.stroke({ width: 1.5, color: shade(light, 0.78) });
    for (let h = 5; h <= height - 4; h += WINDOW_BAND) {
      g.moveTo(south.x, south.y - h).lineTo(east.x, east.y - h);
    }
    g.stroke({ width: 1.5, color: shade(dark, 0.78) });
  }

  /** A brick shed over the whole footprint with a chimney rising from its back corner. */
  private drawFactory(g: Graphics, factory: Factory): void {
    const inset = 0.12;
    const height = 16;
    const x0 = factory.x + inset;
    const y0 = factory.y + inset;
    this.drawBox(g, x0, y0, factory.x + FACTORY_SIZE - inset, factory.y + FACTORY_SIZE - inset, 0, height, [
      FACTORY_WALL_LIGHT,
      FACTORY_WALL_DARK,
      FACTORY_ROOF,
    ]);
    this.drawBox(g, x0 + 0.15, y0 + 0.15, x0 + 0.45, y0 + 0.45, height, 22, [CHIMNEY_LIGHT, CHIMNEY_DARK, CHIMNEY_TOP]);
  }

  private drawStations(selectedId: number | null): void {
    const g = this.stationLayer.clear();
    for (const label of this.labelLayer.removeChildren()) label.destroy();
    this.stockLabels = [];
    for (const factory of this.world.factories) {
      const anchor = toScreen(factory.x + FACTORY_SIZE / 2, factory.y + FACTORY_SIZE / 2);
      const label = new Text({
        text: factory.name,
        style: { fontFamily: LABEL_FONT, fontSize: 14, fontWeight: "700", fill: FACTORY_OUTLINE, stroke: { color: 0x1b1f24, width: 5 } },
      });
      label.anchor.set(0.5, 1);
      label.position.set(anchor.x, anchor.y - 50);
      this.labelLayer.addChild(label);
    }
    const connected = new Set(this.world.goal?.connected ?? []);
    for (const town of this.world.towns) {
      const done = connected.has(town.id);
      const anchor = toScreen(town.x + 0.5, town.y + 0.5);
      const label = new Text({
        text: done ? `✓ ${town.name}` : town.name,
        style: {
          fontFamily: LABEL_FONT,
          fontSize: 16,
          fontWeight: "700",
          fill: done ? 0x9dff9d : 0xfff2c4,
          stroke: { color: 0x1b1f24, width: 5 },
        },
      });
      label.anchor.set(0.5, 1);
      label.position.set(anchor.x, anchor.y - 34);
      this.labelLayer.addChild(label);
    }
    for (const station of this.world.stations.values()) {
      const selected = station.id === selectedId;
      for (const tile of station.tiles) {
        // An exit is plain line running off the map, not a platform; it only shows when selected.
        if (station.exit !== null) {
          if (selected) g.poly(this.tileCorners(tile)).stroke({ width: 2, color: 0xffffff });
          continue;
        }
        g.poly(this.tileCorners(tile))
          .fill(station.kind === "freight" ? FREIGHT_PLATFORM : PLATFORM)
          .stroke({ width: selected ? 2 : 1, color: selected ? 0xffffff : PLATFORM_EDGE });
      }
      for (const tile of station.yard) {
        g.poly(this.tileCorners(tile))
          .fill(YARD)
          .stroke({ width: selected ? 2 : 1, color: selected ? 0xffffff : YARD_EDGE });
      }
      const mid = station.tiles[Math.floor(station.tiles.length / 2)]!;
      const anchor = toScreen((mid % this.world.width) + 0.5, Math.floor(mid / this.world.width) + 0.5);
      const label = new Text({
        text: station.name,
        style: { fontFamily: LABEL_FONT, fontSize: 13, fontWeight: "600", fill: 0xffffff, stroke: { color: 0x1b1f24, width: 4 } },
      });
      label.anchor.set(0.5, 1);
      // High enough to clear a full stockpile stacked behind the platform.
      label.position.set(anchor.x, anchor.y - STATION_LABEL_RISE);
      this.labelLayer.addChild(label);
      if (station.kind !== "freight") continue;
      const stock = new Text({
        text: "",
        style: { fontFamily: LABEL_FONT, fontSize: 12, fontWeight: "700", fill: MATERIALS, stroke: { color: 0x1b1f24, width: 4 } },
      });
      // Above the name: below the platform it would run into factory labels.
      stock.anchor.set(0.5, 1);
      stock.position.set(anchor.x, anchor.y - STATION_LABEL_RISE - 16);
      this.labelLayer.addChild(stock);
      this.stockLabels.push({ station, label: stock });
    }
  }

  private drawTrack(): void {
    const g = this.trackLayer.clear();
    const { width, track } = this.world;
    const pieces: Array<{ tile: number; entry: Dir; exit: Dir; to: number }> = [];
    for (let tile = 0; tile < track.length; tile++) {
      const edges = edgesOf(track[tile]!);
      if (edges.length === 1) {
        const station = this.world.stations.get(this.world.stationOf[tile]!);
        // A straight piece extrapolates linearly past t = 1, so an exit's line carries on past the map edge.
        const offMap = station?.exit === opposite(edges[0]!) && this.world.neighbor(tile, station.exit) < 0;
        // Otherwise a dead end: half a tile of track ending at a buffer stop.
        pieces.push({ tile, entry: edges[0]!, exit: opposite(edges[0]!), to: offMap ? EXIT_OVERHANG : 0.5 });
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
        const b = segPoint(width, p, Math.min(Math.max(1, p.to), t + 0.01));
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
      if (piece.to >= 1) continue;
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
    const outline = (x0: number, y0: number, x1: number, y1: number, color: number) => {
      g.poly([toScreen(x0, y0), toScreen(x1, y0), toScreen(x1, y1), toScreen(x0, y1)]).stroke({ width: 2, color, alpha: 0.7 });
    };
    const factoryCatchment = (f: Factory) => {
      const reach = FACTORY_CATCHMENT;
      outline(f.x - reach, f.y - reach, f.x + FACTORY_SIZE + reach, f.y + FACTORY_SIZE + reach, FACTORY_OUTLINE);
    };
    if (overlay.showCatchments) {
      for (const town of this.world.towns) {
        outline(town.x - CATCHMENT, town.y - CATCHMENT, town.x + CATCHMENT + 1, town.y + CATCHMENT + 1, TOWN_OUTLINE);
      }
      for (const factory of this.world.factories) factoryCatchment(factory);
    }
    // A selected factory shows its catchment even when the Station tool is not drawing them all.
    const selected = this.world.factories.find((f) => f.id === overlay.selectedFactoryId);
    if (selected && !overlay.showCatchments) factoryCatchment(selected);
    if (overlay.hover !== null) {
      g.poly(this.tileCorners(overlay.hover)).stroke({ width: 1.5, color: 0xffffff, alpha: 0.8 });
    }
  }

  private drawTrains(selectedId: number | null): void {
    const g = this.trainLayer.clear();
    const { width } = this.world;
    const cars: Array<{ depth: number; train: Train; corners: Pt[]; load: number; front: Pt; back: Pt }> = [];
    for (const train of this.world.trains) {
      if (train.status === "away") continue;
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
        const load = Math.min(WAGON_CAPACITY, Math.max(0, train.cargo - i * WAGON_CAPACITY));
        cars.push({ depth: front.x + front.y + back.x + back.y, train, corners, load, front, back });
      }
    }
    cars.sort((a, b) => a.depth - b.depth);
    for (const { train, corners, load, front, back } of cars) {
      const freight = train.kind === "freight";
      const height = freight ? WAGON_HEIGHT : CAR_HEIGHT;
      g.poly(corners).fill(shade(train.color, 0.55));
      // Side walls: join each base edge to the raised top edge.
      for (let k = 0; k < 4; k++) {
        const a = corners[k]!;
        const b = corners[(k + 1) % 4]!;
        g.poly([a.x, a.y, b.x, b.y, b.x, b.y - height, a.x, a.y - height]).fill(shade(train.color, 0.7));
      }
      // Passenger cars have a roof; open wagons a floor, with their load on it as white cubes in a row.
      const top = corners.map((c) => ({ x: c.x, y: c.y - height }));
      g.poly(top).fill(freight ? shade(train.color, 0.35) : train.color);
      if (train.id === selectedId) g.poly(top).stroke({ width: 2, color: 0xffffff });
      const cubes = Math.ceil(load / TONNES_PER_CUBE);
      for (let j = 0; j < cubes; j++) {
        const f = (j + 0.5) / cubes;
        this.drawCube(g, front.x + (back.x - front.x) * f, front.y + (back.y - front.y) * f, height - 2);
      }
    }
  }

  /** One white cube of materials centred on grid point (x, y), its base `base` pixels up. */
  private drawCube(g: Graphics, x: number, y: number, base: number): void {
    const half = CUBE_SIZE / 2;
    this.drawBox(g, x - half, y - half, x + half, y + half, base, CUBE_HEIGHT, CUBE_COLORS);
    // Outline the visible edges so stacked and neighbouring cubes read as separate blocks.
    const top = base + CUBE_HEIGHT;
    const north = toScreen(x - half, y - half);
    const east = toScreen(x + half, y - half);
    const south = toScreen(x + half, y + half);
    const west = toScreen(x - half, y + half);
    g.poly([north.x, north.y - top, east.x, east.y - top, south.x, south.y - top, west.x, west.y - top])
      .moveTo(west.x, west.y - top)
      .lineTo(west.x, west.y - base)
      .lineTo(south.x, south.y - base)
      .lineTo(east.x, east.y - base)
      .lineTo(east.x, east.y - top)
      .moveTo(south.x, south.y - top)
      .lineTo(south.x, south.y - base)
      .stroke({ width: 0.75, color: CUBE_EDGE });
  }

  /** Each freight station's stockpile as cubes on its yard, filling a layer before stacking the next. */
  private drawMaterials(): void {
    const g = this.materialLayer.clear();
    const { width } = this.world;
    const cubes: Array<{ x: number; y: number; layer: number }> = [];
    for (const station of this.world.stations.values()) {
      if (station.kind !== "freight") continue;
      const tiles = station.yard;
      const slots = tiles.length * CUBE_SLOTS.length;
      const count = Math.ceil(station.stock / TONNES_PER_CUBE);
      for (let i = 0; i < count && slots > 0; i++) {
        const tile = tiles[Math.floor((i % slots) / CUBE_SLOTS.length)]!;
        const [ox, oy] = CUBE_SLOTS[i % CUBE_SLOTS.length]!;
        cubes.push({ x: (tile % width) + ox, y: Math.floor(tile / width) + oy, layer: Math.floor(i / slots) });
      }
    }
    // Back to front, then bottom to top, so nearer and higher cubes overlap the rest.
    cubes.sort((a, b) => a.x + a.y - (b.x + b.y) || a.layer - b.layer);
    for (const { x, y, layer } of cubes) this.drawCube(g, x, y, layer * CUBE_HEIGHT);
  }
}
