/**
 * Campaign progress in this browser: the best stars earned on each map, 0 for a map won only with
 * unlimited money. A map is open once the one before it has been won.
 */
import { CAMPAIGN } from "../sim/campaign";

const KEY = "simtrain.campaign";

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
