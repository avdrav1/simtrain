/**
 * Contracts: once the connect goal is behind the company, towns offer contracts now and then, each
 * with a bonus for doing it in time. An offer lapses at the next midnight unless the player accepts
 * it; missing an accepted one costs the town's goodwill (its service rating) and a forfeit. Every
 * number here is a balance choice.
 */
import { RIDERS_PER_PERSON_HOUR, serviceOf, travellers } from "./economy";
import type { Cargo } from "./industry";
import { MINUTES_PER_DAY } from "./time";
import { roll } from "./wear";
import type { Town, World } from "./world";

export type RequestKind = "deliver" | "link" | "riders";

export interface TownRequest {
  id: number;
  kind: RequestKind;
  /** The town asking. */
  townId: number;
  /** deliver: what it wants. */
  cargo: Cargo | null;
  /** link: the town it wants a passenger line to. */
  toTownId: number | null;
  /** Tonnes (deliver) or riders (riders) wanted; 0 for a link. */
  amount: number;
  /** Tonnes delivered, or riders who boarded in the town, since the contract was accepted. */
  progress: number;
  reward: number;
  /** Taken on by the player; until then it is only on offer. */
  accepted: boolean;
  /** Game time it must be done by, or, on offer, accepted by: a midnight. */
  dueAt: number;
}

/** At most this many requests are open at once. */
export const MAX_OPEN_REQUESTS = 2;
/** Each midnight with room for another, the chance a town asks for something. */
export const REQUEST_CHANCE = 0.6;
/** Days each kind of request runs for. */
export const REQUEST_DAYS: Record<RequestKind, number> = { deliver: 3, link: 3, riders: 2 };
/** Bonus for a delivery request, per tonne asked for, on top of what the town pays for the materials. */
export const DELIVER_BONUS_PER_TONNE = 1_200;
/** Tonnes a delivery request asks for: one of these. */
export const DELIVER_AMOUNTS = [100, 150, 200, 250];
/** Bonus for a link request: a fixed part and a part per tile, straight line, between the towns. */
export const LINK_BONUS = 150_000;
export const LINK_BONUS_PER_TILE = 4_000;
/** A riders request asks for this share of the riders the town sends over its days… */
export const RIDERS_SHARE = 0.6;
/** …paying this much for each one asked for. */
export const RIDERS_BONUS_PER_RIDER = 300;
/** A request met lifts the town's rating by this much; one missed drops it by this much. */
export const REQUEST_RATING_REWARD = 0.05;
export const REQUEST_RATING_PENALTY = 0.1;
/** Share of the bonus forfeited when an accepted contract is missed. */
export const CONTRACT_FORFEIT = 0.25;

/**
 * Whether towns make requests (and things happen on the map): there is money, and the connect goal
 * has been won or lost, or, with no goal (a showcase with money), the year has targets.
 */
export function inBusiness(world: World): boolean {
  if (world.money === null) return false;
  return world.goal ? world.goal.status !== "playing" : world.yearTargets !== null;
}

/** A number fixed by the map, so two maps don't see the same towns asking on the same days. */
export function mapSalt(world: World): number {
  const first = world.towns[0];
  return (world.width * 7919) ^ ((first?.x ?? 0) * 104_729) ^ ((first?.y ?? 0) * 1_299_709);
}

function townById(world: World, id: number | null): Town | undefined {
  return id === null ? undefined : world.towns.find((t) => t.id === id);
}

/** "Ashford wants 200 t of Stone", "Ashford wants a passenger line to Kingsbury", "Ashford wants 300 riders carried". */
export function requestTitle(world: World, r: TownRequest): string {
  const town = townById(world, r.townId)?.name ?? "A town";
  if (r.kind === "deliver") return `${town} wants ${r.amount} t of ${r.cargo === "stone" ? "Stone" : "Timber"}`;
  if (r.kind === "link") return `${town} wants a passenger line to ${townById(world, r.toTownId)?.name ?? "another town"}`;
  return `${town} wants ${r.amount.toLocaleString("en-US")} riders to take the train`;
}

