/**
 * The campaign: a run of goal maps, each harder than the last, on fixed seeds so every player gets the
 * same maps. Each win earns up to three stars (campaignStars); progress is kept by the HUD. Missions
 * (mission.ts) are built here too, and so is what a map lets the player use (offers).
 */
import { MISSIONS, type MissionId } from "./mission";
import { DEFAULT_SCENARIO, type ScenarioConfig, createMap, createScenario } from "./scenario";
import { MINUTES_PER_DAY } from "./time";
import type { World } from "./world";

/** The tools on the bar: "train" is the Trains list, where trains are bought, and the mode that puts one on a station. */
export type Tool = "select" | "track" | "station" | "signal" | "business" | "land" | "bulldoze" | "train";
/** What a map can keep back until it is taught: a tool, or borrowing from Finances. */
export type Feature = Tool | "loan";

export interface Level {
  name: string;
  blurb: string;
  seed: number;
  config: ScenarioConfig;
  /** What the map offers; absent, everything. */
  features?: readonly Feature[];
}

const level = (name: string, blurb: string, seed: number, config: Partial<ScenarioConfig>): Level => ({
  name,
  blurb,
  seed,
  config: { ...DEFAULT_SCENARIO, ...config },
});

export const CAMPAIGN: Level[] = [
  level("First line", "Three towns on a small map, with money and time to spare.", 11, { size: 60, towns: 3, factories: 1, budgetMargin: 1.6, startYear: 1850 }),
  level("Five towns", "A full-size map: five towns to link before the end of May.", 23, { startYear: 1856 }),
  level("Across the water", "One town is on an island. Bridges cost more than track.", 37, { islandTown: true, deadlineDay: 6, startYear: 1869 }),
  level("Shoestring", "Five towns, barely enough money, and a month less.", 41, { budgetMargin: 1.0, deadlineDay: 4, startYear: 1873 }),
  level("Big country", "A bigger map with seven towns, and until the end of July.", 53, { size: 100, towns: 7, deadlineDay: 7, startYear: 1880 }),
  level("Archipelago", "Six towns, one on an island, on tight money.", 67, { towns: 6, islandTown: true, budgetMargin: 1.0, startYear: 1890 }),
];

/** Starting funds still in hand, as a share of the starting funds, for the third star. */
export const STAR_FUNDS_SHARE = 0.25;

/** A campaign level's map, marked as that level. */
export function createCampaignLevel(index: number): World {
  const lvl = CAMPAIGN[index];
  if (!lvl) throw new Error(`no campaign level ${index + 1}`);
  const world = createScenario(lvl.seed, lvl.config);
  world.campaign = { level: index };
  return world;
}

/** A mission's map, with its money and its goal of making steel by the deadline. */
export function createMission(id: MissionId): World {
  const mission = MISSIONS[id];
  const world = createMap(mission.seed, mission.config);
  world.mission = id;
  world.money = mission.funds;
  world.goal = {
    deadlineDay: mission.config.deadlineDay,
    startingFunds: mission.funds,
    status: "playing",
    connected: [],
    endedAt: null,
    bankrupt: false,
    steel: { target: mission.steel, made: 0 },
  };
  return world;
}

/**
 * Whether this map lets the player use `feature`: a mission or campaign map that lists what it
 * offers keeps the rest back, for the whole game; every other game offers everything.
 */
export function offers(world: World, feature: Feature): boolean {
  const list = world.mission ? MISSIONS[world.mission].features : world.campaign ? CAMPAIGN[world.campaign.level]?.features : undefined;
  return !list || list.includes(feature);
}

/**
 * Stars for a won goal: one for winning, one for a full day to spare, and one for finishing with no loan
 * and at least a quarter of the starting funds in hand. Zero unless the goal is won.
 */
export function campaignStars(world: World): number {
  const goal = world.goal;
  if (!goal || goal.status !== "won" || goal.endedAt === null) return 0;
  let stars = 1;
  if (goal.deadlineDay * MINUTES_PER_DAY - goal.endedAt >= MINUTES_PER_DAY) stars++;
  if (world.loan === 0 && (world.money ?? 0) >= goal.startingFunds * STAR_FUNDS_SHARE) stars++;
  return stars;
}
