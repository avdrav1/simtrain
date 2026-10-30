import type { Graphics } from "pixi.js";
import type { BuildingUse } from "../sim/growth";
import { multiply } from "./daylight";
import { project } from "./iso";
import type { Lamp, Tier } from "./lights";
import { type Season, snowCapped } from "./seasons";

/**
 * Town buildings. Each one stays inside its own tile, so the renderer's back-to-front tile order
 * still overlaps them correctly; what varies is the footprint, the height, the roof and the
 * materials, all picked from a hash of the tile so a building looks the same every time it is drawn.
 *
 * One storey is a house with a pitched roof; two a terrace or small block; three a brick or stone
 * block, sometimes L-shaped, with rooftop plant; four a tower, either glass on a podium or stone
 * with a setback, crowned with plant or a mast. Five and up, whatever the use, is a steel-frame
 * skyscraper in the Chicago manner: a stone base, a tall brick or terracotta shaft and a cornice.
 */

type Rgb = number;

const HOUSE_WALLS: Rgb[] = [0xeee3cf, 0xf2ead8, 0xe8d7b5, 0xdcc9a8, 0xe9ddd0, 0xd9b99a];
const HOUSE_ROOFS: Rgb[] = [0xb5523b, 0x8c5a3c, 0x4f6d8f, 0x7a7a7a, 0xa0663a, 0x9b4434, 0x5d6b4f];
const BLOCK_WALLS: Rgb[] = [0xb5654a, 0xa85b44, 0xe4d6bd, 0xd2c4a8, 0xc9c3b8, 0xbfa58a];
const MIDRISE_WALLS: Rgb[] = [0xd3dbe2, 0xdcd3c4, 0xc8b9a2, 0xb9a48c, 0xa9574a, 0xc4c9cc];
const GLASS: Rgb[] = [0x8fb3d1, 0x7ea7c9, 0x9bb8c9, 0x6f93b5];
const STONE_TOWER: Rgb[] = [0xd8d2c4, 0xc4c9cf, 0xbfb3a0];
/** Skyscraper shafts: brick, red brick, and buff terracotta. */
const SKYSCRAPER_WALLS: Rgb[] = [0xb8865b, 0xa0715a, 0xc9b79c];
const SKYSCRAPER_BASE = 0x8a8178;
const FLAT_ROOF = 0x8a8580;
const ROOFTOP = 0x9aa0a6;
const CHIMNEY = 0x8d6e5c;
const MAST = 0x5b636b;
/** Shop awnings, and the walls of workshops. */
const AWNINGS: Rgb[] = [0xd9534f, 0x2f7fd8, 0x3fa96b, 0xf2b134];
const WORK_WALLS: Rgb[] = [0x9a8f84, 0x7d8590, 0xa0674b, 0x8b7b6b];
const WORK_ROOF = 0x6d747b;
/** Lit windows at night, warm and a little varied. */
export const LIT: Rgb[] = [0xffd87a, 0xffe6a3, 0xffc861];

/**
 * How the building being drawn is coloured. By day colours are as they are; the night drawing darkens
 * every colour (the map's night tint, baked in) except lit windows, which stay bright.
 */
let paint: (c: Rgb) => Rgb = (c) => c;
let night = false;
/** The building's place in the evening's lighting (see lights.ts), while its night drawing is made. */
let lamp: Lamp | undefined;
/** Roofs and the tops of blocks under the season's snow. */
let roofing: (c: Rgb) => Rgb = (c) => c;

/** Pixels per storey. */
const STOREY = 9;

/** A spread of hash values for one tile: `pick(k, n)` is the k-th choice among n. */
function hasher(tile: number): (k: number, n: number) => number {
  return (k, n) => {
    let h = Math.imul((tile + 1) * 2654435761 + k * 40503, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) % n;
  };
}

function shade(color: Rgb, factor: number): Rgb {
  const r = Math.min(255, Math.round(((color >> 16) & 0xff) * factor));
  const g = Math.min(255, Math.round(((color >> 8) & 0xff) * factor));
  const b = Math.min(255, Math.round((color & 0xff) * factor));
  return (r << 16) | (g << 8) | b;
}