/** How far along a request is, in words. */
export function requestProgress(world: World, r: TownRequest): string {
  if (r.kind === "deliver") return `${r.progress} of ${r.amount} t delivered to its freight stations`;
  if (r.kind === "riders") return `${r.progress.toLocaleString("en-US")} of ${r.amount.toLocaleString("en-US")} boarded in town`;
  return done(world, r) ? "Linked" : "Not linked yet: one passenger train calling at both";
}

/** The month a contract must be done (or an offer accepted) by, "by the end of April 1876". */
export function requestDue(world: World, r: TownRequest): string {
  return `by the end of ${world.dayName(Math.round(r.dueAt / MINUTES_PER_DAY))}`;
}

/** An offer's terms ("$200,000 bonus, 3 months to do it, $50,000 forfeit if missed. Offer ends …"), or an accepted contract's bonus and deadline. */
export function requestTerms(world: World, r: TownRequest): string {
  const bonus = formatDollars(r.reward);
  if (r.accepted) return `${bonus} bonus ${requestDue(world, r)}`;
  const months = REQUEST_DAYS[r.kind];
  return `${bonus} bonus, ${months} ${months === 1 ? "month" : "months"} to do it, ${formatDollars(Math.round(r.reward * CONTRACT_FORFEIT))} forfeit if missed. Offer ends ${requestDue(world, r)}`;
}

function done(world: World, r: TownRequest): boolean {
  if (r.kind !== "link") return r.progress >= r.amount;
  return r.toTownId !== null && (world.links().get(r.townId)?.has(r.toTownId) ?? false);
}

function nudgeRating(world: World, town: Town | undefined, by: number): void {
  if (!town || town.rating === null) return;
  const before = serviceOf(town.rating);
  town.rating = Math.min(1, Math.max(0, town.rating + by));
  if (serviceOf(town.rating) !== before) world.version++;
}

/** Tonnes of `cargo` the player's trains have just unloaded at a freight station serving town `townId`. */
export function recordDelivery(world: World, townId: number, cargo: Cargo, tonnes: number): void {
  for (const r of world.requests) {
    if (r.accepted && r.kind === "deliver" && r.townId === townId && r.cargo === cargo) r.progress = Math.min(r.amount, r.progress + tonnes);
  }
}

/**
 * On the hour, before the towns' hourly tallies reset: riders who boarded in a town count towards
 * its contract; contracts done pay their bonus, those past their time are missed, and offers not
 * taken up lapse.
 */
export function settleRequests(world: World, at: number): void {
  if (world.requests.length === 0) return;
  for (const r of world.requests) {
    if (r.accepted && r.kind === "riders") r.progress = Math.min(r.amount, r.progress + (townById(world, r.townId)?.served ?? 0));
  }
  const open: TownRequest[] = [];
  for (const r of world.requests) {
    const town = townById(world, r.townId);
    if (!r.accepted) {
      // An offer left to lapse costs nothing.
      if (at < r.dueAt) open.push(r);
    } else if (done(world, r)) {
      world.payRequest(r.reward);
      nudgeRating(world, town, REQUEST_RATING_REWARD);
      world.announce(`✓ ${requestTitle(world, r)}: done, ${formatDollars(world.money === null ? 0 : r.reward)} bonus`, "good");
    } else if (at >= r.dueAt) {
      nudgeRating(world, town, -REQUEST_RATING_PENALTY);
      const forfeit = Math.round(r.reward * CONTRACT_FORFEIT);
      world.payRequest(-forfeit);
      world.announce(`✗ ${requestTitle(world, r)}: time ran out. ${formatDollars(forfeit)} forfeit, and ${town?.name ?? "the town"} thinks less of your railway`, "bad");
    } else {
      open.push(r);
    }
  }
  if (open.length !== world.requests.length) {
    world.requests = open;
    world.version++;
  }
}

