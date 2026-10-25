/**
 * History pushes back: once the company is in business, every few game years an era beat comes, a
 * card with a choice. A financial panic cuts freight and fares for a while; a new engine that
 * outclasses the player's opens a trade-in offer; once steel rails are on sale, worn iron track costs
 * more to keep until it is relaid. Rolled at midnight, fixed by the map and the day so a game replays
 * the same; never in a run, never before the goal is behind the company, and nothing here touches how
 * trains move. Every number here is a balance choice.
 */
import { type CardMods, NO_MODS } from "./cards";
import { edgesOf } from "./dir";
import { LOAN_INTEREST_PER_DAY, UPKEEP_PER_TRACK_TILE } from "./economy";
import { PANICS, STEEL_RAILS_ON_SALE } from "./history";
import { MODELS, type ModelId } from "./models";
import { inBusiness, mapSalt } from "./requests";
import { MINUTES_PER_DAY, YEAR_DAYS, dayName, dayOfDate, yearOf } from "./time";
import type { Train } from "./train";
import { roll } from "./wear";
import { COSTS, RAIL_TONNES, type Result, type World } from "./world";

export type BeatKind = "panic" | "loco" | "rails";
export type Choice = "ride" | "cut" | "tradeIn" | "keep" | "relay" | "wait";

export interface EraBeat {
  id: number;
  kind: BeatKind;
  /** "The Panic of 1873", "The 2-8-0 Consolidation", "Steel rails". */
  name: string;
  /** The game day (from 1) it came. */
  day: number;
  /** Game time it is over: a panic's end, or a trade-in offer's; null for the rest. */
  until: number | null;
  /** What the player chose; null while the card waits. */
  choice: Choice | null;
  /** loco: the models it outclasses, and the one it offers. */
  from: ModelId[];
  to: ModelId | null;
  /** Dollars: a panic's takings lost a day, the cost of relaying the iron; 0 for an engine. */
  estimate: number;
  /** panic: the net worth target it lowered this year's to, or null if it left it as it was. */
  target: number | null;
}

export interface EraState {
  /** The first day the company was in business at midnight; no beat comes before FIRST_BEAT_DAYS after it. */
  since: number | null;
  lastBeatDay: number | null;
  lastPanicDay: number | null;
  /** The latest beats, oldest first. */
  beats: EraBeat[];
  /** The beat whose card waits for a choice. */
  pending: number | null;
  /** The day the steel rails card came: from then worn iron costs more to keep. */
  railsAt: number | null;
  /** Engines already offered, so none is offered twice. */
  offeredModels: ModelId[];
}

export function freshEra(): EraState {
  return { since: null, lastBeatDay: null, lastPanicDay: null, beats: [], pending: null, railsAt: null, offeredModels: [] };
}

/** No beat in the first days in business… */
export const FIRST_BEAT_DAYS = 3;
/** …nor within this many days of the last. */
export const BEAT_MIN_GAP_DAYS = 6;
/** A dated beat put off (by the gaps, or a company too small or poor for it) can still come this many days after its month. */
export const DATED_GRACE_DAYS = 3;
/** Beats kept for the record. */
export const BEATS_KEPT = 20;
/** A card not answered by the second midnight takes its default. */
export const DEFAULT_AFTER_DAYS = 2;

/** A panic lasts this long… */
export const PANIC_DAYS = 6;
/** …freight and fares paying this share. */
export const PANIC_FREIGHT = 0.6;
export const PANIC_FARES = 0.85;
/** A panic with no date comes no sooner than this in business, this long after any other, and on this chance a midnight. */
export const GENERIC_PANIC_FIRST_DAYS = 9;
export const PANIC_GAP_DAYS = 36;
export const GENERIC_PANIC_CHANCE = 0.25;
/** A panic only hits a company with this many trains and this many days of bills in hand. */
export const PANIC_MIN_TRAINS = 3;
export const PANIC_MIN_BILL_DAYS = 5;
/** Cutting back through a panic: upkeep and riders at these shares. */
export const RETRENCH_UPKEEP = 0.6;
export const RETRENCH_RIDERS = 0.8;

