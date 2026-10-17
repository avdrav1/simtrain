/**
 * Playtest harness: plays a game headlessly with a bot, the way the browser does (0.25-minute steps),
 * and records what a playtester would notice: money over time, when the goal was won or lost, a run's
 * years and cards, trains stuck for hours, and anything that broke. Nothing here changes the game.
 */
import { CARDS, type CardId } from "../src/sim/cards";
import { CAMPAIGN, campaignStars, createCampaignLevel } from "../src/sim/campaign";
import { createRun } from "../src/sim/run";
import { MAP_SIZES, type MapSize, createScenario } from "../src/sim/scenario";
import { MINUTES_PER_DAY } from "../src/sim/time";
import type { World } from "../src/sim/world";
import { createRng } from "../src/sim/rng";

export const STEP_MINUTES = 0.25;
/** A train blocked or without a route this long counts as stuck. */
export const STUCK_MINUTES = 6 * 60;

export type Mode =
  | { kind: "scenario"; size: MapSize }
  | { kind: "run"; heat: number }
  | { kind: "campaign"; level: number };

export type CardPolicy = "first" | "random";

export interface Bot {
  name: string;
  description: string;
  /** Called at the start and then every game hour while the game is on. */
  act(world: World, memory: Record<string, unknown>): void;
}

export interface DaySnapshot {
  day: number;
  money: number;
  netWorth: number;
  population: number;
  takings: number;
  trains: number;
  connected: number;
}

export interface Stuck {
  trainId: number;
  trainName: string;
  status: string;
  fromDay: number;
  hours: number;
}

export interface GameResult {
  bot: string;
  mode: string;
  seed: number;
  towns: number;
  startingFunds: number;
  /** "won" | "lost" | "playing" for the connect goal; null in a mode without one. */
  goal: string | null;
  goalDay: number | null;
  bankrupt: boolean;
  /** Run mode: won, lost, or still playing when the bot stopped. */
  run: { status: string; reason: string | null; years: number; score: number | null; cards: CardId[] } | null;
  stars: number | null;
  daysPlayed: number;
  finalMoney: number;
  minMoney: number;
  minMoneyDay: number;
  loanTaken: boolean;
  days: DaySnapshot[];
  yearTargets: Array<{ year: number; met: string[]; missed: string[] }>;
  stuck: Stuck[];
  errors: string[];
  botLog: string[];
  /** The game's own bad news, as the player would read it: first time each message was seen. */
  badNews: string[];
  /** Whole-game books, by kind. */
  ledger: Record<string, number>;
  /** Each of the player's trains over the whole game: earned, running cost, riders and tonnes. */
  trainYear: Array<{ name: string; kind: string; cars: number; earned: number; running: number; riders: number; delivered: number }>;
  ms: number;
}

export function modeLabel(mode: Mode): string {
  if (mode.kind === "scenario") return `scenario/${mode.size}`;
  if (mode.kind === "run") return `run/heat${mode.heat}`;
  return `campaign/${mode.level + 1}`;
}

export function createWorld(mode: Mode, seed: number): World {
  if (mode.kind === "scenario") return createScenario(seed, MAP_SIZES[mode.size]);
  if (mode.kind === "run") return createRun(seed, { heat: mode.heat });
  return createCampaignLevel(mode.level);
}

export function campaignSeed(level: number): number {
  return CAMPAIGN[level]!.seed;
}

function pickCard(world: World, policy: CardPolicy, rng: () => number): void {
  const offer = world.run?.offer;
  if (!offer || offer.length === 0) return;
  const id = policy === "first" ? offer[0]! : offer[Math.floor(rng() * offer.length)]!;
  const picked = world.pickCard(id);
  if (!picked.ok) throw new Error(`pickCard ${id}: ${picked.reason}`);
}

/**
 * Plays one game. Scenario and campaign games stop once the goal is decided plus `afterGoalDays`;
 * runs play to their end (5 years) or `maxDays`.
 */
