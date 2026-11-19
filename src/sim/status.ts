/**
 * What is wrong at a town, station or factory, as one cause the map can show beside it: the reason a
 * town's service is not Good, a station no train calls at, a works short of coal or ore. Read from
 * what the simulation already keeps; nothing here is saved.
 */
import { PATIENCE, RATING_GOOD, serviceOf } from "./economy";
import { STOCKPILE_CAPACITY, type Factory, factoryCargo } from "./industry";
import { worksEra } from "./history";
import { INTERCHANGE_REACH, type Station, type Town, type World } from "./world";

export type IssueKind =
  /** A town with no passenger station, or a factory no freight station collects from. */
  | "noStation"
  /** A town, or a station, that none of the player's trains calls at. */
  | "noTrain"
  /** A town whose trains run to no other town, so nobody sets out. */
  | "noLink"
  /** A town with a platform full to the brim: riders are turned away. */
  | "crowded"
  /** A town whose riders gave up waiting today. */
  | "givingUp"
  /** A town whose riders wait long for a train. */
  | "slow"
  /** A town whose service is short of Good but on its way there. */
  | "rising"
  /** A steel works whose yards hold too little coal, ore, or both. */
  | "needsCoal"
  | "needsOre"
  | "needsCoalOre"
  /** A freight station whose yard is full of its factory's output. */
  | "yardFull"
  /** A factory stopped by a strike. */
  | "strike";

export interface Issue {
  kind: IssueKind;
  /** A short line saying what is wrong and what fixes it. */
  text: string;
}

/** What is wrong where, for every town, station and factory with something wrong. */
export interface Issues {
  towns: Map<number, Issue>;
  stations: Map<number, Issue>;
  factories: Map<number, Issue>;
}

/** Share of a platform's waiting room that counts as full. */
const FULL_SHARE = 0.95;
/** Share of their patience the longest-waiting rider has used up when the wait counts as long. */
const LONG_WAIT_SHARE = 0.5;

/** Every issue on the map now. */
export function mapIssues(world: World): Issues {
  const calls = calledAt(world);
  const links = world.links();
  const towns = new Map<number, Issue>();
  const stations = new Map<number, Issue>();
  const factories = new Map<number, Issue>();
  for (const town of world.towns) {
    const issue = townIssue(world, town, calls, links);
    if (issue) towns.set(town.id, issue);
  }
  for (const station of world.stations.values()) {
    const issue = stationIssue(world, station, calls);
    // A town with no train calling says so above its name; its platform need not say it again.
    if (issue && !(issue.kind === "noTrain" && station.townId !== null && towns.get(station.townId)?.kind === "noTrain")) stations.set(station.id, issue);
  }
  for (const factory of world.factories) {
    const issue = factoryIssue(world, factory);
    if (issue) factories.set(factory.id, issue);
  }
  return { towns, stations, factories };
}

/** Ids of the stations one of the player's trains of the station's own kind calls at. */
export function calledAt(world: World): Set<number> {
  const ids = new Set<number>();
  for (const train of world.trains) {
    if (train.railway) continue;
    for (const stop of train.stops) {
      if (world.stations.get(stop.stationId)?.kind === train.kind) ids.add(stop.stationId);
    }
  }
  return ids;
}