/** An engine on sale this many years or less is new… */
export const LOCO_NEW_YEARS = 12;
/** …and outclasses an engine it hauls this many times as much as… */
export const OUTCLASS_MARGIN = 1.2;
/** …when at least this many of the player's trains have it. */
export const LOCO_MIN_TRAINS = 2;
/** A trade-in offer lasts this long, and pays this share of an old engine's price. */
export const TRADE_IN_DAYS = 2;
export const TRADE_IN_REFUND = 0.75;

/** Iron rail this old is worn, once the steel rails card has come… */
export const IRON_WORN_DAYS = 24;
/** …and costs this many times plain track's upkeep more. */
export const WORN_IRON_EXTRA = 2;
/** The steel rails card needs this many tiles of iron track, and comes once some of it is worn (so its numbers are never nothing). */
export const RAILS_BEAT_TILES = 10;

const ERA_SALT = 0x3c6ef372;

export const BEAT_LABEL: Readonly<Record<BeatKind, string>> = { panic: "Hard times", loco: "New engines", rails: "Steel rails" };
/** Icons the HUD draws them with. */
export type EraIcon = "trendingDown" | "train" | "track" | "money" | "clock";
export const BEAT_ICON: Readonly<Record<BeatKind, EraIcon>> = { panic: "trendingDown", loco: "train", rails: "track" };
const DEFAULT_CHOICE: Readonly<Record<BeatKind, Choice>> = { panic: "ride", loco: "tradeIn", rails: "wait" };
export const CHOICE_NAME: Readonly<Record<Choice, string>> = {
  ride: "Ride it out",
  cut: "Cut back",
  tradeIn: "Trade in",
  keep: "Keep them running",
  relay: "Relay in steel now",
  wait: "Wait for cheaper steel",
};

/** What a model hauls in a game minute: seats or tonnes a car, times its speed. */
export function throughput(model: ModelId): number {
  return MODELS[model].perCar * MODELS[model].speed;
}

const round100 = (n: number) => Math.round(n / 100) * 100;
const pct = (share: number) => `${Math.round(share * 100)}%`;
const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const months = (n: number) => `${n} ${n === 1 ? "month" : "months"}`;

function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

function fail<T>(reason: string): Result<T> {
  return { ok: false, reason };
}

/** The day (from 1) a midnight at game time `at` begins. */
function dayAt(at: number): number {
  return Math.floor(at / MINUTES_PER_DAY) + 1;
}

// ---- iron rails ----

/** The player's iron track on land, the tiles the midnight relay looks after: bridges aside. */
export function ironLand(world: World): Array<[tile: number, laid: number]> {
  return [...world.ironRails].filter(([t]) => world.terrain[t] !== "water" && world.track[t] !== 0);
}

/** Iron land tiles worn at game time `at`: none until the steel rails card has come, and never before steel rails are made. */
export function wornIron(world: World, at = world.time): number[] {
  if (world.era.railsAt === null) return [];
  const day = dayAt(at);
  if (day < dayOfDate(world.startYear, STEEL_RAILS_ON_SALE)) return [];
  return ironLand(world)
    .filter(([, laid]) => day - laid >= IRON_WORN_DAYS)
    .map(([t]) => t);
}

/** The upkeep modifier rails are relaid at: the run's cards, but not cutting back through a panic, which saves on upkeep only. */
export function relayModifier(world: World): number {
  return world.mods().upkeep / world.eraModsCache.upkeep;
}

/** What relaying every iron land tile in steel costs now, as the midnight relay charges it. */
export function relayCost(world: World): number {
  const tonnes = ironLand(world).reduce((sum, [t]) => sum + (RAIL_TONNES * edgesOf(world.track[t]!).length) / 2, 0);
  return Math.round(tonnes * world.railPrice("steel") * relayModifier(world));
}

