/**
 * Progress in this browser. The campaign: the best stars earned on each map, 0 for a map won only with
 * unlimited money; a map is open once the one before it has been won. Runs: the best score at each
 * heat (the net worth at the end of a completed run) and the hardest heat opened. The daily run: the
 * day's first finished attempt, the one that goes on the board.
 */
import { z } from "zod";
import { CAMPAIGN } from "../sim/campaign";
import { MAX_HEAT } from "../sim/cards";
import { DAY, type ScoreReply } from "../leaderboard/shared";
import { scenarioQuery } from "./scenario";

const KEY = "simtrain.campaign";
const RUNS_KEY = "simtrain.runs";
const DAILY_KEY = "simtrain.daily";

export function campaignProgress(): Record<number, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    if (typeof raw !== "object" || raw === null) return {};
    const out: Record<number, number> = {};
    for (const [k, v] of Object.entries(raw)) if (typeof v === "number" && v >= 0 && v <= 3) out[Number(k)] = v;
    return out;
  } catch {
    return {};
  }
}

/** Marks the map won, keeping the better of these stars and any earned before on it. */
export function recordStars(level: number, stars: number): void {
  const progress = campaignProgress();
  if (progress[level] !== undefined && progress[level]! >= stars) return;
  progress[level] = stars;
  try {
    localStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    // Private browsing or storage full: the stars just aren't remembered.
  }
}

export function levelOpen(level: number, progress = campaignProgress()): boolean {
  return level === 0 || progress[level - 1] !== undefined;
}

/** The map to offer first: the first one not yet won, or the last. */
export function nextLevel(progress = campaignProgress()): number {
  const i = CAMPAIGN.findIndex((_, n) => progress[n] === undefined);
  return i === -1 ? CAMPAIGN.length - 1 : i;
}

/**
 * The game opening the page offers first, as a link: the steel mission once it is open, else the
 * campaign's next map, as the New game dialog's Start begins with nothing else picked. The intro's Play.
 */
export function startQuery(progress = campaignProgress()): string {
  return levelOpen(CAMPAIGN.length, progress)
    ? scenarioQuery({ mode: "mission", seed: null, money: "free" }, () => 0)
    : scenarioQuery({ mode: "campaign", seed: null, money: "free", level: nextLevel(progress) }, () => 0);
}

/** Maps in the campaign: its seven, then the steel mission. */
export const CAMPAIGN_MAPS = CAMPAIGN.length + 1;

/** "Map 3 of 8": where a map (the steel mission at CAMPAIGN.length) stands in the campaign. */
export function mapNumber(level: number): string {
  return `Map ${level + 1} of ${CAMPAIGN_MAPS}`;
}

/** Stars won across the campaign's maps so far, and the most there are to win (the mission gives none). */
export function starsWon(progress = campaignProgress()): { won: number; max: number } {
  let won = 0;
  for (let i = 0; i < CAMPAIGN.length; i++) won += progress[i] ?? 0;
  return { won, max: CAMPAIGN.length * 3 };
}

export function starText(stars: number): string {
  return "★".repeat(stars) + "☆".repeat(3 - stars);
}

/** Best scores by heat ("0", "1", …) and the hardest heat opened. */
interface RunsRecord {
  best: Record<string, number>;
  unlocked: number;
}

/** What is stored, reading the `{ best: number }` of browsers from before heat as a best at heat 0. */
function readRuns(): RunsRecord {
  const runs: RunsRecord = { best: {}, unlocked: 0 };
  try {
    const raw = JSON.parse(localStorage.getItem(RUNS_KEY) ?? "{}") as { best?: unknown; unlocked?: unknown } | null;
    if (typeof raw !== "object" || raw === null) return runs;
    if (typeof raw.best === "number" && Number.isFinite(raw.best)) runs.best["0"] = raw.best;
    else if (typeof raw.best === "object" && raw.best !== null) {
      for (const [heat, score] of Object.entries(raw.best)) if (typeof score === "number" && Number.isFinite(score)) runs.best[heat] = score;
    }
    if (typeof raw.unlocked === "number") runs.unlocked = Math.min(MAX_HEAT, Math.max(0, Math.floor(raw.unlocked)));
  } catch {
    // Unreadable: start again from nothing.
  }
  return runs;
}

function writeRuns(runs: RunsRecord): void {
  try {
    localStorage.setItem(RUNS_KEY, JSON.stringify(runs));
  } catch {
    // Private browsing or storage full: it just isn't remembered.
  }
}

/** The best score of a completed run at this heat in this browser, or null before the first. */
export function bestRunScore(heat = 0): number | null {
  return readRuns().best[String(heat)] ?? null;
}

/** Keeps the better of this score and the best before it at this heat; true when it is a new best. */
export function recordRunScore(score: number, heat = 0): boolean {
  const runs = readRuns();
  const best = runs.best[String(heat)];
  if (best !== undefined && best >= score) return false;
  runs.best[String(heat)] = score;
  writeRuns(runs);
  return true;
}

/** The hardest heat a run can be started at: one more than the hardest completed. */
export function unlockedHeat(): number {
  return readRuns().unlocked;
}

/** Opens runs up to `heat`, keeping the higher of it and what was open, at most MAX_HEAT. */
export function unlockHeat(heat: number): void {
  const runs = readRuns();
  const open = Math.min(MAX_HEAT, Math.max(runs.unlocked, Math.floor(heat)));
  if (open === runs.unlocked) return;
  runs.unlocked = open;
  writeRuns(runs);
}

const dailySchema = z.object({
  day: z.string().regex(DAY),
  status: z.enum(["won", "lost"]),
  score: z.number().nullable(),
  year: z.number().int(),
  cards: z.array(z.string()),
  /** Whether it has gone on the board, and its place there when it did. */
  posted: z.boolean(),
  rank: z.number().int().nullable(),
  completed: z.number().int().nullable(),
  played: z.number().int().nullable(),
});

/** The first finished attempt at a day's daily run in this browser: the one that goes on the board. */
export type DailyEntry = z.infer<typeof dailySchema>;

/** The entry stored: the latest day's. */
function storedDaily(): DailyEntry | null {
  try {
    const parsed = dailySchema.safeParse(JSON.parse(localStorage.getItem(DAILY_KEY) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The day's entry, or null if no attempt at that day's run has finished here. */
export function dailyEntry(day: string): DailyEntry | null {
  const entry = storedDaily();
  return entry?.day === day ? entry : null;
}

function writeDaily(entry: DailyEntry): void {
  try {
    localStorage.setItem(DAILY_KEY, JSON.stringify(entry));
  } catch {
    // Private browsing or storage full: every attempt counts as the first.
  }
}

/** Stores the day's first finished attempt; false if one is already stored, for that day or a later one. */
export function recordDailyEnd(entry: Omit<DailyEntry, "posted" | "rank" | "completed" | "played">): boolean {
  if ((storedDaily()?.day ?? "") >= entry.day) return false;
  writeDaily({ ...entry, posted: false, rank: null, completed: null, played: null });
  return true;
}

/** Notes that the day's entry is on the board, and where. */
export function markDailyPosted(day: string, reply: ScoreReply): void {
  const entry = dailyEntry(day);
  if (!entry) return;
  writeDaily({ ...entry, posted: true, rank: reply.rank, completed: reply.completed, played: reply.played });
}
