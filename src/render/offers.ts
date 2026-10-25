import type { Graphics } from "pixi.js";
import type { World } from "../sim/world";
import { toScreen } from "./iso";

/** The checklist's envelope gold. */
const PETITION_GOLD = 0xffd479;
/** Dash and gap along a petition's line, in screen pixels at zoom 1. */
const DASH = 14;
const GAP = 10;

/**
 * A dashed gold line between the centres of two towns for each petition taken on and not yet run, so
 * the player can see where the line is wanted. Drawn into `g` (a layer under the trains) each frame.
 */
export function drawPetitions(g: Graphics, world: World, zoom: number): void {
  // Never thinner on screen than at zoom 1.
  const k = Math.max(1, 1 / zoom);
  for (const r of world.requests) {
    if (r.kind !== "petition" || !r.accepted || r.progress >= 1) continue;
    const from = world.towns.find((t) => t.id === r.townId);
    const to = world.towns.find((t) => t.id === r.toTownId);
    if (!from || !to) continue;
    const a = toScreen(from.x + 0.5, from.y + 0.5);
    const b = toScreen(to.x + 0.5, to.y + 0.5);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) continue;
    const [ux, uy] = [(b.x - a.x) / length, (b.y - a.y) / length];
    for (let at = 0; at < length; at += (DASH + GAP) * k) {
      const end = Math.min(length, at + DASH * k);
      g.moveTo(a.x + ux * at, a.y + uy * at).lineTo(a.x + ux * end, a.y + uy * end);
    }
    g.stroke({ width: 3 * k, color: PETITION_GOLD, alpha: 0.85, cap: "round" });
  }
}
