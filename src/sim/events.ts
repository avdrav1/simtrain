/**
 * Things that happen on the map once the connect goal is behind the company: a town's fair brings
 * out twice the riders for a day, a rival coach company takes riders from a town whose service isn't
 * Good, a factory booms or stops for a while, a new factory opens, an old one runs out and closes.
 * Rolled at midnight, fixed by the map and the day so a game replays the same. Every number here is
 * a balance choice.
 */
import { serviceOf } from "./economy";
import { CARGO_INFO, type Cargo, FACTORY_CATCHMENT, FACTORY_KINDS, FACTORY_OUTPUT, FACTORY_SIZE, FACTORY_SPACING, type Factory, type FactoryKind, distanceToFactory, factoryCargo } from "./industry";
import { MESABI, MESABI_OUTPUT, worksEra } from "./history";
import { createRng } from "./rng";
import { inBusiness, mapSalt, sandboxOffers } from "./requests";
import { rivalTowns } from "./rival";
import { MINUTES_PER_DAY, YEAR_DAYS } from "./time";
import { roll } from "./wear";
import { FACTORY_TOWN_GAP, STATION_LENGTH, type World } from "./world";

/** What is going on for a while: a town's fair, a rival coach company in a town, a factory working double shifts, or a factory stopped. */
export type EventKind = "festival" | "coaches" | "boom" | "strike";

export interface MapEvent {
  id: number;
  kind: EventKind;
  /** festival, coaches: the town. */
  townId: number | null;
  /** boom, strike: the factory. */
  factoryId: number | null;
  /** Game time it is over: a midnight. */
  until: number;
}

/** Each midnight in business, the chance that something happens. */
export const EVENT_CHANCE = 0.4;
/** How likely each happening is, among those that can happen. */
export const EVENT_WEIGHTS = { festival: 3, coaches: 1, boom: 2, strike: 1, opening: 1.5, closure: 0.75 } as const;
/** Days each lasts (a coach company at most: good service sees it off sooner). */
export const EVENT_DAYS: Record<EventKind, number> = { festival: 1, coaches: 4, boom: 2, strike: 1 };
/** A town holding a fair sends this many times its riders. */
export const FESTIVAL_RIDERS = 2;
/** A town with a rival coach company sends this share of its riders by train. */
export const COACH_RIDERS = 0.8;
/** A booming factory makes this many times its output. */
export const BOOM_OUTPUT = 2;
/** New factories open while the map has fewer open than this many per town, plus one. */
export const OPENING_PER_TOWN = 1;
/** No factory closes before this many days into the game. */
export const CLOSURE_AFTER_DAYS = 2 * YEAR_DAYS;
/** A new factory opens no further than this from its nearest town centre, so a line to it is worth laying. */
const OPENING_REACH = 10;
/** Sites tried for a new factory before giving up for the day. */
const OPENING_TRIES = 200;
const EDGE_MARGIN = 5;

/**
 * Tonnes a factory makes (a steel works: can make) this hour: by its level, none closed or stopped,
 * double while booming, scaled by the run's cards. A steel works makes its era's tonnes a level; an
 * iron mine digs half as much again once Mesabi ore ships.
 */
export function factoryOutput(world: World, factory: Factory): number {
  if (factory.closed) return 0;
  const event = world.events.find((e) => e.factoryId === factory.id);
  const perLevel =
    factory.kind === "steelWorks" ? worksEra(world).perLevel : factory.kind === "ironMine" && world.reached(MESABI) ? FACTORY_OUTPUT * MESABI_OUTPUT : FACTORY_OUTPUT;
  const base = event?.kind === "strike" ? 0 : perLevel * factory.level * (event?.kind === "boom" ? BOOM_OUTPUT : 1);
  return Math.round(base * world.mods().output);
}

/** What new factories open to make: the raw materials, never metal (that takes a steel works). */
const OPENING_CARGOES: readonly Cargo[] = ["timber", "stone", "coal", "ore"];

/** What a town's riders this hour are multiplied by: more while it holds a fair, fewer while coaches compete. */
export function townRiderFactor(world: World, townId: number): number {
  const event = world.events.find((e) => e.townId === townId);
  return event?.kind === "festival" ? FESTIVAL_RIDERS : event?.kind === "coaches" ? COACH_RIDERS : 1;
}

function townName(world: World, e: MapEvent): string {
  return world.towns.find((t) => t.id === e.townId)?.name ?? "A town";
}

/** "Kingsbury holds its fair: twice the riders", for the checklist and the town's panel. */
export function eventTitle(world: World, e: MapEvent): string {
  if (e.kind === "festival") return `${townName(world, e)} holds its fair: twice the riders`;
  if (e.kind === "coaches") return `${townName(world, e)} has a rival coach company: ${coachShare()} fewer riders until its service is Good`;
  const factory = world.factories.find((f) => f.id === e.factoryId)?.name ?? "A factory";
  return e.kind === "boom" ? `${factory} works double shifts: twice the output` : `${factory} has stopped work: no output`;
}

