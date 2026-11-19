import { PATIENCE, type TrainDay } from "../sim/economy";
import type { Train } from "../sim/train";
import { ageYears } from "../sim/wear";
import type { World } from "../sim/world";

/** How a line is doing, from a day of its train's work. */
export interface LineReport {
  day: TrainDay;
  /** Riders carried to their town, or tonnes delivered. */
  carried: number;
  unit: "riders" | "t";
  /** How full it ran on average when leaving its stops, 0–1; null before it has left one. */
  load: number | null;
  /** Average minutes its riders had waited when they boarded; null for freight or before anyone boarded. */
  wait: number | null;
  /** Earnings less running costs; null where there is no money. */
  profit: number | null;
  health: Health;
}

export type Tone = "good" | "warn" | "bad" | "idle";

export interface Health {
  tone: Tone;
  label: string;
  /** What to try, when something is wrong. */
  advice: string;
}

/** Riders left more full than this are a busy line; less than this an empty one. */
const BUSY = 0.85;
const EMPTY = 0.25;
/** A freight train leaving its Load stops less full than this on average is running light. */
const LIGHT = 0.3;
/** Average waits beyond this share of riders' patience are long. */
const LONG_WAIT = 0.6;

export function lineReport(world: World, train: Train, which: "today" | "yesterday"): LineReport {
  const day = train.stats[which];
  const passenger = train.kind === "passenger";
  const load = day.seatsRun > 0 ? day.seatsFilled / day.seatsRun : null;
  const wait = passenger && day.boarded > 0 ? day.waited / day.boarded : null;
  const profit = world.money === null ? null : day.earned - day.running;
  const report = { day, carried: passenger ? day.riders : day.delivered, unit: passenger ? "riders" : "t", load, wait, profit } as const;
  const jam = world.jam(train);
  return { ...report, health: judge(train, report, world.time, jam ? (jam.queued ? "queued" : "ring") : null) };
}

/** Trains this many years old are wearing out: dearer to run and prone to breaking down. */
const WORN_YEARS = 3;

function judge(train: Train, r: Omit<LineReport, "health">, time: number, stuck: "ring" | "queued" | null): Health {
  const passenger = train.kind === "passenger";
  if (train.stops.length === 0) return { tone: "idle", label: "No timetable", advice: "Give it stops, or sell it: it costs nothing while idle." };
  if (train.status === "idle") return { tone: "idle", label: "Needs stops", advice: "Add a stop for it to go to, or sell it: it costs nothing while idle." };
  if (train.status === "noRoute") return { tone: "bad", label: "No route", advice: "Track doesn't join its stops: lay the missing track." };
  if (train.brokenUntil !== null && time < train.brokenUntil) {
    return { tone: "bad", label: "Broken down", advice: "It stands where it broke down until it is repaired. Older trains break down more: an overhaul (Tools) makes it as good as new." };
  }
  if (stuck === "ring") {
    return {
      tone: "bad",
      label: "Stuck",
      advice:
        "It and another train are each waiting for the other on single track, with nowhere to pass. Back it up (Overview), and add a passing loop, longer than the trains, so they can get by.",
    };
  }
  if (stuck === "queued") {
    return {
      tone: "bad",
      label: "Stuck",
      advice: "It is queued behind trains each waiting for the other on single track. Back one of those up (its Overview), and add a passing loop, longer than the trains, so they can get by.",
    };
  }
  if (r.day.departures === 0) return { tone: "idle", label: "No runs yet", advice: "" };
  if (passenger) {
    if (r.day.leftBehind > 0) {
      return { tone: "bad", label: "Full: riders left behind", advice: "More riders than seats: add cars (up to 3) or another train on a line of its own." };
    }
    if (r.wait !== null && r.wait >= PATIENCE * LONG_WAIT) {
      return { tone: "warn", label: "Long waits", advice: "Riders wait a long time between trains: a shorter line, or more lines, means more frequent trains." };
    }
  }
  // Money, load and delivery verdicts wait until it has run its whole timetable once: before that they only measure a part.
  if (train.stats.today.trips + train.stats.yesterday.trips === 0) {
    return { tone: "idle", label: "First run", advice: "Its verdict comes once it has run its whole timetable." };
  }
  if (r.profit !== null && r.profit < 0) {
    return {
      tone: "warn",
      label: "Losing money",
      advice: passenger
        ? "Too few riders for what it costs to run: fewer cars, or a route through bigger towns."
        : "Too little to deliver for what it costs to run: fewer cars, or a busier source.",
    };
  }
  if (passenger && r.load !== null && r.load < EMPTY) {
    return { tone: "warn", label: "Mostly empty", advice: "Plenty of spare seats: fewer cars would cost less." };
  }
  if (!passenger && r.day.delivered === 0) {
    return { tone: "warn", label: "Nothing delivered", advice: "Check it has a Load stop with materials and an Unload stop at a town." };
  }
  if (!passenger && r.load !== null && r.load < LIGHT) {
    return { tone: "warn", label: "Running light", advice: "It leaves stops mostly empty: a longer dwell at its Load stop, or fewer cars." };
  }
  if (ageYears(train.builtAt, time) >= WORN_YEARS) {
    return { tone: "warn", label: "Wearing out", advice: "It costs more to run each year and breaks down more often: an overhaul (Tools) makes it as good as new." };
  }
  if (passenger && r.load !== null && r.load >= BUSY) return { tone: "good", label: "Busy", advice: "Nearly full: watch for riders being left behind as towns grow." };
  return { tone: "good", label: "Healthy", advice: "" };
}

export function formatMinutes(m: number): string {
  const whole = Math.round(m);
  return whole < 60 ? `${whole} min` : `${Math.floor(whole / 60)} h ${whole % 60} min`;
}

/** "45 min", "1h 05": a wait short enough for a table cell. */
export function shortMinutes(m: number): string {
  const whole = Math.round(m);
  return whole < 60 ? `${whole} min` : `${Math.floor(whole / 60)}h ${String(whole % 60).padStart(2, "0")}`;
}

/** A route by its ends: "Larkspur → Ashford · 5 stops", from its stop names in order with repeats squeezed out. */
export function routeSummary(names: readonly string[]): string {
  if (names.length === 0) return "No stops";
  if (names.length === 1) return names[0]!;
  return `${names[0]} → ${names.at(-1)} · ${names.length} stops`;
}

/** Most in need of a look first: problems, then warnings, then idle lines, then good ones. */
const TONE_ORDER: Record<Tone, number> = { bad: 0, warn: 1, idle: 2, good: 3 };

export type LineSort = "attention" | "name" | "carried" | "load" | "wait" | "profit";

/**
 * Compares two lines for the Lines table. "attention" puts lines needing a look first, the biggest
 * losses first among them; the figures sort biggest first, and the train name breaks ties.
 */
export function compareLines(sort: LineSort, a: { name: string; report: LineReport }, b: { name: string; report: LineReport }): number {
  const ra = a.report;
  const rb = b.report;
  const big = (x: number | null, y: number | null) => (y ?? -Infinity) - (x ?? -Infinity);
  const byName = a.name.localeCompare(b.name, "en", { numeric: true });
  let d = 0;
  if (sort === "attention") d = TONE_ORDER[ra.health.tone] - TONE_ORDER[rb.health.tone] || (ra.profit ?? 0) - (rb.profit ?? 0);
  if (sort === "carried") d = rb.carried - ra.carried;
  if (sort === "load") d = big(ra.load, rb.load);
  if (sort === "wait") d = big(ra.wait, rb.wait);
  if (sort === "profit") d = big(ra.profit, rb.profit);
  return d || byName;
}
