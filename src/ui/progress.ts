/**
 * Progress in this browser. The campaign: the best stars earned on each map, 0 for a map won only with
 * unlimited money; a map is open once the one before it has been won. Runs: the best score, the net
 * worth at the end of a completed run.
 */
import { CAMPAIGN } from "../sim/campaign";

const KEY = "simtrain.campaign";
const RUNS_KEY = "simtrain.runs";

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

export function starText(stars: number): string {
  return "★".repeat(stars) + "☆".repeat(3 - stars);
}

/** The best score of a completed run in this browser, or null before the first. */
export function bestRunScore(): number | null {
  try {
    const raw = JSON.parse(localStorage.getItem(RUNS_KEY) ?? "{}") as unknown;
    if (typeof raw !== "object" || raw === null) return null;
    const best = (raw as { best?: unknown }).best;
    return typeof best === "number" && Number.isFinite(best) ? best : null;
  } catch {
    return null;
  }
}

/** Keeps the better of this score and the best before it; true when it is a new best. */
export function recordRunScore(score: number): boolean {
  const best = bestRunScore();
  if (best !== null && best >= score) return false;
  try {
    localStorage.setItem(RUNS_KEY, JSON.stringify({ best: score }));
  } catch {
    // Private browsing or storage full: the best just isn't remembered.
  }
  return true;
}