/** How long a happening lasts, "until the end of May 1876", to follow its title. */
export function eventUntil(world: World, e: MapEvent): string {
  const end = world.dayName(Math.round(e.until / MINUTES_PER_DAY));
  if (e.kind === "festival") return "until midnight";
  if (e.kind === "coaches") return `until its service is Good, or the end of ${end}`;
  return `until the end of ${end}`;
}

/** "20%": the riders a coach company takes. */
function coachShare(): string {
  return `${Math.round((1 - COACH_RIDERS) * 100)}%`;
}

/** On the hour: happenings whose time is up are over, and a coach company gives way to Good service. */
export function endEvents(world: World, at: number): void {
  const seenOff = (e: MapEvent) => e.kind === "coaches" && serviceOf(world.towns.find((t) => t.id === e.townId)?.rating ?? null) === "good";
  const over = world.events.filter((e) => at >= e.until || seenOff(e));
  if (over.length === 0) return;
  world.events = world.events.filter((e) => !over.includes(e));
  for (const e of over) {
    if (e.kind === "strike") world.announce(`${world.factories.find((f) => f.id === e.factoryId)?.name ?? "A factory"} is back at work`, "good");
    if (e.kind === "coaches") {
      if (seenOff(e)) world.announce(`${townName(world, e)} has seen off the coach company: riders are back`, "good");
      else world.announce(`The coach company in ${townName(world, e)} has given up`, "info");
    }
  }
  world.version++;
}

type Happening = { kind: keyof typeof EVENT_WEIGHTS; run(): void };

/** At midnight, in business: perhaps one thing happens, picked by weight among those that can. */
export function rollEvent(world: World, at: number): void {
  if (!inBusiness(world)) return;
  const day = Math.round(at / MINUTES_PER_DAY);
  const salt = mapSalt(world) ^ 0x27d4eb2f;
  if (roll(salt, day) >= EVENT_CHANCE) return;
  const options = happenings(world, at, createRng(salt ^ day));
  const total = options.reduce((sum, h) => sum + EVENT_WEIGHTS[h.kind], 0);
  let pick = roll(salt ^ 0x165667b1, day) * total;
  for (const h of options) {
    pick -= EVENT_WEIGHTS[h.kind];
    if (pick < 0) {
      h.run();
      world.version++;
      return;
    }
  }
}

function happenings(world: World, at: number, rng: () => number): Happening[] {
  const out: Happening[] = [];
  const busy = new Set(world.events.map((e) => e.townId ?? -e.factoryId!));
  const pickOf = <T>(items: T[]): T => items[Math.floor(rng() * items.length)]!;
  const start = (kind: EventKind, townId: number | null, factoryId: number | null) =>
    world.events.push({ id: world.nextEventId++, kind, townId, factoryId, until: at + EVENT_DAYS[kind] * MINUTES_PER_DAY });

  const fairTowns = world.towns.filter((t) => t.rating !== null && !busy.has(t.id));
  if (fairTowns.length > 0) {
    out.push({
      kind: "festival",
      run() {
        const town = pickOf(fairTowns);
        start("festival", town.id, null);
        world.announce(`${town.name} holds its fair today: twice the riders set out from there until midnight`, "good");
      },
    });
  }
  // A rival only moves in where the railway leaves room for one, and not where the rival railroad already competes.
  const railroaded = rivalTowns(world);
  const survey = world.rival?.survey;
  if (survey) railroaded.add(survey.fromTownId).add(survey.toTownId);
  const coachTowns = world.towns.filter((t) => t.rating !== null && serviceOf(t.rating) !== "good" && !busy.has(t.id) && !railroaded.has(t.id));
  if (coachTowns.length > 0) {
    out.push({
      kind: "coaches",
      run() {
        const town = pickOf(coachTowns);
        start("coaches", town.id, null);
        world.announce(`A coach company now runs from ${town.name}: ${coachShare()} fewer riders set out by train there until your service is Good`, "bad");
      },
    });
  }
  // Booms and stoppages only where they matter: a factory something collects from.
  const working = world.factories.filter(
    (f) => !f.closed && !busy.has(-f.id) && [...world.stations.values()].some((s) => s.factoryId === f.id),
  );
  if (working.length > 0) {
    out.push({
      kind: "boom",
      run() {
        const factory = pickOf(working);
        start("boom", null, factory.id);
        world.announce(`${factory.name} works double shifts: ${factoryOutput(world, factory)} t an hour for ${EVENT_DAYS.boom} months`, "good");
      },
    });
    out.push({
      kind: "strike",
      run() {
        const factory = pickOf(working);
        start("strike", null, factory.id);
        world.announce(`${factory.name} has stopped work for a month: no ${CARGO_INFO[factoryCargo(factory, world)].name} from there till it's back`, "bad");
      },
    });
  }
  const open = world.factories.filter((f) => !f.closed);
  if (open.length < world.towns.length * OPENING_PER_TOWN + 1) {
    out.push({
      kind: "opening",
      run() {
        const factory = openFactory(world, rng);
        if (factory) world.announce(`A new factory has opened: ${factory.name}, making ${CARGO_INFO[factoryCargo(factory, world)].name}`, "good");
        // On a sandbox map a new factory asks for haulage first.
        if (factory && sandboxOffers(world)) world.offerLog[`owed:${factory.id}`] = Math.round(at / MINUTES_PER_DAY);
      },
    });
  }
  // Only once the game is well on, never a steel works, and never the last of a cargo's factories.
  const closable = open.filter(
    (f) => f.kind !== "steelWorks" && !busy.has(-f.id) && open.some((o) => o !== f && factoryCargo(o, world) === factoryCargo(f, world)),
  );
  if (at >= CLOSURE_AFTER_DAYS * MINUTES_PER_DAY && closable.length > 0) {
    out.push({
      kind: "closure",
      run() {
        const factory = pickOf(closable);
        factory.closed = true;
        world.announce(`${factory.name} has run out and closed for good. Its yards keep what they hold`, "bad");
      },
    });
  }
  return out;
}