/** Takes on a contract on offer: its time starts now, to the end of the month REQUEST_DAYS from this one. */
export function acceptRequest(world: World, id: number, at: number): boolean {
  const r = world.requests.find((q) => q.id === id && !q.accepted);
  if (!r) return false;
  r.accepted = true;
  r.progress = 0;
  r.dueAt = (Math.floor(at / MINUTES_PER_DAY) + REQUEST_DAYS[r.kind]) * MINUTES_PER_DAY;
  world.version++;
  return true;
}

/**
 * At midnight, while in business with room for another, a town may offer a contract: first a kind,
 * then a town without one open already, each picked by a roll fixed by the map and the day. The
 * offer stands until the next midnight.
 */
export function offerRequest(world: World, at: number): TownRequest | null {
  if (!inBusiness(world) || world.requests.length >= MAX_OPEN_REQUESTS) return null;
  const day = Math.round(at / MINUTES_PER_DAY);
  const salt = mapSalt(world);
  if (roll(salt, day) >= REQUEST_CHANCE) return null;
  const busy = new Set(world.requests.map((r) => r.townId));
  const options = candidates(world, roll(salt ^ 0x68e31da4, day)).filter((c) => !busy.has(c.townId));
  const kinds = [...new Set(options.map((c) => c.kind))];
  if (kinds.length === 0) return null;
  const kind = kinds[Math.floor(roll(salt ^ 0x1b873593, day) * kinds.length)]!;
  const ofKind = options.filter((c) => c.kind === kind);
  const pick = ofKind[Math.floor(roll(salt ^ 0x5bd1e995, day) * ofKind.length)]!;
  const request: TownRequest = { id: world.nextRequestId++, progress: 0, accepted: false, dueAt: at + MINUTES_PER_DAY, ...pick };
  world.requests.push(request);
  world.announce(`Contract offered: ${requestTitle(world, request)}, ${formatDollars(request.reward)} bonus. Accept it in the checklist ${requestDue(world, request)}`, "info");
  world.version++;
  return request;
}

type Candidate = Omit<TownRequest, "id" | "progress" | "accepted" | "dueAt">;

/** Every request a town could make now, in town order, so a roll picks the same one every run; `dice` in [0, 1) sets what deliveries ask for. */
function candidates(world: World, dice: number): Candidate[] {
  const out: Candidate[] = [];
  const links = world.links();
  const amount = DELIVER_AMOUNTS[Math.floor(dice * DELIVER_AMOUNTS.length)]!;
  for (const [i, town] of world.towns.entries()) {
    // Deliveries: Timber in some towns, Stone in the others, which way round set by the dice.
    const cargo: Cargo = (i + Math.floor(dice * 1_000)) % 2 === 0 ? "timber" : "stone";
    out.push({ kind: "deliver", townId: town.id, cargo, toTownId: null, amount, reward: amount * DELIVER_BONUS_PER_TONNE });
    // A line to the nearest town no passenger train of the player's links it to yet.
    const others = world.towns
      .filter((o) => o.id !== town.id && !(links.get(town.id)?.has(o.id) ?? false))
      .map((o) => ({ o, dist: Math.hypot(o.x - town.x, o.y - town.y) }))
      .sort((a, b) => a.dist - b.dist || a.o.id - b.o.id);
    const near = others[0];
    if (near) {
      const reward = Math.round((LINK_BONUS + LINK_BONUS_PER_TILE * near.dist) / 10_000) * 10_000;
      out.push({ kind: "link", townId: town.id, cargo: null, toTownId: near.o.id, amount: 0, reward });
    }
    // Riders, from a town with a passenger station (so it has a rating): most of what it sends over
    // the days, so its trains have to keep up.
    if (town.rating !== null) {
      const sends = travellers(world.population(town)) * RIDERS_PER_PERSON_HOUR * 24 * REQUEST_DAYS.riders;
      const riders = Math.floor((sends * RIDERS_SHARE) / 50) * 50;
      if (riders >= 50) out.push({ kind: "riders", townId: town.id, cargo: null, toTownId: null, amount: riders, reward: riders * RIDERS_BONUS_PER_RIDER });
    }
  }
  return out;
}

function formatDollars(amount: number): string {
  return `$${Math.round(amount).toLocaleString("en-US")}`;
}