/** What the worn iron adds to a day's upkeep now. */
export function wornExtra(world: World): number {
  return world.upkeepPrice(wornIron(world).length * WORN_IRON_EXTRA * UPKEEP_PER_TRACK_TILE);
}

// ---- what is in force ----

/** The beats in force at `at`: panics not yet over, and trade-in offers still open. */
function running(world: World, at: number): EraBeat[] {
  return world.era.beats.filter((b) => b.until !== null && b.until > at && (b.kind === "panic" || b.choice === "tradeIn"));
}

/** What the panic going on changes, cutting back included; nothing at other times. The world keeps it, worked out again only as beats change. */
export function eraMods(world: World, at = world.time): CardMods {
  const panics = running(world, at).filter((b) => b.kind === "panic");
  if (panics.length === 0) return NO_MODS;
  const mods = { ...NO_MODS };
  for (const b of panics) {
    mods.freight *= PANIC_FREIGHT;
    mods.fares *= PANIC_FARES;
    if (b.choice === "cut") {
      mods.upkeep *= RETRENCH_UPKEEP;
      mods.riders *= RETRENCH_RIDERS;
    }
  }
  return mods;
}

/** Works out the world's era modifiers again. */
export function refreshEraMods(world: World, at = world.time): void {
  world.eraModsCache = eraMods(world, at);
}

/** Whether a panic is cutting takings now, for the map's takings to show it. */
export function hardTimes(world: World): boolean {
  return world.eraModsCache.freight < 1;
}

/** An open trade-in offer that would take `train` to `model`, if there is one. */
export function tradeInFor(world: World, train: Train, model: ModelId): EraBeat | undefined {
  if (train.railway) return undefined;
  return running(world, world.time).find((b) => b.kind === "loco" && b.to === model && b.from.includes(train.model));
}

/** The share of an old engine's price a change to `model` gives back: more during a trade-in offer. */
export function refundShare(world: World, train: Train, model: ModelId): number {
  return tradeInFor(world, train, model) ? TRADE_IN_REFUND : COSTS.trainRefund;
}

/** The player's trains a loco beat offers to change, in id order. */
export function tradeInTrains(world: World, beat: EraBeat): Train[] {
  return world.trains.filter((t) => !t.railway && beat.from.includes(t.model)).sort((a, b) => a.id - b.id);
}

/** Something the era has going on, for the chip by the clock and the checklist. */
export interface EraItem {
  kind: "panic" | "tradeIn" | "rails";
  beat: EraBeat | null;
  /** Game time it is over, if it has an end. */
  until: number | null;
}

/** What is going on now, most urgent first: a panic, a trade-in offer, worn iron left to relay. */
export function activeBeats(world: World): EraItem[] {
  const now = running(world, world.time);
  const items: EraItem[] = [
    ...now.filter((b) => b.kind === "panic").map((b) => ({ kind: "panic" as const, beat: b, until: b.until })),
    ...now.filter((b) => b.kind === "loco").map((b) => ({ kind: "tradeIn" as const, beat: b, until: b.until })),
  ];
  const rails = world.era.beats.find((b) => b.kind === "rails") ?? null;
  if (world.era.railsAt !== null && world.era.pending !== rails?.id && ironLand(world).length > 0) items.push({ kind: "rails", beat: rails, until: null });
  return items;
}

/** Whole months left until game time `until`, at least 1. */
export function monthsLeft(world: World, until: number): number {
  return Math.max(1, Math.ceil((until - world.time) / MINUTES_PER_DAY));
}

// ---- the midnight roll ----

/** The beat waiting for a choice, if any. */
export function pendingBeat(world: World): EraBeat | undefined {
  const id = world.era.pending;
  return id === null ? undefined : world.era.beats.find((b) => b.id === id);
}

