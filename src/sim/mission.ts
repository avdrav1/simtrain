/**
 * Missions: one map, one mechanic, one goal, on a fixed seed so every player gets the same map. The
 * steel mission is the first, a prototype for campaign maps that each teach one thing and then let
 * the player get on with it. A mission's map offers only the tools it teaches (see `offers` in
 * campaign.ts); its goal lives on World.goal, its definition here, so a save names only which mission
 * it is. campaign.ts builds the map (this module stays free of the generator, which save.ts needs it to be).
 */
import type { Feature } from "./campaign";
import type { ScenarioConfig } from "./scenario";
import { MINUTES_PER_DAY } from "./time";
import type { World } from "./world";

export const MISSION_IDS = ["steel"] as const;
export type MissionId = (typeof MISSION_IDS)[number];

export interface Mission {
  name: string;
  /** One line for the New game dialog. */
  blurb: string;
  seed: number;
  config: ScenarioConfig;
  /** Money to start with: the budget. */
  funds: number;
  /** Tonnes of steel the works must make before the deadline (config.deadlineDay). */
  steel: number;
  /** What the map offers: the tools it teaches, and borrowing only if listed. */
  features: readonly Feature[];
}

export const MISSIONS: Record<MissionId, Mission> = {
  steel: {
    name: "Steel mission",
    blurb: "Feed a steel works coal and iron ore, and sell its steel. Make 300 t by the end of May 1884 on $400,000.",
    // A small map with the works, a colliery and an iron mine in a triangle round Stonebridge, and the
    // Main Line Depot, where steel sells best, a long way west: sell near and cheap, or far and dear.
    seed: 17,
    config: { size: 60, towns: 3, factories: 1, deadlineDay: 5, budgetMargin: 1, startYear: 1884, steel: { works: 1, coal: 1, ore: 1 } },
    funds: 400_000,
    steel: 300,
    features: ["select", "track", "station", "bulldoze", "train"],
  },
};

/** The third star: at least this share of the starting money still in hand when the steel is made. */
export const MISSION_KEEP_SHARE = 0.5;

/**
 * The stars a mission's win earns: one for making the steel, one for a full month to spare, and one
 * for finishing with at least half the starting money. Each is false unless the goal is won.
 */
export function missionStars(world: World): { count: number; early: boolean; kept: boolean } {
  const goal = world.goal;
  if (!goal?.steel || goal.status !== "won" || goal.endedAt === null) return { count: 0, early: false, kept: false };
  const early = goal.deadlineDay * MINUTES_PER_DAY - goal.endedAt >= MINUTES_PER_DAY;
  const kept = (world.money ?? 0) >= goal.startingFunds * MISSION_KEEP_SHARE;
  return { count: 1 + Number(early) + Number(kept), early, kept };
}
