/**
 * Warnings before bankruptcy. A company in the red at RED_MIDNIGHTS_TO_BANKRUPTCY midnights in a row
 * is bankrupt (see World.closeDay); FundsWatch says so twice on the way there, each time naming the
 * biggest of the day's bills: once when cash falls below LOW_FUNDS_DAYS of them, and once when a
 * midnight leaves the company in the red with one more to go. Pure reads of the World, kept by the
 * HUD and not saved: a game loaded already low is not warned again.
 */
import { offers } from "./campaign";
import { LOAN_INTEREST_PER_DAY, LOAN_LIMIT, LOAN_STEP, RED_MIDNIGHTS_TO_BANKRUPTCY } from "./economy";
import type { World } from "./world";

/**
 * Cash below this many days of bills is low. Bills come whatever the takings, which can fall away
 * (a breakdown, a quiet line), so a day's takings are not counted on. Two days: with nothing coming
 * in, the warning comes a whole day before the first midnight in the red, and two before bankruptcy.
 */
export const LOW_FUNDS_DAYS = 2;
/** After a low-funds warning, cash has to climb back to this many days of bills before another can come. */
export const LOW_FUNDS_REARM_DAYS = 4;

/** One kind of bill, in dollars a day, labelled as the Finances panel does. */
export interface Bill {
  label: string;
  amount: number;
}

/** A day's bills, biggest first, and their total. */
export interface DayBills {
  bills: Bill[];
  total: number;
}

/**
 * What a day costs to run: the trains' running costs (yesterday's, or today's so far if more), and
 * the upkeep and interest the next midnight charges for the track, stations, land and loan as they stand.
 */
export function dayBills(world: World): DayBills {
  const { today, yesterday } = world.ledger;
  const due = world.upkeepDue();
  const price = (list: number) => Math.round(list * due.modifier * due.level);
  const bills = [
    { label: "running trains", amount: Math.max(today.running, yesterday.running) },
    { label: "track upkeep", amount: price(due.track) },
    { label: "station upkeep", amount: price(due.stations) },
    { label: "land upkeep", amount: price(due.land) },
    { label: "loan interest", amount: Math.ceil(world.loan * LOAN_INTEREST_PER_DAY) },
  ]
    .filter((b) => b.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  return { bills, total: bills.reduce((sum, b) => sum + b.amount, 0) };
}

/** Whether the company can still go bankrupt: there is money, the cheat is off, and it has not already. */
export function bankruptcyAhead(world: World): boolean {
  return world.money !== null && !world.unlimitedMoney && world.bankruptAt === null;
}

/** Whether Finances can lend another LOAN_STEP: the map offers borrowing and the limit isn't reached. */
export function canBorrow(world: World): boolean {
  return world.money !== null && offers(world, "loan") && world.loan + LOAN_STEP <= LOAN_LIMIT;
}

/**
 * "red": the last midnight left the company in the red, and the next one in the red makes it bankrupt.
 * "low": cash is below LOW_FUNDS_DAYS of the day's bills.
 */
export interface FundsWarning {
  kind: "red" | "low";
  bills: DayBills;
}

/** Watches the company's money for the HUD, warning once each time it crosses into trouble. */
export class FundsWatch {
  private seenRed: number;
  /** Whether a fall below LOW_FUNDS_DAYS warns: not again until cash is back to LOW_FUNDS_REARM_DAYS. */
  private armed: boolean;
  /** The bills, worked out again each game hour and whenever something is built, sold or borrowed. */
  private cache: { key: string; bills: DayBills } | null = null;

  constructor(world: World) {
    this.seenRed = world.redMidnights;
    this.armed = !bankruptcyAhead(world) || world.money! >= LOW_FUNDS_DAYS * this.bills(world).total;
  }

  /** The day's bills, from the cache while nothing they depend on has changed. */
  bills(world: World): DayBills {
    const key = `${world.version}:${Math.floor(world.time / 60)}`;
    if (this.cache?.key !== key) this.cache = { key, bills: dayBills(world) };
    return this.cache.bills;
  }

  /** Whether cash is now below LOW_FUNDS_DAYS of the day's bills, with bankruptcy still ahead. */
  low(world: World): boolean {
    return bankruptcyAhead(world) && world.money! < LOW_FUNDS_DAYS * this.bills(world).total;
  }

  /** A warning when the money has just crossed into trouble, or null. */
  check(world: World): FundsWarning | null {
    const red = world.redMidnights;
    const newlyRed = red > this.seenRed;
    this.seenRed = red;
    if (!bankruptcyAhead(world)) return null;
    const bills = this.bills(world);
    const money = world.money!;
    if (newlyRed && red === RED_MIDNIGHTS_TO_BANKRUPTCY - 1) {
      this.armed = false;
      return { kind: "red", bills };
    }
    if (money < LOW_FUNDS_DAYS * bills.total) {
      if (!this.armed) return null;
      this.armed = false;
      return { kind: "low", bills };
    }
    if (money >= LOW_FUNDS_REARM_DAYS * bills.total) this.armed = true;
    return null;
  }
}
