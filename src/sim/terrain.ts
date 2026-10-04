import { createRng } from "./rng";

/**
 * What a tile of land is. Water takes a bridge and mountain a tunnel; hill, rock and marsh cost more
 * to lay track on; towns build on grass, forest (cleared), hill and rock, never on mountain or marsh.
 */
export type Terrain = "grass" | "water" | "forest" | "hill" | "mountain" | "rock" | "marsh";

/** Smooth value noise sampled on a coarse lattice, so terrain forms lakes and woods rather than static. */
function valueNoise(width: number, height: number, cell: number, rng: () => number): Float32Array {
  const lw = Math.ceil(width / cell) + 2;
  const lh = Math.ceil(height / cell) + 2;
  const lattice = Float32Array.from({ length: lw * lh }, () => rng());
  const out = new Float32Array(width * height);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gx = x / cell;
      const gy = y / cell;
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const tx = smooth(gx - x0);
      const ty = smooth(gy - y0);
      const at = (ix: number, iy: number) => lattice[iy * lw + ix] ?? 0;
      const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
      const bottom = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
      out[y * width + x] = top * (1 - ty) + bottom * ty;
    }
  }
  return out;
}

function fractal(width: number, height: number, rng: () => number): Float32Array {
  const coarse = valueNoise(width, height, 16, rng);
  const fine = valueNoise(width, height, 5, rng);
  return coarse.map((v, i) => v * 0.7 + (fine[i] ?? 0) * 0.3);
}

/** Ridged noise: 1 along winding crests, falling away either side, for ranges of mountains. */
function ridges(width: number, height: number, rng: () => number): Float32Array {
  const coarse = valueNoise(width, height, 22, rng);
  const fine = valueNoise(width, height, 7, rng);
  return coarse.map((v, i) => (1 - Math.abs(2 * v - 1)) * 0.8 + (fine[i] ?? 0) * 0.2);
}

/** Mountains along the crests of the ridges, with hills round them. */
const MOUNTAIN = 0.86;
const HILL = 0.78;
/** Rocky ground and marsh where their own noise is high: marsh only near water. */
const ROCK = 0.72;
const MARSH = 0.6;
const MARSH_REACH = 2;
/** Rivers per map, a tile or two wide, winding from one edge towards the other. */
const RIVERS = 2;

export function generateTerrain(width: number, height: number, seed: number): Terrain[] {
  const rng = createRng(seed);
  const water = fractal(width, height, rng);
  const woods = fractal(width, height, rng);
  const terrain: Terrain[] = [];
  for (let i = 0; i < width * height; i++) {
    const w = water[i] ?? 1;
    const f = woods[i] ?? 0;
    terrain.push(w < 0.3 ? "water" : f > 0.6 ? "forest" : "grass");
  }
  // Mountains, hills, rivers, rock and marsh come from a stream of their own on top.
  const more = createRng(seed ^ 0x6d6f756e);
  const ridge = ridges(width, height, more);
  const rocks = valueNoise(width, height, 6, more);
  const reeds = valueNoise(width, height, 5, more);
  for (let i = 0; i < width * height; i++) {
    if (terrain[i] === "water") continue;
    const r = ridge[i] ?? 0;
    if (r > MOUNTAIN) terrain[i] = "mountain";
    else if (r > HILL) terrain[i] = "hill";
    else if (terrain[i] === "grass" && (rocks[i] ?? 0) > ROCK) terrain[i] = "rock";
  }
  for (let k = 0; k < RIVERS; k++) carveRiver(terrain, width, height, more);
  // Marsh on low ground beside water.
  const nearWater = (x: number, y: number) => {
    for (let dy = -MARSH_REACH; dy <= MARSH_REACH; dy++) {
      for (let dx = -MARSH_REACH; dx <= MARSH_REACH; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && terrain[ny * width + nx] === "water") return true;
      }
    }
    return false;
  };
  const marsh: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (terrain[i] === "grass" && (reeds[i] ?? 0) > MARSH && nearWater(x, y)) marsh.push(i);
    }
  }
  for (const i of marsh) terrain[i] = "marsh";
  return terrain;
}

/**
 * A river: from a point on one edge, winding across towards the far edge, a tile wide (two in
 * places), until it reaches the edge or other water. It goes round mountains rather than through.
 */
function carveRiver(terrain: Terrain[], width: number, height: number, rng: () => number): void {
  const across = rng() < 0.5;
  const span = across ? height : width;
  const length = across ? width : height;
  let k = Math.floor(span * (0.2 + 0.6 * rng()));
  let drift = 0;
  const at = (along: number, side: number) => (across ? side * width + along : along * width + side);
  for (let along = 0; along < length; along++) {
    drift = Math.max(-1, Math.min(1, drift + (rng() - 0.5) * 0.9));
    const step = Math.round(drift);
    const next = Math.max(1, Math.min(span - 2, k + step));
    // Round a mountain: try the other way, or straight on.
    k = terrain[at(along, next)] !== "mountain" ? next : terrain[at(along, k)] !== "mountain" ? k : next;
    const here = at(along, k);
    if (along > length / 3 && terrain[here] === "water") return;
    if (terrain[here] !== "mountain") terrain[here] = "water";
    // Banks between steps sideways, so the river stays joined edge to edge.
    if (step !== 0 && along > 0) {
      const bank = at(along - 1, k);
      if (terrain[bank] !== "mountain") terrain[bank] = "water";
    }
    if (rng() < 0.3 && terrain[at(along, Math.min(span - 1, k + 1))] !== "mountain") terrain[at(along, Math.min(span - 1, k + 1))] = "water";
  }
}