/**
 * At midnight: perhaps one beat comes. In business only, never in a run or a showcase (the game
 * with no goal, which is for watching); not in the first days in business, nor soon after another, nor while a card waits (one left two midnights takes its default).
 * Of those that can come: a dated panic, then steel rails, then a new engine, then a panic by chance.
 * A dated panic goes first so no other card takes its month or its grace days.
 */
export function rollBeat(world: World, at: number): EraBeat | null {
  world.wornCount = wornIron(world, at).length;
  if (world.run !== null || world.goal === null || !inBusiness(world)) return null;
  const era = world.era;
  const day = dayAt(at);
  if (era.since === null) {
    era.since = day;
    return null;
  }
  const waiting = pendingBeat(world);
  if (waiting) {
    if (day - waiting.day >= DEFAULT_AFTER_DAYS) {
      const choice = DEFAULT_CHOICE[waiting.kind];
      applyChoice(world, waiting, choice);
      world.announce(`${waiting.name}: chose ${CHOICE_NAME[choice]} for you.`, "info");
      world.version++;
    }
    return null;
  }
  if (day < era.since + FIRST_BEAT_DAYS) return null;
  if (era.lastBeatDay !== null && day - era.lastBeatDay < BEAT_MIN_GAP_DAYS) return null;
  const beat = datedPanic(world, day, at) ?? railsBeat(world, day) ?? locoBeat(world, day) ?? genericPanic(world, day, at);
  if (!beat) return null;
  era.beats.push(beat);
  if (era.beats.length > BEATS_KEPT) era.beats.splice(0, era.beats.length - BEATS_KEPT);
  era.pending = beat.id;
  era.lastBeatDay = day;
  if (beat.kind === "panic") {
    era.lastPanicDay = day;
    relieveTargets(world, beat, day);
  }
  // From the steel rails card on, worn iron counts.
  if (beat.kind === "rails") world.wornCount = wornIron(world, at).length;
  refreshEraMods(world, at);
  world.version++;
  return beat;
}

function beatOf(world: World, kind: BeatKind, name: string, day: number, fields: Partial<EraBeat> = {}): EraBeat {
  return { id: world.nextBeatId++, kind, name, day, until: null, choice: null, from: [], to: null, estimate: 0, target: null, ...fields };
}

/** The day (from 1) a dated panic's month begins, and its name. */
function datedPanics(world: World): Array<{ from: number; year: number; name: string }> {
  return PANICS.map(([year, month]) => ({ from: dayOfDate(world.startYear, [year, month]), year, name: `The Panic of ${year}` }));
}

/**
 * Whether a dated panic that hasn't come yet, and that the company is big enough for, is due within
 * `within` days after `day`, or is in its month or grace days now: other beats hold back so they
 * don't crowd it out with the gaps after them.
 */
function datedPanicAhead(world: World, day: number, within: number): boolean {
  return datedPanics(world).some((p) => p.from + DATED_GRACE_DAYS >= day && p.from <= day + within && !world.era.beats.some((b) => b.name === p.name) && panicFits(world, p.from));
}

/** Whether a panic can hit the company now: trains enough, cash for a while, and not bankrupt; nor too soon after the last. */
function panicFits(world: World, day: number): boolean {
  const era = world.era;
  if (era.lastPanicDay !== null && day - era.lastPanicDay < PANIC_GAP_DAYS) return false;
  if (world.bankruptAt !== null || world.money === null) return false;
  if (world.trains.filter((t) => !t.railway).length < PANIC_MIN_TRAINS) return false;
  return world.money >= PANIC_MIN_BILL_DAYS * dayBillsTotal(world);
}

/** A day's bills, as dayBills in funds.ts adds them up (not imported from there: it pulls in the map generator, and the world imports this). */
function dayBillsTotal(world: World): number {
  const { today, yesterday } = world.ledger;
  const due = world.upkeepDue();
  const price = (list: number) => Math.round(list * due.modifier * due.level);
  return Math.max(today.running, yesterday.running) + price(due.track) + price(due.stations) + price(due.land) + Math.ceil(world.loan * LOAN_INTEREST_PER_DAY);
}

