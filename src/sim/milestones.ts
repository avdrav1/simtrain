/**
 * Milestones: towns passing sizes, recorded the midnight they are reached and announced as news.
 * Kept in World.milestones and saved. A game's records begin with the map as it stands
 * (World.beginRecords), so a town that starts big isn't announced for it.
 */
import { MINUTES_PER_DAY } from "./time";
import type { World } from "./world";

export interface Milestone {
  id: string;
  /** Day it was reached; null if already reached when records began. */
  day: number | null;
  text: string;
}

/** Populations a town is announced passing. */
export const TOWN_MILESTONES = [1_000, 2_000, 5_000, 10_000, 20_000];

/** Every milestone the map stands past now, each with the group whose highest new one is announced. */
function reached(world: World): Array<{ id: string; text: string; group: string }> {
  const out: Array<{ id: string; text: string; group: string }> = [];
  for (const town of world.towns) {
    const people = world.population(town);
    for (const n of TOWN_MILESTONES) {
      if (people < n) break;
      out.push({
        id: `town:${town.id}:${n}`,
        text: n === 5_000 ? `${town.name} becomes a city: 5,000 people` : `${town.name} passes ${n.toLocaleString("en-US")} people`,
        group: `town:${town.id}`,
      });
    }
  }
  return out;
}

/** Records every milestone already reached, silently. */
export function seedMilestones(world: World): void {
  world.milestones = reached(world).map(({ id, text }) => ({ id, day: null, text }));
}

/** At midnight: records milestones newly reached and announces each town's highest. Seeds silently first if records never began. */
export function checkMilestones(world: World, at: number): void {
  if (world.milestones === null) {
    seedMilestones(world);
    return;
  }
  const recorded = new Set(world.milestones.map((m) => m.id));
  const day = Math.round(at / MINUTES_PER_DAY);
  const highest = new Map<string, string>();
  for (const { id, text, group } of reached(world)) {
    if (recorded.has(id)) continue;
    world.milestones.push({ id, day, text });
    // Listed lowest first, so the last new one in a group is its highest.
    highest.set(group, text);
  }
  for (const text of highest.values()) world.announce(`★ ${text}`, "good");
}
