import { MASONRY_MAX_LEVEL, MAX_LEVEL } from "./growth";
import { type Cargo, STANDS_IN, storeyCargo } from "./industry";

/** A building job a town plans: what it costs, of which cargo, and the storeys it stands at once built (1 for a new house). */
export interface PlannedJob {
  cost: number;
  cargo: Cargo;
  level: number;
}

/** What a town builds with one cargo, for its panel: Timber builds houses and storeys 1–2, and so on. */
export interface MaterialUse {
  cargo: Cargo;
  /** The storeys it builds, lowest and highest; a lowest of 1 means new houses; 0 when it only stands in. */
  from: number;
  to: number;
  /** Skyscrapers: storeys above MASONRY_MAX_LEVEL. */
  skyscrapers: boolean;
  /** The cargoes it is used for when a job is short of them (see STANDS_IN). */
  standsInFor: Cargo[];
  /** Why the town can't build with it yet: the date hasn't come, or the town is too small. Null when it can. */
  locked: "date" | "size" | null;
}

/**
 * What a town builds with, cargo by cargo, from `storeyCargo` and `STANDS_IN`: each run of storeys built
 * of one cargo, in order up, then any cargo that only stands in for another. `locked` says why a town
 * can't build skyscrapers yet.
 */
export function materialUses(skyscrapers: { dateReached: boolean; bigEnough: boolean }): MaterialUse[] {
  const uses: MaterialUse[] = [];
  for (let level = 1; level <= MAX_LEVEL; level++) {
    const cargo = storeyCargo(level);
    const last = uses[uses.length - 1];
    if (last && last.cargo === cargo) last.to = level;
    else uses.push({ cargo, from: level, to: level, skyscrapers: level > MASONRY_MAX_LEVEL, standsInFor: [], locked: null });
  }
  for (const use of uses) {
    if (use.skyscrapers) use.locked = !skyscrapers.dateReached ? "date" : !skyscrapers.bigEnough ? "size" : null;
  }
  for (const [short, standIn] of Object.entries(STANDS_IN) as Array<[Cargo, Cargo]>) {
    if (!uses.some((u) => u.cargo === short)) continue;
    const use = uses.find((u) => u.cargo === standIn);
    if (use) use.standsInFor.push(short);
    else uses.push({ cargo: standIn, from: 0, to: 0, skyscrapers: false, standsInFor: [short], locked: null });
  }
  return uses;
}

/** "1st", "2nd", "3rd", "4th", … */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/** "a new house", "a 3rd storey", "an 8th storey": the job a town plans, in a player's words. */
export function jobLabel(job: PlannedJob): string {
  if (job.level === 1) return "a new house";
  return `${job.level === 8 || job.level === 11 || job.level === 18 ? "an" : "a"} ${ordinal(job.level)} storey`;
}
