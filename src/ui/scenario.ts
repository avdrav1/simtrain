/**
 * The address that starts a game or showcase, from the choices in the New scenario dialog. main.ts
 * reads the same parameters back: `?seed=N` for a game, `?showcase` or `?showcase=developed` with an
 * optional `&seed=N` and `&money=N` or `&money=free` for a showcase; `&islands` on either asks for a
 * map with a town on an island, `&size=small|large|huge` on either a smaller or bigger map with
 * fewer or more towns, and `&year=N` on either the calendar year it starts in. `?campaign=N` starts
 * the campaign's Nth map, and `?mission=steel` the steel mission. `?run&seed=N` starts a five-year run
 * on that map, with no cheats, and `&heat=N` sets its heat. `?daily` starts today's daily run.
 * `&cheat=money` on any of the others but a mission turns on the Unlimited money cheat.
 */

import type { MapSize } from "../sim/scenario";
import { DEFAULT_START_YEAR, DEVELOPED_START_YEAR, FIRST_START_YEAR, LAST_START_YEAR } from "../sim/time";

export type ScenarioMode = "campaign" | "mission" | "daily" | "run" | "game" | "showcase" | "developed";

export interface ScenarioChoice {
  mode: ScenarioMode;
  /** Map number; null picks one at random when the scenario starts. */
  seed: number | null;
  /** Showcases only: dollars to start with, or "free" for free building and no money. */
  money: number | "free";
  /** A map with a town on an island, reached by bridge. */
  islands?: boolean;
  /** Campaign only: which map, counting from 0. */
  level?: number;
  /** Games and showcases: how big a map, with how many towns. */
  size?: MapSize;
  /** The Unlimited money cheat, on any kind of game. */
  cheat?: boolean;
  /** Runs only: how hard, from 0. */
  heat?: number;
  /** Games and showcases: the calendar year it starts in; that mode's default when unset. */
  year?: number;
}

export const MONEY_PRESETS: ReadonlyArray<number | "free"> = ["free", 250_000, 1_000_000, 5_000_000];

/** Highest map number the dialog offers; any whole number works. */
export const MAX_SEED = 999_999;

export function scenarioQuery(choice: ScenarioChoice, randomSeed: () => number): string {
  const cheat = choice.cheat ? "&cheat=money" : "";
  if (choice.mode === "campaign") return `?campaign=${(choice.level ?? 0) + 1}${cheat}`;
  // A mission's budget is its challenge: no cheat.
  if (choice.mode === "mission") return "?mission=steel";
  if (choice.mode === "daily") return "?daily";
  const seed = choice.seed ?? randomSeed();
  if (choice.mode === "run") return `?run&seed=${seed}${choice.heat ? `&heat=${choice.heat}` : ""}`;
  const islands = choice.islands ? "&islands" : "";
  const size = choice.size && choice.size !== "normal" ? `&size=${choice.size}` : "";
  const startYear = choice.year ?? defaultStartYear(choice.mode);
  const year = startYear !== defaultStartYear(choice.mode) ? `&year=${startYear}` : "";
  if (choice.mode === "game") return `?seed=${seed}${size}${year}${islands}${cheat}`;
  const kind = choice.mode === "developed" ? "showcase=developed" : "showcase";
  return `?${kind}&seed=${seed}&money=${choice.money}${size}${year}${islands}${cheat}`;
}

/** The year a game of `mode` starts in unless another is asked for: developed showcases in 1890, the rest in 1875. */
export function defaultStartYear(mode: ScenarioMode): number {
  return mode === "developed" ? DEVELOPED_START_YEAR : DEFAULT_START_YEAR;
}

/** A start year given in a link: a whole year from FIRST_START_YEAR to LAST_START_YEAR, else `fallback`. */
export function parseStartYear(text: string | null, fallback: number): number {
  if (text === null || !/^\d+$/.test(text.trim())) return fallback;
  const n = Number(text.trim());
  return n >= FIRST_START_YEAR && n <= LAST_START_YEAR ? n : fallback;
}

/** A map number typed into the dialog, or null when the box is empty or not a whole number. */
export function parseSeed(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n <= MAX_SEED ? n : null;
}

/** A sum typed into the dialog, allowing "$", commas and a trailing k or m; null when it isn't one. */
export function parseMoney(text: string): number | null {
  const match = /^\$?\s*([\d,]+(?:\.\d+)?)\s*([km])?$/i.exec(text.trim());
  if (!match) return null;
  const value = Number(match[1]!.replace(/,/g, ""));
  if (!Number.isFinite(value)) return null;
  const unit = match[2]?.toLowerCase();
  return Math.round(value * (unit === "m" ? 1_000_000 : unit === "k" ? 1_000 : 1));
}

/** A size named in a link, or Normal. */
export function parseSize(text: string | null): MapSize {
  return text === "small" || text === "large" || text === "huge" ? text : "normal";
}