export function playGame(
  bot: Bot,
  mode: Mode,
  seed: number,
  options: { maxDays?: number; afterGoalDays?: number; cards?: CardPolicy } = {},
): GameResult {
  const started = Date.now();
  const world = createWorld(mode, seed);
  const maxDays = options.maxDays ?? (mode.kind === "run" ? 61 : 24);
  const afterGoalDays = options.afterGoalDays ?? 12;
  const cardRng = createRng((seed * 2654435761) >>> 0);
  const memory: Record<string, unknown> = { log: [] as string[] };
  const errors: string[] = [];
  const days: DaySnapshot[] = [];
  const stuck: Stuck[] = [];
  const stuckSince = new Map<number, { status: string; at: number; reported: boolean }>();
  let minMoney = world.money ?? 0;
  let minMoneyDay = 0;
  let loanTaken = false;
  let goalDecidedAt: number | null = null;
  let stars: number | null = null;
  // Train books over the whole game: train.year resets at each year's close, so bank it just before.
  const lifetime = new Map<number, { earned: number; running: number; riders: number; delivered: number }>();
  let lastYear = { years: 0, seen: new Map<number, { earned: number; running: number; riders: number; delivered: number }>() };
  const bankTrainYears = () => {
    for (const [id, y] of lastYear.seen) {
      const l = lifetime.get(id) ?? { earned: 0, running: 0, riders: 0, delivered: 0 };
      l.earned += y.earned;
      l.running += y.running;
      l.riders += y.riders;
      l.delivered += y.delivered;
      lifetime.set(id, l);
    }
  };
  const badNews = new Map<string, string>();
  let newsSeen = 0;

  const snapshot = () => {
    days.push({
      day: Math.round(world.time / MINUTES_PER_DAY),
      money: world.money ?? 0,
      netWorth: world.netWorth() ?? 0,
      population: world.towns.reduce((sum, t) => sum + world.population(t), 0),
      takings: world.takings(),
      trains: world.trains.filter((t) => !t.railway).length,
      connected: world.goal?.connected.length ?? 0,
    });
  };

  const safely = (what: string, fn: () => void) => {
    try {
      fn();
    } catch (e) {
      errors.push(`${what} at day ${(world.time / MINUTES_PER_DAY).toFixed(2)}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  pickCard(world, options.cards ?? "random", cardRng);
  safely("bot", () => bot.act(world, memory));
  snapshot();

  const end = maxDays * MINUTES_PER_DAY;
  let lastHour = 0;
  while (world.time < end && errors.length < 5) {
    if (world.run?.offer) {
      if (world.run.status !== "playing") break;
      safely("pickCard", () => pickCard(world, options.cards ?? "random", cardRng));
      continue;
    }
    if (world.run && world.run.status !== "playing") break;
    const before = world.time;
    safely("step", () => world.step(STEP_MINUTES));
    if (world.time === before) {
      errors.push(`time stood still at day ${(world.time / MINUTES_PER_DAY).toFixed(2)}`);
      break;
    }
    if (!Number.isFinite(world.money ?? 0)) errors.push(`money is ${world.money} at day ${(world.time / MINUTES_PER_DAY).toFixed(2)}`);
    if ((world.loan ?? 0) > 0) loanTaken = true;
    if ((world.money ?? 0) < minMoney) {
      minMoney = world.money ?? 0;
      minMoneyDay = world.time / MINUTES_PER_DAY;
    }

    for (const n of world.news) {
      if (n.id < newsSeen) continue;
      newsSeen = n.id + 1;
      // Numbers vary; the message is what a player reads.
      const key = n.text.replace(/[\d,.$]+/g, "#");
      if (n.tone === "bad" && !badNews.has(key) && badNews.size < 30) badNews.set(key, `day ${(n.at / MINUTES_PER_DAY).toFixed(2)}: ${n.text}`);
    }
    const hour = Math.floor(world.time / 60);
    if (hour !== lastHour) {
      lastHour = hour;
      // Stuck trains: blocked or with no route for STUCK_MINUTES.
      for (const train of world.trains) {
        if (train.railway) continue;
        if (train.status === "blocked" || train.status === "noRoute") {
          const s = stuckSince.get(train.id);
          if (!s || s.status !== train.status) stuckSince.set(train.id, { status: train.status, at: world.time, reported: false });
          else if (!s.reported && world.time - s.at >= STUCK_MINUTES) {
            s.reported = true;
            stuck.push({ trainId: train.id, trainName: train.name, status: train.status, fromDay: s.at / MINUTES_PER_DAY, hours: 0 });
          }
        } else stuckSince.delete(train.id);
      }
      for (const st of stuck) {
        const s = stuckSince.get(st.trainId);
        if (s?.reported && s.status === st.status) st.hours = (world.time - s.at) / 60;
      }
      if (world.years.length !== lastYear.years) bankTrainYears();
      lastYear = { years: world.years.length, seen: new Map(world.trains.filter((t) => !t.railway).map((t) => [t.id, { ...t.year }])) };
      if (hour % 24 === 0) snapshot();
      const playing = world.goal?.status === "playing" || world.run?.status === "playing" || (!world.goal && !world.run);
      if (playing || goalDecidedAt !== null) safely("bot", () => bot.act(world, memory));
    }

    if (goalDecidedAt === null && world.goal && world.goal.status !== "playing") {
      goalDecidedAt = world.time;
      // Stars are judged as the goal is decided, as the HUD shows them.
      if (mode.kind === "campaign") stars = campaignStars(world);
    }
    if (mode.kind !== "run" && goalDecidedAt !== null && world.time - goalDecidedAt >= afterGoalDays * MINUTES_PER_DAY) break;
  }
  snapshot();
  lastYear.seen = new Map(world.trains.filter((t) => !t.railway).map((t) => [t.id, { ...t.year }]));
  bankTrainYears();

  const goal = world.goal;
  const run = world.run;
  return {
    bot: bot.name,
    mode: modeLabel(mode),
    seed: mode.kind === "campaign" ? campaignSeed(mode.level) : seed,
    towns: world.towns.length,
    startingFunds: goal?.startingFunds ?? days[0]!.money,
    goal: goal?.status ?? null,
    goalDay: goal?.endedAt != null ? goal.endedAt / MINUTES_PER_DAY : null,
    bankrupt: world.bankruptAt !== null,
    run: run
      ? { status: run.status, reason: run.reason, years: world.years.length, score: run.score, cards: [...run.cards] }
      : null,
    stars: mode.kind === "campaign" ? (stars ?? 0) : null,
    daysPlayed: world.time / MINUTES_PER_DAY,
    finalMoney: world.money ?? 0,
    minMoney,
    minMoneyDay,
    loanTaken,
    days,
    yearTargets: world.years.map((y) => ({
      year: y.year,
      met: y.targets.filter((t) => t.met).map((t) => t.name),
      missed: y.targets.filter((t) => !t.met).map((t) => t.name),
    })),
    stuck,
    errors,
    botLog: (memory.log as string[]).slice(0, 40),
    badNews: [...badNews.values()],
    ledger: wholeLedger(world),
    trainYear: world.trains
      .filter((t) => !t.railway)
      .map((t) => ({ name: t.name, kind: t.kind, cars: t.cars, ...(lifetime.get(t.id) ?? { earned: 0, running: 0, riders: 0, delivered: 0 }) })),
    ms: Date.now() - started,
  };
}

function wholeLedger(world: World): Record<string, number> {
  const total: Record<string, number> = {};
  const add = (l: object) => {
    for (const [k, v] of Object.entries(l)) total[k] = (total[k] ?? 0) + (v as number);
  };
  for (const y of world.years) add(y.ledger);
  add(world.yearLedger);
  add(world.ledger.today);
  return total;
}

export function cardName(id: CardId): string {
  return CARDS[id].name;
}