function panic(world: World, day: number, at: number, name: string): EraBeat {
  const y = world.ledger.yesterday;
  const estimate = round100(y.freight * (1 - PANIC_FREIGHT) + y.fares * (1 - PANIC_FARES));
  return beatOf(world, "panic", name, day, { until: at + PANIC_DAYS * MINUTES_PER_DAY, estimate });
}

function datedPanic(world: World, day: number, at: number): EraBeat | null {
  for (const { from, name } of datedPanics(world)) {
    if (day < from || day > from + DATED_GRACE_DAYS) continue;
    if (world.era.beats.some((b) => b.name === name) || !panicFits(world, day)) continue;
    return panic(world, day, at, name);
  }
  return null;
}

/** A panic by chance: never in a year history has its own panic (it would take its name), nor where it would keep a dated one off. */
function genericPanic(world: World, day: number, at: number): EraBeat | null {
  if (day < world.era.since! + GENERIC_PANIC_FIRST_DAYS || !panicFits(world, day)) return null;
  const year = world.startYear + Math.floor((day - 1) / YEAR_DAYS);
  if (PANICS.some(([y]) => y === year) || datedPanicAhead(world, day, PANIC_GAP_DAYS + DATED_GRACE_DAYS)) return null;
  if (roll(mapSalt(world) ^ ERA_SALT ^ 0x50a1c, day) >= GENERIC_PANIC_CHANCE) return null;
  return panic(world, day, at, `The Panic of ${year}`);
}

/** The new engine of `kind` that hauls most, and the player's trains it outclasses. */
function bestNew(world: World, kind: "passenger" | "freight", year: number): { to: ModelId; beaten: Train[] } | null {
  const fresh = Object.values(MODELS).filter((m) => m.kind === kind && world.modelOnSale(m.id) && year - m.onSale[0] <= LOCO_NEW_YEARS);
  if (fresh.length === 0) return null;
  const best = fresh.reduce((a, m) => (throughput(m.id) > throughput(a.id) ? m : a));
  const beaten = world.trains.filter((t) => !t.railway && t.kind === kind && throughput(best.id) >= OUTCLASS_MARGIN * throughput(t.model));
  return { to: best.id, beaten };
}

function locoBeat(world: World, day: number): EraBeat | null {
  if (datedPanicAhead(world, day, BEAT_MIN_GAP_DAYS)) return null;
  const year = world.startYear + Math.floor((day - 1) / YEAR_DAYS);
  const picks = (["passenger", "freight"] as const)
    .map((kind) => bestNew(world, kind, year))
    .filter((p): p is NonNullable<typeof p> => p !== null && p.beaten.length >= LOCO_MIN_TRAINS && !world.era.offeredModels.includes(p.to));
  const pick = picks.reduce<(typeof picks)[number] | null>((a, p) => (a === null || p.beaten.length > a.beaten.length ? p : a), null);
  if (!pick) return null;
  world.era.offeredModels.push(pick.to);
  const from = [...new Set(pick.beaten.map((t) => t.model))];
  const m = MODELS[pick.to];
  // Its on-sale news says the same as the card: only the card.
  if (dayOfDate(world.startYear, m.onSale) === day) world.news = world.news.filter((n) => !n.text.startsWith(`The ${m.name} is on sale:`));
  return beatOf(world, "loco", `The ${m.name}`, day, { from, to: pick.to });
}

function railsBeat(world: World, day: number): EraBeat | null {
  if (world.era.railsAt !== null || day < dayOfDate(world.startYear, STEEL_RAILS_ON_SALE)) return null;
  const iron = ironLand(world);
  if (iron.length < RAILS_BEAT_TILES || !iron.some(([, laid]) => day - laid >= IRON_WORN_DAYS)) return null;
  if (datedPanicAhead(world, day, BEAT_MIN_GAP_DAYS)) return null;
  world.era.railsAt = day;
  return beatOf(world, "rails", "Steel rails", day, { estimate: relayCost(world) });
}

