/** Starting a run (see cards.ts). Kept apart from cards.ts so the card data needs no World. */
import { drawOffer } from "./cards";
import { DEFAULT_SCENARIO, createScenario } from "./scenario";
import type { World } from "./world";

/** A new run: a Normal map with the connect-the-towns goal, and the first cards to pick from. */
export function createRun(seed: number): World {
  const s = Math.floor(Math.abs(seed));
  const world = createScenario(s, DEFAULT_SCENARIO);
  world.run = { seed: s, cards: [], offer: drawOffer(s, []), status: "playing", reason: null, endedAt: null, score: null };
  return world;
}
