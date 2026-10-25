/**
 * The campaign: seven goal maps on fixed seeds, each teaching one thing, then the steel mission. Each map
 * offers only the tools taught so far (`features`), and its goal can't be met without what it teaches.
 * Each win earns up to three stars (campaignStars); progress is kept by the HUD. Missions (mission.ts)
 * are built here too, and so is what a map lets the player use (offers).
 */
import { MISSIONS, type MissionId } from "./mission";
import { DEFAULT_SCENARIO, type ScenarioConfig, createMap, createScenario } from "./scenario";
import { MINUTES_PER_DAY } from "./time";
import type { Goal, QuotaKind, World } from "./world";

/** The tools on the bar: "train" is the Trains list, where trains are bought, and the mode that puts one on a station. */
export type Tool = "select" | "track" | "station" | "signal" | "business" | "land" | "bulldoze" | "train";
/** What a map can keep back until it is taught: a tool, borrowing from Finances, or freight stations and trains. */
export type Feature = Tool | "loan" | "freight";

/**
 * What a map asks: link every town (with `fundsShare`, starting on that share of the money the map's
 * reference network needs, so borrowing is the way); carry riders or deliver timber and stone; or have
 * the works make steel. Counted goals and steel start on `funds`.
 */
export type LevelGoal =
  | { kind: "connect"; fundsShare?: number }
  | { kind: QuotaKind; target: number; funds: number }
  | { kind: "steel"; target: number; funds: number };

export interface Level {
  name: string;
  blurb: string;
  /** What the map teaches, in a few words: "Bridges and borrowing". */
  teaches: string;
  seed: number;
  config: ScenarioConfig;
  goal: LevelGoal;
  /** What the map offers: the tools taught on it and before it. */
  features: readonly Feature[];
}

const level = (name: string, blurb: string, teaches: string, seed: number, config: Partial<ScenarioConfig>, goal: LevelGoal, features: readonly Feature[]): Level => ({
  name,
  blurb,
  teaches,
  seed,
  config: { ...DEFAULT_SCENARIO, ...config },
  goal,
  features,
});

const PASSENGERS: readonly Feature[] = ["select", "track", "station", "train", "bulldoze"];
const BORROWING: readonly Feature[] = [...PASSENGERS, "loan"];
const FREIGHT: readonly Feature[] = [...BORROWING, "freight"];

export const CAMPAIGN: Level[] = [
  level("First line", "Three towns on a small map, with money and time to spare.", "Stations, track and trains", 11, { size: 60, towns: 3, factories: 1, budgetMargin: 1.6, startYear: 1850 }, { kind: "connect" }, PASSENGERS),
  // Five towns close together on a small map (the reference plays are in test/campaign-play.ts): one 3-car
  // train calling at them all carries 2,200 in under four months, a 1-car one only just in five, and a
  // first line between two towns about 800.
  level("Full trains", "Five towns and one goal: riders. Call at every town and add cars.", "Timetables and longer trains", 68, { size: 60, startYear: 1856 }, { kind: "riders", target: 2_200, funds: 800_000 }, PASSENGERS),
  // A map of lakes with one town on an island: a line through every town, bridges and all, costs about $1,030,000, a third more than the $750,000 in hand.
  level("Across the water", "One town is on an island, and the bridge costs more than you have.", "Bridges and borrowing", 50, { islandTown: true, deadlineDay: 6, startYear: 1869 }, { kind: "connect", fundsShare: 0.6 }, BORROWING),
  // A quarry, a timber yard and a cement works, each about 20 tiles from a town: about 720 t a day once all three run.
  level("Building materials", "Towns build with timber and stone. Bring it to them by freight train.", "Freight", 17, { size: 70, towns: 4, factories: 3, startYear: 1873 }, { kind: "materials", target: 2_400, funds: 750_000 }, FREIGHT),
  // Two towns at opposite corners of a huge map, about 150 tiles apart: one train comes round too seldom
  // and riders give up waiting; two passing at a loop carry two-thirds as many again. Trains on single
  // track already take turns section by section, so the loop needs no signals: Signal stays locked.
  level("Sharing the line", "Two towns far apart: one train comes round too seldom, and riders give up waiting.", "Passing loops", 94, { size: 160, towns: 2, startYear: 1880 }, { kind: "riders", target: 550, funds: 900_000 }, FREIGHT),
  // A works with a colliery and an iron mine each about 20 tiles off: one train fetching both makes 150 t in under two months.
  level("Coal and ore", "Feed the steel works coal and iron ore from the mines and the Main Line depot.", "The steel works", 19, { size: 70, towns: 4, factories: 1, deadlineDay: 3, startYear: 1882 }, { kind: "steel", target: 150, funds: 400_000 }, FREIGHT),
  // Three towns about 60 to 85 tiles apart, joined in a ring that takes a train about two hours to go
  // round. Without signals each stretch between stations holds one train, so the ring runs two (a third
  // jams it), and only about a third of riders get a train within the half hour. Signals along each
  // stretch let five or six follow each other round, and nearly all do.
  level("Every half hour", "Three towns on a ring. Riders here won't wait: they count only if a train comes within half an hour.", "Signals", 60, { size: 100, towns: 3, factories: 0, steel: { works: 0, coal: 0, ore: 0 }, deadlineDay: 5, startYear: 1883 }, { kind: "prompt", target: 600, funds: 1_800_000 }, [...FREIGHT, "signal"]),
];

/** Starting funds still in hand, as a share of the starting funds, for the third star. */
export const STAR_FUNDS_SHARE = 0.25;
/** Starting funds are rounded to this. */
const FUNDS_ROUNDING = 10_000;

/** A goal on `world` with nothing done yet: link every town unless `aim` says otherwise. */
function startGoal(world: World, deadlineDay: number, funds: number, aim: Pick<Goal, "steel" | "quota"> = {}): void {
  world.money = funds;
  world.goal = { deadlineDay, startingFunds: funds, status: "playing", connected: [], endedAt: null, bankrupt: false, ...aim };
}

/** A campaign level's map, with its money and goal, marked as that level. */
export function createCampaignLevel(index: number): World {
  const lvl = CAMPAIGN[index];
  if (!lvl) throw new Error(`no campaign level ${index + 1}`);
  const goal = lvl.goal;
  let world: World;
  if (goal.kind === "connect") {
    world = createScenario(lvl.seed, lvl.config);
    if (goal.fundsShare !== undefined) startGoal(world, lvl.config.deadlineDay, Math.round((world.goal!.startingFunds * goal.fundsShare) / FUNDS_ROUNDING) * FUNDS_ROUNDING);
  } else {
    world = createMap(lvl.seed, lvl.config);
    startGoal(
      world,
      lvl.config.deadlineDay,
      goal.funds,
      goal.kind === "steel" ? { steel: { target: goal.target, made: 0 } } : { quota: { kind: goal.kind, target: goal.target, done: 0 } },
    );
  }
  world.campaign = { level: index };
  return world;
}

/** A mission's map, with its money and its goal of making steel by the deadline. */
export function createMission(id: MissionId): World {
  const mission = MISSIONS[id];
  const world = createMap(mission.seed, mission.config);
  world.mission = id;
  startGoal(world, mission.config.deadlineDay, mission.funds, { steel: { target: mission.steel, made: 0 } });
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