/** The net worth this year started at: last year's close, or the first day on record this year; now, failing both. */
function startOfYearWorth(world: World, day: number): number {
  const first = Math.floor((day - 1) / YEAR_DAYS) * YEAR_DAYS;
  const close = world.history.find((h) => h.day === first)?.netWorth ?? world.history.find((h) => h.day > first)?.netWorth;
  return close ?? world.years.at(-1)?.netWorth ?? world.netWorth() ?? 0;
}

/** The panic months that fall in this calendar year, from `day`. */
function panicDaysThisYear(beat: EraBeat, day: number): number {
  const left = YEAR_DAYS - ((day - 1) % YEAR_DAYS);
  const panicLeft = beat.until === null ? 0 : Math.max(0, Math.ceil(beat.until / MINUTES_PER_DAY) + 1 - day);
  return Math.min(left, panicLeft);
}

/** A panic lowers this year's net worth target by what it should cost, never below where the year began, never raising it. */
function relieveTargets(world: World, beat: EraBeat, day: number): void {
  const t = world.yearTargets;
  if (!t || t.year !== yearOf((day - 1) * MINUTES_PER_DAY)) return;
  const floor = startOfYearWorth(world, day);
  const lowered = Math.max(floor, Math.round((t.netWorth - beat.estimate * panicDaysThisYear(beat, day)) / 10_000) * 10_000);
  if (lowered >= t.netWorth) return;
  t.netWorth = lowered;
  beat.target = lowered;
}

// ---- choices ----

export interface ChoiceOption {
  choice: Choice;
  name: string;
  effect: string;
  /** Why it can't be picked, or null. */
  disabled: string | null;
}

/** What a day's upkeep comes to now. */
function dayUpkeep(world: World): number {
  const due = world.upkeepDue();
  return (due.track + due.stations + due.land) * due.modifier * due.level;
}

/** The two answers a beat's card offers, the first on the left. */
export function choiceOptions(world: World, beat: EraBeat): ChoiceOption[] {
  if (beat.kind === "panic") {
    const saves = round100((1 - RETRENCH_UPKEEP) * dayUpkeep(world));
    // Commuters ride on regardless, and their share of the fares isn't kept: so "up to".
    const fares = round100(world.ledger.yesterday.fares * PANIC_FARES * (1 - RETRENCH_RIDERS));
    return [
      { choice: "ride", name: CHOICE_NAME.ride, effect: "Keep everything running as it is", disabled: null },
      {
        choice: "cut",
        name: CHOICE_NAME.cut,
        effect: `Upkeep ${pct(1 - RETRENCH_UPKEEP)} lower, ${pct(1 - RETRENCH_RIDERS)} fewer riders, not counting commuters. Saves ≈ ${dollars(saves)} a day · up to ${dollars(fares)} fewer fares a day`,
        disabled: null,
      },
    ];
  }
  if (beat.kind === "loco") {
    return [
      { choice: "tradeIn", name: CHOICE_NAME.tradeIn, effect: `${pct(TRADE_IN_REFUND)} back on old engines for ${months(TRADE_IN_DAYS)}`, disabled: null },
      { choice: "keep", name: CHOICE_NAME.keep, effect: `No offer: changing later gives the usual ${pct(COSTS.trainRefund)} back`, disabled: null },
    ];
  }
  const cost = relayCost(world);
  const short = world.money !== null && !world.unlimitedMoney && cost > world.money;
  return [
    { choice: "relay", name: CHOICE_NAME.relay, effect: `${dollars(cost)} now, then plain upkeep`, disabled: short ? `Not enough money: ${dollars(cost)}` : null },
    { choice: "wait", name: CHOICE_NAME.wait, effect: `+${dollars(wornExtra(world))} a day while it's worn; steel gets cheaper`, disabled: null },
  ];
}

