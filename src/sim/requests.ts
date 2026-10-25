/**
 * Contracts: once the connect goal is behind the company, towns offer contracts now and then, each
 * with a bonus for doing it in time. An offer lapses at the next midnight unless the player accepts
 * it; missing an accepted one costs the town's goodwill (its service rating) and a forfeit. Every
 * number here is a balance choice.
 *
 * On a sandbox map (see sandboxOffers) the world asks more of the railway: towns petition for a line
 * to their nearest neighbour, mines, quarries and sawmills offer haulage paid by the tonne, offers
 * stand a little longer and can be turned down, and neither petitions nor haulage cost a forfeit.
 * Campaign maps, missions and runs keep the contracts above exactly as they were.
 */
import { RIDERS_PER_PERSON_HOUR, serviceOf, travellers } from "./economy";
import { CARGO_INFO, type Cargo, FACTORY_KINDS, FACTORY_OUTPUT, type Factory } from "./industry";
import { MINUTES_PER_DAY } from "./time";
import { roll } from "./wear";
import { findRoute } from "./route";
import { type Train, trainBody } from "./train";
import type { Station, Town, World } from "./world";

/** deliver, link and riders are a town's contracts; petition and haul are sandbox offers from a town or a factory. */
export type RequestKind = "deliver" | "link" | "riders" | "petition" | "haul";

