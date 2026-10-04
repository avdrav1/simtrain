/**
 * Trains wear out. Each year of age adds to a train's running costs and makes it likelier to break
 * down, up to a limit; an overhaul makes it good as new. Every number here is a balance choice.
 */
import { MINUTES_PER_DAY, YEAR_DAYS } from "./time";

/** Running costs rise by this share for each full year of age… */
export const WEAR_COST_PER_YEAR = 0.1;
/** …up to this much more. */
export const WEAR_COST_MAX = 0.5;
/** Chance of breaking down in an hour on the move, for each year of age… */
export const BREAKDOWN_PER_YEAR = 0.006;
/** …up to this. */
export const BREAKDOWN_MAX = 0.04;
/** A broken-down train stands where it is for this long. */
export const BREAKDOWN_MINUTES = 90;
/** Each breakdown's repair costs this share of the train's price. */
export const REPAIR_SHARE = 0.03;
/** An overhaul costs this share of the train's price. */
export const OVERHAUL_SHARE = 0.4;

const YEAR_MINUTES = YEAR_DAYS * MINUTES_PER_DAY;

/** Years since a train was built (or last overhauled) at `builtAt`. */
export function ageYears(builtAt: number, time: number): number {
  return Math.max(0, time - builtAt) / YEAR_MINUTES;
}

/** What running costs are multiplied by at this age: a step up with each full year. */
export function wearFactor(age: number): number {
  return 1 + Math.min(WEAR_COST_MAX, WEAR_COST_PER_YEAR * Math.floor(age));
}

/** Chance of a breakdown in an hour on the move at this age. */
export function breakdownChance(age: number): number {
  return Math.min(BREAKDOWN_MAX, BREAKDOWN_PER_YEAR * age);
}

/** How reliable a train is, as a share: 1 new, down to half at the most breakdowns. */
export function reliability(age: number): number {
  return 1 - (breakdownChance(age) / BREAKDOWN_MAX) * 0.5;
}

/** A number in [0, 1) fixed by a train and an hour, so breakdowns come out the same every run. */
export function roll(trainId: number, hour: number): number {
  let h = Math.imul(trainId ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(hour + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