/** Puts a choice into force. Relaying is done by the world (it is paid for), so the caller does that first. */
function applyChoice(world: World, beat: EraBeat, choice: Choice): void {
  beat.choice = choice;
  world.era.pending = null;
  if (choice === "tradeIn") beat.until = world.time + TRADE_IN_DAYS * MINUTES_PER_DAY;
  if (choice === "cut") {
    const t = world.yearTargets;
    const day = world.today();
    if (t && t.year === yearOf(world.time)) t.riders = Math.round((t.riders * (1 - ((1 - RETRENCH_RIDERS) * panicDaysThisYear(beat, day)) / YEAR_DAYS)) / 100) * 100;
  }
  refreshEraMods(world);
}

/** The player answers a beat's card. */
export function chooseBeat(world: World, id: number, choice: Choice): Result {
  const beat = world.era.beats.find((b) => b.id === id);
  if (!beat || world.era.pending !== id) return fail("That choice has already been made");
  const option = choiceOptions(world, beat).find((o) => o.choice === choice);
  if (!option) return fail("That isn't one of the choices");
  if (option.disabled) return fail(option.disabled);
  if (choice === "relay") {
    const relaid = world.relayIronNow();
    if (!relaid.ok) return fail(relaid.reason);
  }
  applyChoice(world, beat, choice);
  world.version++;
  return ok(undefined);
}

/** On the hour: a panic or a trade-in offer whose time is up is over. */
export function endBeats(world: World, at: number): void {
  const over = world.era.beats.filter((b) => b.until !== null && b.until <= at && b.until > at - 60 && (b.kind === "panic" || b.choice === "tradeIn"));
  if (over.length === 0) return;
  for (const b of over) {
    if (b.kind === "panic") world.announce("The panic is over: freight and fares are back to normal.", "good");
    else world.announce(`The trade-in offer on the ${MODELS[b.to!].name} has ended.`, "info");
  }
  refreshEraMods(world, at);
  world.version++;
}

// ---- words for the card, the chip and the checklist ----

/** "September 1873 · Hard times". */
export function beatStamp(world: World, beat: EraBeat): string {
  return `${dayName(beat.day, world.startYear)} · ${BEAT_LABEL[beat.kind]}`;
}

/** How much more the offered engine hauls than the old ones, as a share: 0.4. */
function locoGain(beat: EraBeat): number {
  const old = Math.max(...beat.from.map(throughput));
  return beat.to === null || old <= 0 ? 0 : throughput(beat.to) / old - 1;
}