export interface TownRequest {
  id: number;
  kind: RequestKind;
  /** The town asking; null for a haul, which a factory offers. */
  townId: number | null;
  /** haul: the factory offering it. */
  factoryId: number | null;
  /** deliver: what it wants; haul: what the factory makes. */
  cargo: Cargo | null;
  /** link, petition: the town it wants a passenger line to. */
  toTownId: number | null;
  /** Tonnes (deliver, haul) or riders (riders) wanted; 0 for a link or a petition. */
  amount: number;
  /**
   * Tonnes delivered or hauled, or riders who boarded in the town, since the contract was accepted;
   * for a petition 1 once a train has run it.
   */
  progress: number;
  /** The bonus; for a haul the most it can pay, amount × rate. */
  reward: number;
  /** haul: the bonus a tonne, paid as it is hauled; 0 for the others. */
  rate: number;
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
export const REQUEST_DAYS: Record<RequestKind, number> = { deliver: 3, link: 3, riders: 2, petition: 6, haul: 6 };
/** Days a petition and a haulage contract run for, once accepted. */
export const PETITION_DAYS = REQUEST_DAYS.petition;
export const HAUL_DAYS = REQUEST_DAYS.haul;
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

/** Sandbox offers: each midnight with room, the chance of one… */
export const SANDBOX_OFFER_CHANCE = 0.6;
/** …at least this many days after the last. */
export const SANDBOX_OFFER_GAP = 2;
/** At most this many offers and contracts open at once, of every kind… */
export const SANDBOX_MAX_OPEN = 3;
/** …of them at most this many still on offer… */
export const SANDBOX_MAX_OFFERS = 2;
/** …and at most this many hauls. */
export const MAX_HAULS = 2;
/** A sandbox offer stands to the second midnight after it is made. */
export const SANDBOX_OFFER_DAYS = 2;
/** A town or factory that hears Not now leaves the railway alone for this many days. */
export const DECLINE_COOLDOWN_DAYS = 6;
/** How likely each kind of sandbox offer is, among those that can be made. */
export const SANDBOX_OFFER_WEIGHTS: Record<"deliver" | "riders" | "petition" | "haul", number> = { deliver: 2, riders: 1, petition: 2, haul: 2 };
/** Bonus a tonne hauled from a factory's yard, on top of the usual freight pay. */
export const HAUL_RATE: Record<"timber" | "stone" | "coal" | "ore", number> = { coal: 150, ore: 150, timber: 250, stone: 250 };
/** A haul asks for this share of what the factory makes over HAUL_DAYS, in hundreds of tonnes, kept within HAUL_MIN and HAUL_MAX. */
export const HAUL_SHARE = 0.6;
export const HAUL_MIN = 300;
export const HAUL_MAX = 1_500;

/**
 * Whether this map gets the world's sandbox offers (petitions and haulage): in business, on a game
 * with a connect goal that is not a campaign map, a mission or a run. Showcases have no goal.
 */
export function sandboxOffers(world: World): boolean {
  return inBusiness(world) && world.goal !== null && world.campaign === null && world.mission === null && world.run === null;
}

/** A number fixed by the map, so two maps don't see the same towns asking on the same days. */
export function mapSalt(world: World): number {
  const first = world.towns[0];
  return (world.width * 7919) ^ ((first?.x ?? 0) * 104_729) ^ ((first?.y ?? 0) * 1_299_709);
}

function townById(world: World, id: number | null): Town | undefined {
  return id === null ? undefined : world.towns.find((t) => t.id === id);
}

function factoryById(world: World, id: number | null): Factory | undefined {
  return id === null ? undefined : world.factories.find((f) => f.id === id);
}

/** Who is asking: the town's name, or for a haul the factory's. */
export function requestSource(world: World, r: TownRequest): string {
  return r.kind === "haul" ? (factoryById(world, r.factoryId)?.name ?? "A factory") : (townById(world, r.townId)?.name ?? "A town");
}

/** "Ashford wants 200 t of Stone", "Ashford wants a passenger line to Kingsbury", "Ashford wants 300 riders carried", "Ashford: a line to Kingsbury", "Stonebridge Colliery: haul 800 t of Coal". */
export function requestTitle(world: World, r: TownRequest): string {
  const town = requestSource(world, r);
  if (r.kind === "petition") return `${town}: a line to ${townById(world, r.toTownId)?.name ?? "another town"}`;
  if (r.kind === "haul") return `${town}: haul ${tonnes(r.amount)} t of ${CARGO_INFO[r.cargo!].name}`;
  if (r.kind === "deliver") return `${town} wants ${r.amount} t of ${CARGO_INFO[r.cargo!].name}`;
  if (r.kind === "link") return `${town} wants a passenger line to ${townById(world, r.toTownId)?.name ?? "another town"}`;
  return `${town} wants ${r.amount.toLocaleString("en-US")} riders to take the train`;
}

/** How far along a request is, in words. */
export function requestProgress(world: World, r: TownRequest): string {
  if (r.kind === "petition") return r.progress >= 1 ? "Linked" : "Not run yet: a passenger train calling at both";
  if (r.kind === "haul") return `${tonnes(r.progress)} of ${tonnes(r.amount)} t · ${formatDollars(r.progress * r.rate)} so far`;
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
  if (r.kind === "petition" || r.kind === "haul") {
    if (!r.accepted) return offerTerms(r);
    return r.kind === "petition" ? `${bonus} ${requestDue(world, r)}` : `until the end of ${world.dayName(Math.round(r.dueAt / MINUTES_PER_DAY))}`;
  }
  if (r.accepted) return `${bonus} bonus ${requestDue(world, r)}`;
  const months = REQUEST_DAYS[r.kind];
  return `${bonus} bonus, ${months} ${months === 1 ? "month" : "months"} to do it, ${formatDollars(Math.round(r.reward * CONTRACT_FORFEIT))} forfeit if missed. Offer ends ${requestDue(world, r)}`;
}

/** A sandbox offer's terms, short: "$230,000 when a train runs it · 6 months · no forfeit", or for a contract its bonus, months and forfeit. */
export function offerTerms(r: TownRequest): string {
  const months = `${REQUEST_DAYS[r.kind]} ${REQUEST_DAYS[r.kind] === 1 ? "month" : "months"}`;
  if (r.kind === "petition") return `${formatDollars(r.reward)} when a train runs it · ${months} · no forfeit`;
  if (r.kind === "haul") return `+${formatDollars(r.rate)} a tonne, up to ${formatDollars(r.reward)} · ${months} · no forfeit`;
  return `${formatDollars(r.reward)} bonus · ${months} · ${formatDollars(Math.round(r.reward * CONTRACT_FORFEIT))} forfeit if missed`;
}

function done(world: World, r: TownRequest): boolean {
  if (r.kind === "petition") return r.progress >= 1;
  if (r.kind !== "link") return r.progress >= r.amount;
  return r.townId !== null && r.toTownId !== null && (world.links().get(r.townId)?.has(r.toTownId) ?? false);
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
      // An offer left to lapse costs nothing; a factory that has closed takes its offer back.
      if (at < r.dueAt && !(r.kind === "haul" && (factoryById(world, r.factoryId)?.closed ?? true))) open.push(r);
    } else if (r.kind === "haul") {
      if (!settleHaul(world, r, at)) open.push(r);
    } else if (r.kind === "petition") {
      // Neither petitions nor haulage cost a forfeit: if time runs out, it simply lapses.
      const to = townById(world, r.toTownId)?.name ?? "another town";
      if (done(world, r)) {
        world.payRequest(r.reward);
        nudgeRating(world, town, REQUEST_RATING_REWARD);
        world.announce(`✓ ${town?.name ?? "A town"} and ${to} are linked: ${formatDollars(world.money === null ? 0 : r.reward)}`, "good");
      } else if (at >= r.dueAt) {
        world.announce(`${possessive(town?.name ?? "A town")} petition for a line to ${to} lapsed`, "info");
      } else {
        open.push(r);
      }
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

/**
 * An accepted haul, on the hour: filled, it pays nothing more and the factory asks again; its factory
 * closed, or its time up, it ends with what it paid. True when it is over.
 */
function settleHaul(world: World, r: TownRequest, at: number): boolean {
  const factory = factoryById(world, r.factoryId);
  const name = requestSource(world, r);
  const paid = formatDollars(world.money === null ? 0 : r.progress * r.rate);
  if (r.progress >= r.amount) {
    world.announce(`✓ Hauled ${tonnes(r.amount)} t for ${name}: ${paid} in bonuses`, "good");
    if (factory && !factory.closed) world.offerLog[`owed:${factory.id}`] = Math.floor(at / MINUTES_PER_DAY);
    return true;
  }
  if (!factory || factory.closed) {
    world.announce(`${name} closed: its contract ends with ${paid} in bonuses`, "info");
    delete world.offerLog[`owed:${r.factoryId}`];
    return true;
  }
  if (at >= r.dueAt) {
    world.announce(`${possessive(name)} contract ended: ${tonnes(r.progress)} of ${tonnes(r.amount)} t, ${paid} in bonuses`, "info");
    return true;
  }
  return false;
}

/** Turns down an offer (not a contract already taken on): it costs nothing, and its town or factory asks nothing more for DECLINE_COOLDOWN_DAYS. */
export function declineRequest(world: World, id: number, at: number): boolean {
  const i = world.requests.findIndex((q) => q.id === id && !q.accepted);
  if (i < 0) return false;
  const [r] = world.requests.splice(i, 1);
  world.offerLog[sourceKey(r!)] = Math.floor(at / MINUTES_PER_DAY);
  world.version++;
  return true;
}

/** "town:3" or "factory:2": whom an offer comes from, as offerLog keys it. */
function sourceKey(r: Pick<TownRequest, "kind" | "townId" | "factoryId">): string {
  return r.kind === "haul" ? `factory:${r.factoryId}` : `town:${r.townId}`;
}

/**
 * A train of the player's has arrived at `station`: a passenger train calling at a town that has
 * petitioned for a line, or been petitioned for, meets the petition if its timetable also calls at a
 * passenger station of the other town that it can reach from here by track. Lines through a third town
 * count; a timetable alone doesn't, a train has to run it, and a stop it can never reach doesn't.
 */
export function recordRun(world: World, train: Train, station: Station | undefined): void {
  if (train.railway || train.kind !== "passenger" || station?.kind !== "passenger" || station.townId === null) return;
  const here = station.townId;
  for (const r of world.requests) {
    if (r.kind !== "petition" || !r.accepted || r.progress >= 1) continue;
    const other = r.townId === here ? r.toTownId : r.toTownId === here ? r.townId : null;
    if (other === null) continue;
    const calls = train.stops.some((s) => {
      const stop = world.stations.get(s.stationId);
      return stop?.kind === "passenger" && stop.townId === other && findRoute(world, trainBody(train), stop.id, true) !== null;
    });
    if (calls) r.progress = 1;
  }
}

/**
 * A freight train of the player's has just been paid for unloading `moved` t of `cargo` that it last
 * loaded at `from`: a haul from that yard's factory counts it, up to what it asks for, and pays its
 * bonus a tonne now. Returns the bonus paid, for the coin over the train. The yard last loaded from
 * gets the credit for the whole load, topped up elsewhere or not.
 */
export function recordHaul(world: World, from: Station | undefined, cargo: Cargo, moved: number): number {
  if (!from || from.factoryId === null || moved <= 0) return 0;
  let bonus = 0;
  for (const r of world.requests) {
    if (r.kind !== "haul" || !r.accepted || r.factoryId !== from.factoryId || r.cargo !== cargo) continue;
    const n = Math.min(moved, r.amount - r.progress);
    if (n <= 0) continue;
    r.progress += n;
    bonus += n * r.rate;
  }
  if (bonus > 0) world.payRequest(bonus);
  return world.money === null ? 0 : bonus;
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
  if (sandboxOffers(world)) return offerSandbox(world, at);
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

/**
 * A sandbox midnight: with room, and not too soon after the last, a factory owed an offer gets one;
 * otherwise, on a roll, a town or factory that isn't busy or resting after a Not now offers something,
 * its kind picked by weight. The offer stands to the second midnight.
 */
function offerSandbox(world: World, at: number): TownRequest | null {
  const day = Math.round(at / MINUTES_PER_DAY);
  const log = world.offerLog;
  // A factory owed an offer that has closed, or gone, is owed nothing.
  for (const key of Object.keys(log)) {
    if (key.startsWith("owed:") && (factoryById(world, Number(key.slice(5)))?.closed ?? true)) delete log[key];
  }
  const offered = world.requests.filter((r) => !r.accepted).length;
  if (world.requests.length >= SANDBOX_MAX_OPEN || offered >= SANDBOX_MAX_OFFERS) return null;
  if (log.last !== undefined && day - log.last < SANDBOX_OFFER_GAP) return null;
  const busyTowns = new Set<number>();
  for (const r of world.requests) {
    if (r.townId !== null) busyTowns.add(r.townId);
    if (r.kind === "petition" && r.toTownId !== null) busyTowns.add(r.toTownId);
  }
  const busyFactories = new Set(world.requests.filter((r) => r.kind === "haul").map((r) => r.factoryId));
  const resting = (c: Candidate) => {
    const when = log[sourceKey(c)];
    return when !== undefined && day - when < DECLINE_COOLDOWN_DAYS;
  };
  // Hauls on offer count towards the cap too, so taking them all up can't go over it.
  const hauls =
    world.requests.filter((r) => r.kind === "haul").length >= MAX_HAULS
      ? []
      : haulCandidates(world).filter((c) => !busyFactories.has(c.factoryId) && !resting(c));
  const salt = mapSalt(world);
  let pick = hauls.find((c) => `owed:${c.factoryId}` in log);
  if (pick) {
    delete log[`owed:${pick.factoryId}`];
  } else {
    if (roll(salt ^ 0x2c1b3c6d, day) >= SANDBOX_OFFER_CHANCE) return null;
    // A petition takes the place of a link, and keeps clear of towns already asking or asked for.
    const towns = candidates(world, roll(salt ^ 0x68e31da4, day))
      .map((c): Candidate => (c.kind === "link" ? { ...c, kind: "petition" } : c))
      .filter((c) => !busyTowns.has(c.townId!) && !(c.toTownId !== null && busyTowns.has(c.toTownId)) && !resting(c));
    const options = [...towns, ...hauls];
    const kinds = (Object.keys(SANDBOX_OFFER_WEIGHTS) as Array<keyof typeof SANDBOX_OFFER_WEIGHTS>).filter((k) => options.some((c) => c.kind === k));
    if (kinds.length === 0) return null;
    let weight = roll(salt ^ 0x1b873593, day) * kinds.reduce((sum, k) => sum + SANDBOX_OFFER_WEIGHTS[k], 0);
    const kind = kinds.find((k) => (weight -= SANDBOX_OFFER_WEIGHTS[k]) < 0) ?? kinds.at(-1)!;
    const ofKind = options.filter((c) => c.kind === kind);
    pick = ofKind[Math.floor(roll(salt ^ 0x5bd1e995, day) * ofKind.length)]!;
  }
  log.last = day;
  const request: TownRequest = { id: world.nextRequestId++, progress: 0, accepted: false, dueAt: at + SANDBOX_OFFER_DAYS * MINUTES_PER_DAY, ...pick };
  world.requests.push(request);
  world.announce(`✉ ${requestTitle(world, request)}: ${offerTerms(request)}. Accept it in the checklist ${requestDue(world, request)}`, "info");
  world.version++;
  return request;
}

/** Tonnes a haul from `factory` asks for: a share of what it makes over the contract's months, in hundreds. */
export function haulAmount(factory: Pick<Factory, "level">): number {
  const share = Math.floor((HAUL_SHARE * FACTORY_OUTPUT * factory.level * 24 * HAUL_DAYS) / 100) * 100;
  return Math.min(HAUL_MAX, Math.max(HAUL_MIN, share));
}

/**
 * Every haul a factory could offer now, in factory order: open ones making a raw material someone on
 * the map buys (towns always buy Timber and Stone; Coal and Iron ore need an open steel works).
 */
export function haulCandidates(world: World): Candidate[] {
  const works = world.factories.some((f) => f.kind === "steelWorks" && !f.closed);
  const out: Candidate[] = [];
  for (const factory of [...world.factories].sort((a, b) => a.id - b.id)) {
    const cargo = FACTORY_KINDS[factory.kind].cargo;
    if (factory.closed || cargo === null || !(cargo in HAUL_RATE)) continue;
    if ((cargo === "coal" || cargo === "ore") && !works) continue;
    const amount = haulAmount(factory);
    const rate = HAUL_RATE[cargo as keyof typeof HAUL_RATE];
    out.push({ kind: "haul", townId: null, factoryId: factory.id, cargo, toTownId: null, amount, reward: amount * rate, rate });
  }
  return out;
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
    out.push({ kind: "deliver", townId: town.id, factoryId: null, cargo, toTownId: null, amount, reward: amount * DELIVER_BONUS_PER_TONNE, rate: 0 });
    // A line to the nearest town no passenger train of the player's links it to yet.
    const others = world.towns
      .filter((o) => o.id !== town.id && !(links.get(town.id)?.has(o.id) ?? false))
      .map((o) => ({ o, dist: Math.hypot(o.x - town.x, o.y - town.y) }))
      .sort((a, b) => a.dist - b.dist || a.o.id - b.o.id);
    const near = others[0];
    if (near) {
      const reward = Math.round((LINK_BONUS + LINK_BONUS_PER_TILE * near.dist) / 10_000) * 10_000;
      out.push({ kind: "link", townId: town.id, factoryId: null, cargo: null, toTownId: near.o.id, amount: 0, reward, rate: 0 });
    }
    // Riders, from a town with a passenger station (so it has a rating): most of what it sends over
    // the days, so its trains have to keep up.
    if (town.rating !== null) {
      const sends = travellers(world.population(town)) * RIDERS_PER_PERSON_HOUR * 24 * REQUEST_DAYS.riders;
      const riders = Math.floor((sends * RIDERS_SHARE) / 50) * 50;
      if (riders >= 50) out.push({ kind: "riders", townId: town.id, factoryId: null, cargo: null, toTownId: null, amount: riders, reward: riders * RIDERS_BONUS_PER_RIDER, rate: 0 });
    }
  }
  return out;
}

/** "1,500": tonnes, as the checklist shows them. */
function tonnes(amount: number): string {
  return amount.toLocaleString("en-US");
}

/** "Ashford's", "Juniper Falls'". */
function possessive(name: string): string {
  return name.endsWith("s") ? `${name}'` : `${name}'s`;
}

function formatDollars(amount: number): string {
  return `$${Math.round(amount).toLocaleString("en-US")}`;
}
