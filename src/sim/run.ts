/** Starting a run (see cards.ts). Kept apart from cards.ts so the card data needs no World. */
import { MAX_HEAT, drawOffer } from "./cards";
import { DEFAULT_SCENARIO, createScenario } from "./scenario";
import type { World } from "./world";

/**
 * A new run: a Normal map with the connect-the-towns goal, and the first cards to pick from. `daily`
 * marks it as that UTC day's daily run, always at heat 0; otherwise `heat` sets how hard it is.
 */
export function createRun(seed: number, options: { daily?: string; heat?: number } = {}): World {
  const s = Math.floor(Math.abs(seed));
  const world = createScenario(s, DEFAULT_SCENARIO);
  const heat = options.daily || !Number.isFinite(options.heat) ? 0 : Math.min(MAX_HEAT, Math.max(0, Math.floor(options.heat!)));
  world.run = { seed: s, cards: [], offer: drawOffer(s, []), status: "playing", reason: null, endedAt: null, score: null, daily: options.daily ?? null, heat };
  return world;
}