/** The old engines' names, "4-4-0 Freight" or "4-4-0 American and 4-6-0 Ten-Wheeler". */
function fromNames(beat: EraBeat): string {
  const names = beat.from.map((m) => MODELS[m].name);
  return names.length <= 1 ? (names[0] ?? "old") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** The card's words under its title: what happened, and what it means for the company. */
export function beatText(world: World, beat: EraBeat): string[] {
  if (beat.kind === "panic") {
    const dated = PANICS.find(([y, m]) => {
      const from = dayOfDate(world.startYear, [y, m]);
      return beat.name === `The Panic of ${y}` && beat.day >= from && beat.day <= from + DATED_GRACE_DAYS;
    });
    const lines = [
      `${dated?.[2] ?? "A bank failure in New York spreads west: shippers hold back."} For ${PANIC_DAYS} months freight pays ${pct(1 - PANIC_FREIGHT)} less and fares ${pct(1 - PANIC_FARES)} less.`,
    ];
    if (beat.estimate > 0) lines.push(`That's about ${dollars(beat.estimate)} less a day at yesterday's takings.`);
    if (beat.target !== null) lines.push(`This year's net worth target drops to ${dollars(beat.target)}.`);
    return lines;
  }
  if (beat.kind === "loco") {
    const n = tradeInTrains(world, beat).length;
    return [
      `The ${MODELS[beat.to!].name} hauls ${pct(locoGain(beat))} more than your ${fromNames(beat)} engines. ${n} of your trains could change.`,
      `Trade them in within ${months(TRADE_IN_DAYS)} and the old engines fetch ${pct(TRADE_IN_REFUND)} of their price, not the usual ${pct(COSTS.trainRefund)}.`,
    ];
  }
  const worn = wornIron(world).length;
  return [
    `Steel rails outlast iron many times over. ${worn} of your ${ironLand(world).length} iron tiles are worn: each costs ${WORN_IRON_EXTRA + 1} times the upkeep until it is relaid.`,
  ];
}

/** The card's chips: an icon and a few words each. */
export function beatChips(world: World, beat: EraBeat): Array<{ icon: EraIcon; text: string }> {
  if (beat.kind === "panic") {
    return [
      { icon: "trendingDown", text: `Freight −${pct(1 - PANIC_FREIGHT)}` },
      { icon: "trendingDown", text: `Fares −${pct(1 - PANIC_FARES)}` },
      ...(beat.estimate > 0 ? [{ icon: "money" as const, text: `≈ −${dollars(beat.estimate)} a day` }] : []),
      { icon: "clock", text: months(PANIC_DAYS) },
    ];
  }
  if (beat.kind === "loco") {
    const n = tradeInTrains(world, beat).length;
    return [
      { icon: "train", text: `+${pct(locoGain(beat))} a train` },
      { icon: "train", text: `${n} ${n === 1 ? "train" : "trains"}` },
      { icon: "money", text: `Trade-in ${pct(TRADE_IN_REFUND)}` },
      { icon: "clock", text: months(TRADE_IN_DAYS) },
    ];
  }
  return [
    { icon: "track", text: `${wornIron(world).length} worn` },
    { icon: "money", text: `+${dollars(wornExtra(world))} a day` },
    { icon: "track", text: `Relay all ${dollars(relayCost(world))}` },
    { icon: "money", text: `Steel $${world.railPrice("steel").toFixed(1)}/t` },
  ];
}

/** The chip by the clock: "Panic · 4 mo", "Trade-in · 2 mo", "14 worn"; and the short form for a narrow screen. */
export function eraChip(world: World, item: EraItem): { icon: EraIcon; text: string; short: string } {
  if (item.kind === "rails") {
    const worn = world.wornCount;
    return { icon: "track", text: worn > 0 ? `${worn} worn` : "Iron rails", short: String(worn) };
  }
  const left = monthsLeft(world, item.until!);
  return { icon: item.kind === "panic" ? "trendingDown" : "train", text: `${item.kind === "panic" ? "Panic" : "Trade-in"} · ${left} mo`, short: String(left) };
}

/** A line for the checklist and the chip's card: what is in force, as chosen. */
export function beatRecap(world: World, item: EraItem): string {
  if (item.kind === "panic") {
    const cut = item.beat!.choice === "cut" ? ` · Cut back: upkeep −${pct(1 - RETRENCH_UPKEEP)}, riders −${pct(1 - RETRENCH_RIDERS)} (not commuters)` : "";
    return `Freight −${pct(1 - PANIC_FREIGHT)}, fares −${pct(1 - PANIC_FARES)}${cut} · ${months(monthsLeft(world, item.until!))} left`;
  }
  if (item.kind === "tradeIn") {
    const beat = item.beat!;
    return `${pct(TRADE_IN_REFUND)} back on ${fromNames(beat)} engines changed to the ${MODELS[beat.to!].name} · ${months(monthsLeft(world, item.until!))} left`;
  }
  const worn = wornIron(world).length;
  return `Worn iron: ${worn} ${worn === 1 ? "tile" : "tiles"} · +${dollars(wornExtra(world))} a day · Relay now ${dollars(relayCost(world))}`;
}

/** The title of something in force, for the checklist. */
export function itemTitle(item: EraItem): string {
  if (item.kind === "rails") return "Iron rails";
  if (item.kind === "tradeIn") return `Trade-in: the ${MODELS[item.beat!.to!].name}`;
  return item.beat!.name;
}