/** Why a town's service is not Good: no station, no train, no link, or how its riders fare. */
export function townIssue(world: World, town: Town, calls = calledAt(world), links = world.links()): Issue | null {
  const stations = [...world.stations.values()].filter((s) => s.kind === "passenger" && s.townId === town.id);
  if (stations.length === 0) return { kind: "noStation", text: "No station: build one in town to serve it" };
  if (!stations.some((s) => calls.has(s.id))) return { kind: "noTrain", text: "No train calls: add its station to a train's stops" };
  if (!links.get(town.id)?.size) return { kind: "noLink", text: "Its trains go to no other town, so nobody rides" };
  if (serviceOf(town.rating) === "good") return null;
  if (stations.some((s) => world.waitingAt(s) >= FULL_SHARE * world.waitingRoom(s))) {
    return { kind: "crowded", text: "Platform full: riders turned away. Run more trains or more cars" };
  }
  if (town.lostToday > 0) return { kind: "givingUp", text: `${town.lostToday.toLocaleString("en-US")} gave up waiting today: run trains more often` };
  const longest = Math.max(0, ...stations.filter((s) => s.waiting.length > 0).map((s) => (world.time - s.waiting[0]!.since) / world.patience(s)));
  const meanWait = town.served > 0 ? town.waited / town.served : 0;
  if (longest >= LONG_WAIT_SHARE || 1 - 0.5 * Math.min(1, meanWait / PATIENCE) < RATING_GOOD) {
    return { kind: "slow", text: "Long waits: trains come too seldom" };
  }
  return { kind: "rising", text: "Improving: turns Good as trains carry its riders without long waits" };
}

/** What is wrong at one of the player's stations: no train calls, or its yard is full. */
export function stationIssue(world: World, station: Station, calls = calledAt(world)): Issue | null {
  // Exits run off the map, and depots are the railway's.
  if (station.kind === "exit" || (station.kind === "freight" && world.onMainLine(station))) return null;
  if (!calls.has(station.id)) return { kind: "noTrain", text: "No train stops here" };
  const factory = station.factoryId === null ? undefined : world.factories[station.factoryId - 1];
  if (factory && !factory.closed && station.stock[factoryCargo(factory, world)] >= STOCKPILE_CAPACITY) {
    return { kind: "yardFull", text: "Yard full: output is lost until a train loads" };
  }
  return null;
}

/** What stops a factory working: a strike, no station collecting, or a works short of coal or ore. */
export function factoryIssue(world: World, factory: Factory): Issue | null {
  if (factory.closed) return null;
  if (world.events.some((e) => e.kind === "strike" && e.factoryId === factory.id)) return { kind: "strike", text: "On strike: no output for now" };
  const works = factory.kind === "steelWorks";
  if (![...world.stations.values()].some((s) => s.factoryId === factory.id)) {
    return { kind: "noStation", text: works ? "No station collects from it: it needs coal and iron ore" : "No station collects from it" };
  }
  if (!works) return null;
  const [coal, ore] = worksInputs(world, factory).map((input) => input.short);
  if (coal && ore) return { kind: "needsCoalOre", text: "Waiting for coal and ore" };
  if (coal) return { kind: "needsCoal", text: "Waiting for coal" };
  if (ore) return { kind: "needsOre", text: "Waiting for ore" };
  return null;
}

/** One of a steel works' inputs: what a tonne of its metal takes, what its yards hold, and whether that is too little for a tonne. */
export interface WorksInput {
  cargo: "coal" | "ore";
  perTonne: number;
  held: number;
  short: boolean;
}

/** A steel works' coal and ore, in that order, as its yards hold them; none for any other factory. */
export function worksInputs(world: World, factory: Factory): WorksInput[] {
  if (factory.kind !== "steelWorks") return [];
  const era = worksEra(world);
  const yards = [...world.stations.values()].filter((s) => s.factoryId === factory.id);
  return (["coal", "ore"] as const).map((cargo) => {
    const held = yards.reduce((sum, s) => sum + s.stock[cargo], 0);
    return { cargo, perTonne: era[cargo], held, short: held < era[cargo] };
  });
}

/** What a depot's marker says: what the railway brings there, and where it goes on to, or how to get it. */
export function depotNote(world: World, depot: Station): string {
  const yards = world.interchangesOf(depot).map((s) => s.name);
  const where = yards.length > 0 ? `They go on to ${yards.join(" and ")}.` : `Build a freight station within ${INTERCHANGE_REACH} tiles and they go to your yard.`;
  return `Railway depot: the railway's trains bring materials here.\n${where}`;
}
