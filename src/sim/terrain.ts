import { createRng } from "./rng";

export type Terrain = "grass" | "water" | "forest";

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
  return terrain;
}