/**
 * Opens a factory on open, firm ground near a town (but not in it), clear of other factories, with
 * room for a freight station to collect from it; making whichever raw material fewer factories make,
 * of a kind picked by the roll. Named after its nearest town. Null if there is nowhere for one, or
 * every name for it is taken.
 */
export function openFactory(world: World, rng: () => number): Factory | null {
  const counts = new Map(OPENING_CARGOES.map((c) => [c, world.factories.filter((f) => !f.closed && factoryCargo(f, world) === c).length]));
  const cargo = OPENING_CARGOES.reduce((a, b) => (counts.get(b)! < counts.get(a)! ? b : a));
  const kinds = (Object.keys(FACTORY_KINDS) as FactoryKind[]).filter((k) => FACTORY_KINDS[k].cargo === cargo);
  const sites: Array<[number, number]> = [];
  for (let y = EDGE_MARGIN; y <= world.height - EDGE_MARGIN - FACTORY_SIZE; y++) {
    for (let x = EDGE_MARGIN; x <= world.width - EDGE_MARGIN - FACTORY_SIZE; x++) {
      const near = Math.min(...world.towns.map((t) => distanceToFactory(x, y, t.x, t.y)));
      if (near < FACTORY_TOWN_GAP || near > FACTORY_TOWN_GAP + OPENING_REACH) continue;
      if (world.factories.some((f) => Math.hypot(f.x - x, f.y - y) < FACTORY_SPACING)) continue;
      let clear = true;
      for (let oy = 0; oy < FACTORY_SIZE && clear; oy++) {
        for (let ox = 0; ox < FACTORY_SIZE && clear; ox++) clear = world.isOpenLand(world.index(x + ox, y + oy));
      }
      if (clear) sites.push([x, y]);
    }
  }
  // Tried in an order fixed by the roll, the first OPENING_TRIES of them: checking for a station site
  // is the costly part.
  for (let i = sites.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [sites[i], sites[j]] = [sites[j]!, sites[i]!];
  }
  for (const [x, y] of sites.slice(0, OPENING_TRIES)) {
    // Clear of every town's grown square by as much as a factory keeps from a new one's, so no square has to
    // shrink for it and no station of a town's comes to collect from it (see World.catchmentCap).
    if (world.towns.some((t) => distanceToFactory(x, y, t.x, t.y) < world.catchment(t) + FACTORY_CATCHMENT + STATION_LENGTH)) continue;
    if (!world.factoryStationSite(x, y)) continue;
    const town = [...world.towns].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]!;
    const first = Math.floor(rng() * kinds.length);
    const kind = kinds
      .map((_, i) => kinds[(first + i) % kinds.length]!)
      .find((k) => !world.factories.some((f) => f.name === `${town.name} ${FACTORY_KINDS[k].name}`));
    if (!kind) continue;
    const factory = world.addFactory(kind, `${town.name} ${FACTORY_KINDS[kind].name}`, x, y);
    // A freight station of the player's that collects from nothing and now stands in reach collects from it.
    for (const s of world.stations.values()) {
      if (s.kind === "freight" && s.factoryId === null && s.townId === null && !world.onMainLine(s) && world.factoryNear(s.tiles)?.id === factory.id) s.factoryId = factory.id;
    }
    return factory;
  }
  return null;
}