/**
 * A point on the ground plane at view (x, y), lifted `z` pixels. Buildings are drawn in view space,
 * where the faces at the far x and y of a box are always the ones turned to the viewer.
 */
function at(x: number, y: number, z: number): [number, number] {
  const p = project(x, y);
  return [p.x, p.y - z];
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Walls and a flat top for `box` from height `lo` to `hi`. Only the walls facing the viewer show:
 * the south-west one (lit) and the south-east one (in shade).
 */
function block(g: Graphics, b: Box, lo: number, hi: number, wall: Rgb, top: Rgb): void {
  g.poly([...at(b.x0, b.y1, lo), ...at(b.x1, b.y1, lo), ...at(b.x1, b.y1, hi), ...at(b.x0, b.y1, hi)]).fill(paint(wall));
  g.poly([...at(b.x1, b.y1, lo), ...at(b.x1, b.y0, lo), ...at(b.x1, b.y0, hi), ...at(b.x1, b.y1, hi)]).fill(paint(shade(wall, 0.8)));
  g.poly([...at(b.x0, b.y0, hi), ...at(b.x1, b.y0, hi), ...at(b.x1, b.y1, hi), ...at(b.x0, b.y1, hi)]).fill(paint(roofing(top)));
}

/** A pitched roof on `box` at height `h`, its ridge `rise` pixels higher and running along x or y. */
function gable(g: Graphics, b: Box, h: number, rise: number, alongX: boolean, pitch: Rgb, wall: Rgb): void {
  const roof = roofing(pitch);
  if (alongX) {
    const ym = (b.y0 + b.y1) / 2;
    // The far slope first, then the near one over it, then the gable end on the shaded wall.
    g.poly([...at(b.x0, b.y0, h), ...at(b.x1, b.y0, h), ...at(b.x1, ym, h + rise), ...at(b.x0, ym, h + rise)]).fill(paint(shade(roof, 1.12)));
    g.poly([...at(b.x0, b.y1, h), ...at(b.x1, b.y1, h), ...at(b.x1, ym, h + rise), ...at(b.x0, ym, h + rise)]).fill(paint(roof));
    g.poly([...at(b.x1, b.y1, h), ...at(b.x1, b.y0, h), ...at(b.x1, ym, h + rise)]).fill(paint(shade(wall, 0.8)));
  } else {
    const xm = (b.x0 + b.x1) / 2;
    g.poly([...at(b.x0, b.y0, h), ...at(b.x0, b.y1, h), ...at(xm, b.y1, h + rise), ...at(xm, b.y0, h + rise)]).fill(paint(shade(roof, 1.12)));
    g.poly([...at(b.x1, b.y0, h), ...at(b.x1, b.y1, h), ...at(xm, b.y1, h + rise), ...at(xm, b.y0, h + rise)]).fill(paint(shade(roof, 0.85)));
    g.poly([...at(b.x0, b.y1, h), ...at(b.x1, b.y1, h), ...at(xm, b.y1, h + rise)]).fill(paint(wall));
  }
}

/**
 * Rows of windows on both visible walls of `box`, one row per `storey` pixels between `lo` and `hi`,
 * `cols` to a wall.
 */
function windows(g: Graphics, b: Box, lo: number, hi: number, storey: number, cols: number, glass: Rgb): void {
  const faces: Array<{ a: [number, number]; b: [number, number]; color: Rgb }> = [
    { a: [b.x0, b.y1], b: [b.x1, b.y1], color: glass },
    { a: [b.x1, b.y1], b: [b.x1, b.y0], color: shade(glass, 0.78) },
  ];
  let k = 0;
  for (const face of faces) {
    const lit: Array<number[]> = [];
    let dark = 0;
    const len = Math.hypot(face.b[0] - face.a[0], face.b[1] - face.a[1]);
    const n = Math.max(1, Math.round(cols * len * 1.6));
    for (let z = lo + storey * 0.35; z + storey * 0.4 <= hi; z += storey) {
      for (let i = 0; i < n; i++) {
        const u0 = (i + 0.22) / n;
        const u1 = (i + 0.78) / n;
        const p = (u: number) => [face.a[0] + (face.b[0] - face.a[0]) * u, face.a[1] + (face.b[1] - face.a[1]) * u] as const;
        const [ax, ay] = p(u0);
        const [bx, by] = p(u1);
        const top = z + storey * 0.45;
        const pane = [...at(ax, ay, z), ...at(bx, by, z), ...at(bx, by, top), ...at(ax, ay, top)];
        // At night about two windows in three are lit (fewer in a town no train serves, more in a
        // well-served one), picked by position so they stay put.
        if (night && paneLit(windowHash(ax + ay * 7 + z * 13 + k++), lamp?.tier ?? "lit")) lit.push(pane);
        else {
          g.poly(pane);
          dark++;
        }
      }
    }
    if (dark > 0) g.fill(paint(face.color));
    for (const [i, pane] of lit.entries()) g.poly(pane).fill(litPane(LIT[i % LIT.length]!, lamp));
  }
}

/** A box of plant (lift motor room, air handling) on a flat roof. */
function rooftop(g: Graphics, b: Box, h: number, pick: (k: number, n: number) => number): void {
  const w = (b.x1 - b.x0) * (0.3 + pick(20, 3) * 0.08);
  const d = (b.y1 - b.y0) * (0.3 + pick(21, 3) * 0.08);
  const x0 = b.x0 + (b.x1 - b.x0 - w) * (0.2 + pick(22, 4) * 0.2);
  const y0 = b.y0 + (b.y1 - b.y0 - d) * (0.2 + pick(23, 4) * 0.2);
  block(g, { x0, y0, x1: x0 + w, y1: y0 + d }, h, h + 4 + pick(24, 3), ROOFTOP, shade(ROOFTOP, 1.1));
}

/** A rectangle inside tile (x, y) whose sides are `w` and `d` tiles, placed by the hash. */
function footprint(x: number, y: number, w: number, d: number, pick: (k: number, n: number) => number): Box {
  const x0 = x + 0.08 + (0.84 - w) * (pick(30, 5) / 4);
  const y0 = y + 0.08 + (0.84 - d) * (pick(31, 5) / 4);
  return { x0, y0, x1: x0 + w, y1: y0 + d };
}

/** Whether a window with hash `h` is lit at night in a town of `tier`: 1 in 6, 1 in 3, 2 in 3 or 3 in 4. */
export function paneLit(h: number, tier: Tier): boolean {
  switch (tier) {
    case "dark":
      return h % 6 === 1;
    case "dim":
      return h % 3 === 1;
    case "bright":
      return h % 4 !== 0;
    default:
      return h % 3 !== 0;
  }
}

/**
 * A lit window's colour in the night drawing: full red, the green of its warm `color`, and the
 * building's turn to light (0–63, see lights.ts) carried in the blue, which stays in the warm range
 * the windows have always had. The dusk filter reads the turn back to light it in its time.
 */
export function litPane(color: Rgb, of: Lamp | undefined): Rgb {
  return of ? 0xff0000 | (color & 0xff00) | (0x60 + of.code) : color;
}

function windowHash(v: number): number {
  let h = Math.imul(Math.round(v * 1000) | 0, 0x9e3779b1);
  h ^= h >>> 15;
  return h >>> 0;
}

/**
 * Draws the building on `tile`, at view tile (x, y): a home by its height, a shop, or a workplace,
 * its roofs under the season's snow. With `nightTint`, its colours are darkened by that tint and
 * most of its windows are lit, for the map's night drawing, with `light` saying how many and when.
 */
export function drawBuilding(g: Graphics, x: number, y: number, tile: number, level: number, use: BuildingUse, season: Season, nightTint?: Rgb, light?: Lamp): void {
  const pick = hasher(tile);
  night = nightTint !== undefined;
  lamp = night ? light : undefined;
  paint = nightTint === undefined ? (c) => c : (c) => multiply(c, nightTint);
  roofing = (c) => snowCapped(c, season);
  try {
    if (level >= 5) return skyscraper(g, x, y, level, pick);
    if (use === "shop") return shopfront(g, x, y, level, pick);
    if (use === "work") return workplace(g, x, y, level, pick);
    switch (level) {
      case 1:
        return house(g, x, y, pick);
      case 2:
        return terrace(g, x, y, pick);
      case 3:
        return midrise(g, x, y, pick);
      default:
        return tower(g, x, y, pick);
    }
  } finally {
    night = false;
    lamp = undefined;
    paint = (c) => c;
    roofing = (c) => c;
  }
}

/**
 * Five storeys and up: a steel-frame skyscraper. A two-storey stone base, a shaft of brick or
 * terracotta with its grid of windows, and a cornice standing proud of the walls at the top.
 */
function skyscraper(g: Graphics, x: number, y: number, level: number, pick: (k: number, n: number) => number): void {
  const b: Box = { x0: x + 0.12, y0: y + 0.12, x1: x + 0.88, y1: y + 0.88 };
  const h = level * STOREY + 10;
  const baseH = 2 * STOREY;
  const cornice = h - 4;
  const wall = SKYSCRAPER_WALLS[pick(4, SKYSCRAPER_WALLS.length)]!;
  const glass = pick(10, 2) === 0 ? 0x4f6274 : 0x5f7488;
  block(g, b, 0, baseH, SKYSCRAPER_BASE, FLAT_ROOF);
  windows(g, b, 0, baseH, baseH / 2, 1.2, glass);
  block(g, b, baseH, cornice, wall, FLAT_ROOF);
  windows(g, b, baseH, cornice - 2, STOREY, 1.8, glass);
  // The cornice: a dark band a little wider than the shaft, capping it.
  const c: Box = { x0: b.x0 - 0.03, y0: b.y0 - 0.03, x1: b.x1 + 0.03, y1: b.y1 + 0.03 };
  block(g, c, cornice, h, shade(wall, 0.72), FLAT_ROOF);
  rooftop(g, b, h, pick);
}

/** A shop: a flat-roofed block with a glazed front under a coloured awning, and flats above. */
function shopfront(g: Graphics, x: number, y: number, level: number, pick: (k: number, n: number) => number): void {
  const b = footprint(x, y, 0.62 + pick(1, 3) * 0.05, 0.62 + pick(2, 3) * 0.05, pick);
  const h = level * STOREY + 4;
  block(g, b, 0, h, BLOCK_WALLS[pick(4, BLOCK_WALLS.length)]!, FLAT_ROOF);
  windows(g, b, 0, 5, 5, 2, 0x9fc3dc);
  if (level > 1) windows(g, b, STOREY, h, STOREY, 1.2, 0x5f7488);
  // The awning: a band round the two fronts, standing a little proud of the walls.
  const awning = AWNINGS[pick(20, AWNINGS.length)]!;
  const a: Box = { x0: b.x0 - 0.03, y0: b.y0 - 0.03, x1: b.x1 + 0.03, y1: b.y1 + 0.03 };
  g.poly([...at(a.x0, a.y1, 5), ...at(a.x1, a.y1, 5), ...at(a.x1, a.y1, 7), ...at(a.x0, a.y1, 7)]).fill(paint(awning));
  g.poly([...at(a.x1, a.y1, 5), ...at(a.x1, a.y0, 5), ...at(a.x1, a.y0, 7), ...at(a.x1, a.y1, 7)]).fill(paint(shade(awning, 0.8)));
  if (level >= 3) rooftop(g, b, h, pick);
}

/** A workplace: a workshop with a sawtooth roof up to two storeys, an office block of glass above. */
function workplace(g: Graphics, x: number, y: number, level: number, pick: (k: number, n: number) => number): void {
  if (level >= 3) {
    const b = footprint(x, y, 0.7, 0.7, pick);
    const h = level * STOREY + 6 + pick(6, 4) * 3;
    block(g, b, 0, h, GLASS[pick(4, GLASS.length)]!, FLAT_ROOF);
    windows(g, b, 0, h, STOREY, 2, 0x3f5263);
    rooftop(g, b, h, pick);
    return;
  }
  const alongX = pick(3, 2) === 0;
  const b = footprint(x, y, alongX ? 0.74 : 0.6, alongX ? 0.6 : 0.74, pick);
  const h = level * STOREY + 3;
  const wall = WORK_WALLS[pick(4, WORK_WALLS.length)]!;
  block(g, b, 0, h, wall, wall);
  windows(g, b, 0, h, h, 1.2, 0x5f7488);
  // Three ridges across the long side, back to front, each with its glazed face toward the viewer.
  for (let i = 0; i < 3; i++) {
    const part: Box = alongX
      ? { x0: b.x0 + ((b.x1 - b.x0) * i) / 3, y0: b.y0, x1: b.x0 + ((b.x1 - b.x0) * (i + 1)) / 3, y1: b.y1 }
      : { x0: b.x0, y0: b.y0 + ((b.y1 - b.y0) * i) / 3, x1: b.x1, y1: b.y0 + ((b.y1 - b.y0) * (i + 1)) / 3 };
    gable(g, part, h, 5, !alongX, WORK_ROOF, wall);
  }
}

/** A house: a long, low box with a pitched roof, and now and then a chimney. */
function house(g: Graphics, x: number, y: number, pick: (k: number, n: number) => number): void {
  const long = 0.5 + pick(1, 4) * 0.07;
  const short = 0.36 + pick(2, 4) * 0.05;
  const alongX = pick(3, 2) === 0;
  const b = footprint(x, y, alongX ? long : short, alongX ? short : long, pick);
  const wall = HOUSE_WALLS[pick(4, HOUSE_WALLS.length)]!;
  const roof = HOUSE_ROOFS[pick(5, HOUSE_ROOFS.length)]!;
  const h = 8 + pick(6, 4);
  block(g, b, 0, h, wall, wall);
  windows(g, b, 0, h, h, 1.2, 0x5f7488);
  if (pick(7, 3) === 0) {
    // The chimney goes up before the roof, so the near slope hides its foot.
    const cx = alongX ? b.x0 + (b.x1 - b.x0) * 0.25 : (b.x0 + b.x1) / 2 + 0.03;
    const cy = alongX ? (b.y0 + b.y1) / 2 - 0.03 : b.y0 + (b.y1 - b.y0) * 0.25;
    block(g, { x0: cx, y0: cy, x1: cx + 0.07, y1: cy + 0.07 }, h, h + 12, CHIMNEY, shade(CHIMNEY, 0.7));
  }
  gable(g, b, h, 7 + pick(8, 3), alongX, roof, wall);
}

/** Two storeys: a brick terrace with a pitched roof, or a small flat-roofed block. */
function terrace(g: Graphics, x: number, y: number, pick: (k: number, n: number) => number): void {
  const alongX = pick(3, 2) === 0;
  const long = 0.66 + pick(1, 3) * 0.06;
  const short = 0.46 + pick(2, 3) * 0.05;
  const b = footprint(x, y, alongX ? long : short, alongX ? short : long, pick);
  const wall = BLOCK_WALLS[pick(4, BLOCK_WALLS.length)]!;
  const h = 2 * STOREY + pick(6, 4);
  const pitched = pick(9, 3) !== 0;
  block(g, b, 0, h, wall, pitched ? wall : FLAT_ROOF);
  windows(g, b, 0, h, h / 2, 1.6, 0x56697c);
  if (pitched) gable(g, b, h, 8, alongX, HOUSE_ROOFS[pick(5, HOUSE_ROOFS.length)]!, wall);
  else rooftop(g, b, h, pick);
}

/** Three storeys: a block, sometimes with a lower wing making an L, with plant on its flat roof. */
function midrise(g: Graphics, x: number, y: number, pick: (k: number, n: number) => number): void {
  const wall = MIDRISE_WALLS[pick(4, MIDRISE_WALLS.length)]!;
  const glass = pick(10, 2) === 0 ? 0x4f6274 : 0x6c8094;
  const h = 3 * STOREY + 4 + pick(6, 6);
  if (pick(11, 2) === 0) {
    // An L: a lower wing along the back, then the main block in front, so it overlaps the wing.
    const wingH = 2 * STOREY + 2;
    const wing: Box = { x0: x + 0.08, y0: y + 0.08, x1: x + 0.92, y1: y + 0.42 };
    block(g, wing, 0, wingH, shade(wall, 0.95), FLAT_ROOF);
    windows(g, wing, 0, wingH, STOREY, 1.6, glass);
    const main: Box = pick(12, 2) === 0
      ? { x0: x + 0.08, y0: y + 0.3, x1: x + 0.52, y1: y + 0.92 }
      : { x0: x + 0.48, y0: y + 0.3, x1: x + 0.92, y1: y + 0.92 };
    block(g, main, 0, h, wall, FLAT_ROOF);
    windows(g, main, 0, h, STOREY + 1, 1.6, glass);
    rooftop(g, main, h, pick);
    return;
  }
  const side = 0.66 + pick(1, 3) * 0.06;
  const b = footprint(x, y, side, 0.62 + pick(2, 3) * 0.06, pick);
  block(g, b, 0, h, wall, FLAT_ROOF);
  windows(g, b, 0, h, STOREY + 1, 1.6, glass);
  rooftop(g, b, h, pick);
}

/** Four storeys and up: glass on a stone podium, or a stone tower that steps back, with plant or a mast on top. */
function tower(g: Graphics, x: number, y: number, pick: (k: number, n: number) => number): void {
  const total = 6 * STOREY + 6 + pick(6, 5) * 7;
  if (pick(13, 2) === 0) {
    const podium: Box = { x0: x + 0.06, y0: y + 0.06, x1: x + 0.94, y1: y + 0.94 };
    const stone = STONE_TOWER[pick(14, STONE_TOWER.length)]!;
    const podiumH = STOREY + 4;
    block(g, podium, 0, podiumH, stone, FLAT_ROOF);
    windows(g, podium, 0, podiumH, podiumH, 1.4, 0x4a5a6a);
    const glass = GLASS[pick(15, GLASS.length)]!;
    const inset = 0.17 + pick(16, 3) * 0.04;
    const shaft: Box = { x0: x + inset, y0: y + inset, x1: x + 1 - inset, y1: y + 1 - inset };
    block(g, shaft, podiumH, total, glass, shade(glass, 0.75));
    // Mullions and floor lines over the glass.
    windows(g, shaft, podiumH, total, 6, 2.2, shade(glass, 1.18));
    if (pick(17, 2) === 0) mast(g, shaft, total);
    else rooftop(g, shaft, total, pick);
    return;
  }
  const stone = STONE_TOWER[pick(14, STONE_TOWER.length)]!;
  const lower: Box = { x0: x + 0.08, y0: y + 0.08, x1: x + 0.92, y1: y + 0.92 };
  const step = Math.round(total * 0.6);
  block(g, lower, 0, step, stone, FLAT_ROOF);
  windows(g, lower, 0, step, STOREY, 1.8, 0x55687a);
  const upper: Box = { x0: x + 0.24, y0: y + 0.24, x1: x + 0.8, y1: y + 0.8 };
  block(g, upper, step, total, shade(stone, 1.04), FLAT_ROOF);
  windows(g, upper, step, total, STOREY, 1.8, 0x55687a);
  if (pick(17, 3) === 0) mast(g, upper, total);
  else rooftop(g, upper, total, pick);
}

function mast(g: Graphics, b: Box, h: number): void {
  const [mx, my] = at((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, h);
  g.moveTo(mx, my).lineTo(mx, my - 16).stroke({ width: 1.5, color: paint(MAST) });
  g.circle(mx, my - 16, 1.5).fill(0xd8433b);
}

/** A business's sign colour, kept bright at night (a lit sign). */
const SIGN: Record<"shop" | "hotel" | "office", Rgb> = { shop: 0xe94f3d, hotel: 0xf2b134, office: 0x2f7fd8 };

/**
 * A business of the player's at view (x, y), its north corner as the view shows it: a shop with a
 * striped awning, a hotel with a sign band round its top, or a 2×2 office tower with a company
 * panel. Drawn with the night colours and lit windows when `nightTint` is given, like the town's
 * buildings.
 */
export function drawBusiness(g: Graphics, x: number, y: number, kind: "shop" | "hotel" | "office", season: Season, nightTint?: Rgb, light?: Lamp): void {
  night = nightTint !== undefined;
  lamp = night ? light : undefined;
  paint = nightTint === undefined ? (c) => c : (c) => multiply(c, nightTint);
  roofing = (c) => snowCapped(c, season);
  try {
    if (kind === "shop") shop(g, x, y);
    else if (kind === "hotel") hotel(g, x, y);
    else office(g, x, y);
  } finally {
    night = false;
    lamp = undefined;
    paint = (c) => c;
    roofing = (c) => c;
  }
}

function shop(g: Graphics, x: number, y: number): void {
  const b: Box = { x0: x + 0.12, y0: y + 0.12, x1: x + 0.88, y1: y + 0.88 };
  const h = 11;
  block(g, b, 0, h, 0xf1e6d2, FLAT_ROOF);
  windows(g, b, 0, h, h, 2, 0x9fc3dc);
  // A striped awning out over the lit front, and a sign above it.
  const stripes = 6;
  for (let i = 0; i < stripes; i++) {
    const u0 = b.x0 + ((b.x1 - b.x0) * i) / stripes;
    const u1 = b.x0 + ((b.x1 - b.x0) * (i + 1)) / stripes;
    g.poly([...at(u0, b.y1, h - 2), ...at(u1, b.y1, h - 2), ...at(u1, b.y1 + 0.12, h - 5), ...at(u0, b.y1 + 0.12, h - 5)]).fill(
      paint(i % 2 === 0 ? SIGN.shop : 0xfaf6ee),
    );
  }
  const mid = (b.x0 + b.x1) / 2;
  g.poly([...at(mid - 0.2, b.y1, h), ...at(mid + 0.2, b.y1, h), ...at(mid + 0.2, b.y1, h + 4), ...at(mid - 0.2, b.y1, h + 4)]).fill(SIGN.shop);
}

function hotel(g: Graphics, x: number, y: number): void {
  const b: Box = { x0: x + 0.1, y0: y + 0.1, x1: x + 0.9, y1: y + 0.9 };
  const h = 5 * STOREY;
  block(g, b, 0, h, 0xe8dcc4, FLAT_ROOF);
  windows(g, b, 0, h - 4, STOREY, 1.8, 0x5d7a92);
  // A gold band round the top, its sign.
  block(g, b, h - 4, h, SIGN.hotel, FLAT_ROOF);
  if (!night) return;
  // Lit at night: the band again, unshaded.
  g.poly([...at(b.x0, b.y1, h - 4), ...at(b.x1, b.y1, h - 4), ...at(b.x1, b.y1, h), ...at(b.x0, b.y1, h)]).fill(SIGN.hotel);
}

function office(g: Graphics, x: number, y: number): void {
  const podium: Box = { x0: x + 0.08, y0: y + 0.08, x1: x + 1.92, y1: y + 1.92 };
  block(g, podium, 0, STOREY, 0xc9ccd0, FLAT_ROOF);
  windows(g, podium, 0, STOREY, STOREY, 1.2, 0x4a5a6a);
  const tower: Box = { x0: x + 0.3, y0: y + 0.3, x1: x + 1.7, y1: y + 1.7 };
  const h = 9 * STOREY;
  block(g, tower, STOREY, h, 0x7ea7c9, shade(0x7ea7c9, 0.75));
  windows(g, tower, STOREY, h, 6, 1.4, shade(0x7ea7c9, 1.18));
  // The company's panel near the top of the lit face.
  const mid = (tower.x0 + tower.x1) / 2;
  g.poly([...at(mid - 0.25, tower.y1, h - 12), ...at(mid + 0.25, tower.y1, h - 12), ...at(mid + 0.25, tower.y1, h - 3), ...at(mid - 0.25, tower.y1, h - 3)]).fill(SIGN.office);
  rooftop(g, tower, h, hasher(x * 1000 + y));
}
