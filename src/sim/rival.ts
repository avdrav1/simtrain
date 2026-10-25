/**
 * The rival railroad: once the connect goal is behind the company, a railroad of its own is chartered,
 * surveys a line between two towns (those the player's trains link first) and a month later opens it:
 * its own track, a platform in each town and a short train shuttling between them. On a route it
 * shares with the player it takes a share of the riders between its two towns, less the better the
 * player serves them. About every half year it surveys another, up to a few lines a map.
 *
 * It lives on a layer of its own beside the player's network, never in world.track, stations or
 * trains, so timetables, catchments, ratings and Lines never see it. The player meets it in three
 * places only: the land it takes, where track crosses it (square on only, one train on the crossing
 * at a time), and the riders it takes. Every number here is a balance choice.
 */
import { type Dir, DIRS, E, N, S, W, bit, opposite } from "./dir";
import { serviceOf } from "./economy";
import { townReach, GROWTH_RADIUS } from "./growth";
import { MinHeap } from "./heap";
import { inBusiness } from "./requests";
import type { RouteStep } from "./route";
import { type Train, type TrainWorld, createTrainAt } from "./train";
import type { Town, World } from "./world";

/** Its trains, track and platforms on the map: oxblood. */
export const RIVAL_COLOR = 0x7d2a3c;
/** Midnights in business before its first survey: the first one. */
export const RIVAL_START_DELAY = 1;
/** Game days from a survey to the line's opening: a month. */
export const RIVAL_SURVEY_DAYS = 1;
/** Game days from a line's opening to the next survey: half a year. */
export const RIVAL_LINE_EVERY_DAYS = 6;
/** Game days before it tries again when a survey finds no way, or a line can't be laid. */
export const RIVAL_RETRY_DAYS = 2;
/** Town centres its lines join are at least this far apart in a straight line, and at most RIVAL_PAIR_MAX. */
export const RIVAL_PAIR_MIN = 12;
export const RIVAL_PAIR_MAX = 60;
/** Its platform's middle is at most this far (Chebyshev) from the town centre. */
export const RIVAL_STATION_REACH = 9;
/** The share of riders from one of a line's towns bound for the other that it takes, by the player's service in the town they set out from. */
export const RIVAL_SHARE = { good: 0.25, fair: 0.45, poor: 0.6 } as const;
export const RIVAL_CARS = 2;
/** Minutes its train stands at each platform. */
export const RIVAL_DWELL = 20;
/** Its trains' ids: this plus the line's id, clear of the player's (which count up from 1). */
export const RIVAL_TRAIN_ID_BASE = 1_000_000;
/**
 * Two crossings on one of its lines are at least this many tiles apart along it, and none is within 3
 * tiles of a platform end: its train (3 tiles with the one it is leaving) never stands on a crossing
 * while it waits to cross the next, or at a platform.
 */
export const RIVAL_CROSSING_GAP = 5;
/** Tiles kept clear between a platform end and the first crossing. */
const PLATFORM_CLEAR = 3;
/** Surveys tried, best pair first, before it gives up until its next try. */
const PAIR_TRIES = 8;
/** What its planner weighs a step onto each tile at: plain ground, then dearer ground, a tile in a town and a crossing on top. */
const STEP_COST = 1;
const FOREST_COST = 2;
const ROUGH_COST = 1.5;
const TOWN_COST = 2;
const CROSSING_COST = 4;
const TURN_COST = 0.3;
/** A line is refused when it would cost more than this times the straight run between its ends, plus DETOUR_EXTRA. */
const DETOUR_FACTOR = 2.5;
const DETOUR_EXTRA = 20;

/** One of its lines: its tiles from one town's platform to the other's, each platform's far end at the line's end. */
export interface RivalLine {
  id: number;
  fromTownId: number;
  toTownId: number;
  openedDay: number;
  /** path[0..2] the from-town's platform (the end the line leaves by last); the last 3 the to-town's (that end first). */
  path: number[];
}

/** A line surveyed and not yet laid: drawn on the map as a dashed line until it opens on buildDay. */
export interface RivalSurvey {
  fromTownId: number;
  toTownId: number;
  buildDay: number;
  path: number[];
}

export interface Rival {
  /** "Ashford & Kingsbury", after its first line's towns; null until it is chartered. */
  name: string | null;
  /** "A&K". */
  short: string | null;
  /** The day it next looks for a line to survey; null until it is in business. */
  nextSurveyDay: number | null;
  survey: RivalSurvey | null;
  lines: RivalLine[];
  nextLineId: number;
  /** Riders it took from each town (by id) today, and yesterday. */
  takenToday: Record<number, number>;
  takenYesterday: Record<number, number>;
  /** Riders it took this year, and last year. */
  takenYear: number;
  takenLastYear: number;
  /**
   * The part of a rider it is owed from each town (by id), under 1: its share of each hour's handful of
   * riders adds up across hours, so it takes its full share however few set out at a time.
   */
  owed: Record<number, number>;
}

/**
 * Where its lines lie, worked out from them (not saved): its track, which tiles are its platforms
 * (line.id × 2 the from-town's, line.id × 2 + 1 the to-town's, else -1), which line each tile is on.
 */
export interface RivalLayer {
  track: Uint8Array;
  stationOf: Int32Array;
  lineOf: Int32Array;
  tiles: Set<number>;
}

export function newRival(): Rival {
  return { name: null, short: null, nextSurveyDay: null, survey: null, lines: [], nextLineId: 1, takenToday: {}, takenYesterday: {}, takenYear: 0, takenLastYear: 0, owed: {} };
}

/** Lines it builds at most on a map: one for every two towns, up to 3 (Small 1, Normal 2, Large and Huge 3). */
export function rivalMaxLines(world: World): number {
  return Math.min(3, Math.floor(world.towns.length / 2));
}

/** The towns it has a platform in. */
export function rivalTowns(world: World): Set<number> {
  return new Set((world.rival?.lines ?? []).flatMap((l) => [l.fromTownId, l.toTownId]));
}

/** Its line between towns `a` and `b`, either way round, if it has one. */
export function rivalLineBetween(world: World, a: number, b: number): RivalLine | undefined {
  return world.rival?.lines.find((l) => (l.fromTownId === a && l.toTownId === b) || (l.fromTownId === b && l.toTownId === a));
}

/** Whether the player's riders could go between a line's towns: then it competes for them. */
export function rivalContested(world: World, line: Pick<RivalLine, "fromTownId" | "toTownId">, routes = world.routes()): boolean {
  return routes.get(line.fromTownId)?.has(line.toTownId) === true || routes.get(line.toTownId)?.has(line.fromTownId) === true;
}

/** How the player's service in a town counts against the rival: no rating counts as poor. */
export function rivalService(rating: number | null): keyof typeof RIVAL_SHARE {
  const service = serviceOf(rating);
  return service === "none" ? "poor" : service;
}

/** The share of riders from town `from` bound for town `to` it takes: by the service in `from` where one of its lines joins them, else none. */
export function rivalShare(world: World, from: number, to: number): number {
  if (!rivalLineBetween(world, from, to)) return 0;
  return RIVAL_SHARE[rivalService(world.towns.find((t) => t.id === from)?.rating ?? null)];
}

/**
 * How many of `count` riders from town `from` bound for town `to` it takes this hour: its share, with
 * the fraction of a rider left over carried to the next hour (in rival.owed), so small hourly batches
 * still lose their full share over a day. Counts what it takes in the day's and year's tallies.
 */
export function rivalTake(world: World, from: number, to: number | null, count: number): number {
  const rival = world.rival;
  if (!rival || to === null || count <= 0) return 0;
  const share = rivalShare(world, from, to);
  if (share === 0) return 0;
  const due = (rival.owed[from] ?? 0) + count * share;
  const take = Math.min(count, Math.floor(due));
  rival.owed[from] = Math.min(0.999, due - take);
  if (take > 0) {
    rival.takenToday[from] = (rival.takenToday[from] ?? 0) + take;
    rival.takenYear += take;
  }
  return take;
}

/** Whether a coach company is running in a town: the rival railroad doesn't move in on top of one. */
function hasCoaches(world: World, townId: number): boolean {
  return world.events.some((e) => e.kind === "coaches" && e.townId === townId);
}

function townById(world: World, id: number): Town | undefined {
  return world.towns.find((t) => t.id === id);
}

function townName(world: World, id: number): string {
  return townById(world, id)?.name ?? "a town";
}

/**
 * At the midnight that begins game day `day`, once the company is in business: a line surveyed a month
 * ago opens (or, if the land has been built over since and there is no way through now, it gives up
 * and surveys again later), or, when it is time and it has lines to build, it surveys the next.
 */
export function rivalTick(world: World, day: number): void {
  const rival = world.rival;
  if (!rival || !inBusiness(world)) return;
  rival.nextSurveyDay ??= day + RIVAL_START_DELAY - 1;
  const survey = rival.survey;
  if (survey) {
    if (day < survey.buildDay) return;
    rival.survey = null;
    const plan = planLine(world, survey.fromTownId, survey.toTownId);
    if (plan) openLine(world, plan, day);
    else {
      rival.nextSurveyDay = day + RIVAL_RETRY_DAYS;
      world.announce(`The ${rival.short} couldn't lay its line to ${townName(world, survey.toTownId)}: the way is built over. It will survey again.`, "info");
    }
    world.version++;
    return;
  }
  if (day < rival.nextSurveyDay || rival.lines.length >= rivalMaxLines(world)) return;
  const plan = choosePair(world);
  if (!plan) {
    rival.nextSurveyDay = day + RIVAL_RETRY_DAYS;
    return;
  }
  const [from, to] = [townName(world, plan.fromTownId), townName(world, plan.toTownId)];
  const chartered = rival.name === null;
  if (chartered) {
    rival.name = `${from} & ${to}`;
    rival.short = `${from[0]}&${to[0]}`;
  }
  rival.survey = { ...plan, buildDay: day + RIVAL_SURVEY_DAYS };
  world.version++;
  world.announce(
    chartered
      ? `A rival railroad is chartered: the ${rival.name}. It will open a line from ${from} to ${to} next month.`
      : `The ${rival.short} is surveying a line from ${from} to ${to}, opening next month.`,
    "info",
  );
}

/** Lays a planned line: its track and platforms, clearing woods, and puts its train on. */
function openLine(world: World, plan: { fromTownId: number; toTownId: number; path: number[] }, day: number): void {
  const rival = world.rival!;
  const line: RivalLine = { id: rival.nextLineId++, fromTownId: plan.fromTownId, toTownId: plan.toTownId, openedDay: day, path: plan.path };
  rival.lines.push(line);
  for (const t of line.path) if (world.track[t] === 0 && world.terrain[t] === "forest") world.terrain[t] = "grass";
  buildRivalLayer(world);
  placeRivalTrain(world, line);
  rival.nextSurveyDay = day + RIVAL_LINE_EVERY_DAYS;
  const [from, to] = [townName(world, line.fromTownId), townName(world, line.toTownId)];
  if (rivalContested(world, line)) world.announce(`The ${rival.short} has opened ${from} ↔ ${to}: it takes a share of your riders between them.`, "bad");
  else world.announce(`The ${rival.short} has opened ${from} ↔ ${to}. Run that route well and it takes fewer of your riders.`, "info");
}

/**
 * The pair of towns it surveys next, with the line between them: towns with none of its platforms yet,
 * RIVAL_PAIR_MIN to RIVAL_PAIR_MAX apart, those the player's riders go between first, then those both
 * with a station of the player's, then the rest; among those the biggest and nearest. The first of the
 * best few with room for both platforms and a way between. No dice: the same map always gets the same.
 */
export function choosePair(world: World): { fromTownId: number; toTownId: number; path: number[] } | null {
  const taken = rivalTowns(world);
  // Nor where a coach company is competing already, so the two never stack.
  for (const town of world.towns) if (hasCoaches(world, town.id)) taken.add(town.id);
  const routes = world.routes();
  const served = new Set([...world.stations.values()].filter((s) => s.kind === "passenger" && s.townId !== null && !world.onMainLine(s)).map((s) => s.townId!));
  const pairs: Array<{ a: Town; b: Town; tier: number; score: number }> = [];
  const towns = world.towns.filter((t) => !taken.has(t.id));
  for (const [i, a] of towns.entries()) {
    for (const b of towns.slice(i + 1)) {
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (distance < RIVAL_PAIR_MIN || distance > RIVAL_PAIR_MAX) continue;
      const tier = rivalContested(world, { fromTownId: a.id, toTownId: b.id }, routes) ? 2 : served.has(a.id) && served.has(b.id) ? 1 : 0;
      pairs.push({ a, b, tier, score: Math.sqrt(world.population(a) * world.population(b)) / distance });
    }
  }
  pairs.sort((p, q) => q.tier - p.tier || q.score - p.score || Math.min(p.a.id, p.b.id) - Math.min(q.a.id, q.b.id) || Math.max(p.a.id, p.b.id) - Math.max(q.a.id, q.b.id));
  for (const { a, b } of pairs.slice(0, PAIR_TRIES)) {
    const plan = planLine(world, a.id, b.id);
    if (plan) return plan;
  }
  return null;
}

/** Its line between two towns on the map as it is now: both platforms and the way between, or null where there is no room. */
export function planLine(world: World, fromTownId: number, toTownId: number): { fromTownId: number; toTownId: number; path: number[] } | null {
  const [a, b] = [townById(world, fromTownId), townById(world, toTownId)];
  if (!a || !b) return null;
  const from = rivalSite(world, a, b);
  const to = rivalSite(world, b, a);
  if (!from || !to || [...from.tiles, from.beyond].some((t) => to.tiles.includes(t) || t === to.beyond)) return null;
  const walk = rivalWalk(world, from, to);
  if (!walk) return null;
  return { fromTownId, toTownId, path: [...from.tiles, ...walk, ...[...to.tiles].reverse()] };
}

/** A platform site: its tiles from the far end to the end the line leaves by, the tile beyond that, and which way that is. */
export interface RivalSite {
  tiles: number[];
  beyond: number;
  out: Dir;
}

/**
 * Where its platform goes in `town`, facing `toward`: along x if the other town lies more east or
 * west than north or south, else along y, on open land within RIVAL_STATION_REACH of the centre with
 * the tile beyond its outer end open too. The nearest the centre, then the nearest the other town.
 */
export function rivalSite(world: World, town: Town, toward: { x: number; y: number }): RivalSite | null {
  const [dx, dy] = [toward.x - town.x, toward.y - town.y];
  const out: Dir = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? E : W) : dy >= 0 ? S : N;
  const free = (t: number) => t >= 0 && world.isOpenLand(t);
  let best: { site: RivalSite; centre: number; other: number } | null = null;
  for (let oy = -RIVAL_STATION_REACH; oy <= RIVAL_STATION_REACH; oy++) {
    for (let ox = -RIVAL_STATION_REACH; ox <= RIVAL_STATION_REACH; ox++) {
      const [x, y] = [town.x + ox, town.y + oy];
      const mid = world.index(x, y);
      if (mid < 0) continue;
      const far = world.neighbor(mid, opposite(out));
      const outer = world.neighbor(mid, out);
      const beyond = outer < 0 ? -1 : world.neighbor(outer, out);
      if (![far, mid, outer, beyond].every(free)) continue;
      const centre = Math.hypot(ox, oy);
      const other = Math.hypot(x - toward.x, y - toward.y);
      if (best && (centre > best.centre || (centre === best.centre && other >= best.other))) continue;
      best = { site: { tiles: [far, mid, outer], beyond, out }, centre, other };
    }
  }
  return best?.site ?? null;
}

/**
 * The cheapest way for its track from one platform site's beyond tile to the other's, both included,
 * as tiles each beside the last; null when there is none within DETOUR_FACTOR of the straight run.
 * Over open land only, round towns where it can, and over other track (the player's or the main line)
 * only square across a plain straight piece with no signal, onto open land the other side, with
 * crossings RIVAL_CROSSING_GAP apart and none near a platform. A* over states (tile, heading, steps
 * since the last crossing).
 */
export function rivalWalk(world: World, from: RivalSite, to: RivalSite): number[] | null {
  const w = world.width;
  const size = world.width * world.height;
  const platforms = new Set([...from.tiles, ...to.tiles]);
  const open = (t: number) => t >= 0 && !platforms.has(t) && world.isOpenLand(t);
  // Tiles inside a town's outline cost more, so lines keep out of the towns they serve.
  const inTown = new Uint8Array(size);
  for (const town of world.towns) {
    for (let y = Math.max(0, town.y - GROWTH_RADIUS); y <= Math.min(world.height - 1, town.y + GROWTH_RADIUS); y++) {
      for (let x = Math.max(0, town.x - GROWTH_RADIUS); x <= Math.min(w - 1, town.x + GROWTH_RADIUS); x++) {
        if (townReach(town, x, y) < 1) inTown[y * w + x] = 1;
      }
    }
  }
  const cost = (t: number) => {
    const ground = world.terrain[t];
    return (ground === "forest" ? FOREST_COST : ground === "hill" || ground === "rock" ? ROUGH_COST : STEP_COST) + (inTown[t] ? TOWN_COST : 0);
  };
  /** Whether track heading `d` may cross tile `n`: a plain straight piece of other track running the other way, on firm ground. */
  const crossable = (n: number, d: Dir) =>
    n >= 0 &&
    world.track[n] === (0b1111 & ~(bit(d) | bit(opposite(d)))) &&
    world.stationOf[n] === -1 &&
    !world.signals.has(n) &&
    !world.rivalAt(n) &&
    world.buildable(n) &&
    world.buildingOf[n] === -1;
  const goal = to.beyond;
  const [gx, gy] = [goal % w, Math.floor(goal / w)];
  const remaining = (t: number) => Math.abs((t % w) - gx) + Math.abs(Math.floor(t / w) - gy);
  const cap = DETOUR_FACTOR * remaining(from.beyond) + DETOUR_EXTRA;
  // States: (tile × 4 + heading) × 6 + steps since the last crossing, capped at the gap.
  const SINCE = RIVAL_CROSSING_GAP + 1;
  const key = (t: number, d: Dir, since: number) => (t * 4 + d) * SINCE + since;
  const best = new Float64Array(size * 4 * SINCE).fill(Infinity);
  const prev = new Int32Array(size * 4 * SINCE).fill(-1);
  /** For a step over a crossing: the crossing's tile. */
  const over = new Map<number, number>();
  const done = new Uint8Array(size * 4 * SINCE);
  const heap = new MinHeap();
  // Counted so that, as at the far end (where the beyond tile must be PLATFORM_CLEAR steps past the last
  // crossing), PLATFORM_CLEAR open tiles, the beyond tile among them, lie between the platform and a crossing.
  const start = key(from.beyond, from.out, RIVAL_CROSSING_GAP - PLATFORM_CLEAR);
  best[start] = 0;
  heap.push(remaining(from.beyond), start);
  let found = -1;
  while (heap.size > 0) {
    const s = heap.pop()[1];
    if (done[s]) continue;
    done[s] = 1;
    const t = Math.floor(s / (4 * SINCE));
    const heading = (Math.floor(s / SINCE) % 4) as Dir;
    const since = s % SINCE;
    const c = best[s]!;
    if (t === goal && since >= PLATFORM_CLEAR) {
      found = s;
      break;
    }
    for (const d of DIRS) {
      const n = world.neighbor(t, d);
      if (n < 0) continue;
      let land = n;
      let step: number;
      let after: number;
      if (open(n)) {
        step = cost(n);
        after = Math.min(RIVAL_CROSSING_GAP, since + 1);
      } else if (since + 1 >= RIVAL_CROSSING_GAP && crossable(n, d)) {
        land = world.neighbor(n, d);
        if (!open(land)) continue;
        step = CROSSING_COST + cost(land);
        after = 1;
      } else continue;
      const next = key(land, d, after);
      const total = c + step + (d !== heading ? TURN_COST : 0);
      if (total >= best[next]! || total + remaining(land) > cap) continue;
      best[next] = total;
      prev[next] = s;
      if (land !== n) over.set(next, n);
      else over.delete(next);
      heap.push(total + remaining(land), next);
    }
  }
  if (found < 0) return null;
  const tiles: number[] = [];
  for (let s = found; s !== -1; s = prev[s]!) {
    tiles.push(Math.floor(s / (4 * SINCE)));
    const crossing = over.get(s);
    if (crossing !== undefined) tiles.push(crossing);
  }
  tiles.reverse();
  // A way that runs over itself to make room between crossings can't be laid.
  return new Set(tiles).size === tiles.length ? tiles : null;
}

/** Works out its track, platforms and line tiles from its lines (see RivalLayer); none while it has no lines. */
export function buildRivalLayer(world: World): void {
  const lines = world.rival?.lines ?? [];
  if (lines.length === 0) {
    world.rivalLayer = null;
    return;
  }
  const size = world.width * world.height;
  const layer: RivalLayer = { track: new Uint8Array(size), stationOf: new Int32Array(size).fill(-1), lineOf: new Int32Array(size).fill(-1), tiles: new Set() };
  for (const line of lines) {
    const { path } = line;
    for (let i = 0; i + 1 < path.length; i++) {
      const d = DIRS.find((d) => world.neighbor(path[i]!, d) === path[i + 1]);
      if (d === undefined) continue;
      layer.track[path[i]!]! |= bit(d);
      layer.track[path[i + 1]!]! |= bit(opposite(d));
    }
    for (const [i, t] of path.entries()) {
      layer.lineOf[t] = line.id;
      layer.tiles.add(t);
      if (i < 3) layer.stationOf[t] = line.id * 2;
      else if (i >= path.length - 3) layer.stationOf[t] = line.id * 2 + 1;
    }
  }
  world.rivalLayer = layer;
}

/** Puts a line's train at its from-town platform, about to leave for the other: when the line opens, and on loading a save from before its trains were kept. */
export function placeRivalTrain(world: World, line: RivalLine): Train {
  const id = RIVAL_TRAIN_ID_BASE + line.id;
  const [far, mid, outer] = line.path as [number, number, number];
  const dir = DIRS.find((d) => world.neighbor(mid, d) === far)!;
  const train = createTrainAt(id, RIVAL_COLOR, RIVAL_CARS, "passenger", [outer, mid, far], dir, world.defaultModel("passenger"));
  train.name = `${world.rival?.short ?? "Rival"} ${line.id}`;
  train.railway = false;
  train.builtAt = world.time;
  train.lastTownId = line.fromTownId;
  train.stops = [line.id * 2, line.id * 2 + 1].map((stationId) => ({ stationId, dwell: RIVAL_DWELL, departures: [], freight: "none" as const }));
  train.stopIndex = 0;
  train.status = "dwelling";
  train.departAt = world.time;
  world.rivalTrains = [...world.rivalTrains.filter((t) => t.id !== id), train];
  return train;
}

/** Each line's two ends' platforms run straight: three tiles in a row. */
function straightRun(world: World, a: number, b: number, c: number): boolean {
  return DIRS.some((d) => world.neighbor(a, d) === b && world.neighbor(b, d) === c);
}

/**
 * Why a saved rival can't be put back on `world` (loaded as far as its towns, stations, track,
 * signals, businesses and plots), or null if it can: its lines must lie on the map tile by tile,
 * with straight platforms at both ends, on nothing built and no other line of its own, crossing other
 * track only square on, away from its platforms; and it may name only towns there are.
 */
export function rivalProblem(world: World, rival: Rival): string | null {
  const town = (id: number) => world.towns.some((t) => t.id === id);
  const inMap = (t: number) => Number.isInteger(t) && t >= 0 && t < world.width * world.height;
  const joined = (path: number[]) => path.every(inMap) && path.every((t, i) => i === 0 || DIRS.some((d) => world.neighbor(path[i - 1]!, d) === t));
  const used = new Set<number>();
  const ids = new Set<number>();
  for (const line of rival.lines) {
    const { path } = line;
    if (ids.has(line.id) || line.id >= rival.nextLineId || !town(line.fromTownId) || !town(line.toTownId)) return "the rival's line is mixed up";
    ids.add(line.id);
    if (path.length < 8 || !joined(path)) return "the rival's line is mixed up";
    if (!straightRun(world, path[0]!, path[1]!, path[2]!) || !straightRun(world, path.at(-3)!, path.at(-2)!, path.at(-1)!)) return "the rival's line is mixed up";
    for (const [i, t] of path.entries()) {
      if (used.has(t)) return "the rival's line is mixed up";
      used.add(t);
      if (world.buildingOf[t] !== -1 || world.factoryOf[t] !== -1 || world.yardOf[t] !== -1 || world.businessOf[t] !== -1 || world.plotOf[t] !== -1 || world.stationOf[t] !== -1) {
        return "the rival's line is mixed up";
      }
      if (world.track[t] === 0) continue;
      // Other track only where it runs square across, off the platforms, with no signal.
      const d = DIRS.find((d) => world.neighbor(t, d) === path[i + 1]);
      const back = DIRS.find((d) => world.neighbor(t, d) === path[i - 1]);
      if (i < 3 || i >= path.length - 3 || d === undefined || back !== opposite(d) || world.signals.has(t) || world.track[t] !== (0b1111 & ~(bit(d) | bit(back)))) {
        return "the rival's line is mixed up";
      }
    }
  }
  const survey = rival.survey;
  if (survey && (!town(survey.fromTownId) || !town(survey.toTownId) || !joined(survey.path))) return "the rival's line is mixed up";
  if (![...Object.keys(rival.takenToday), ...Object.keys(rival.takenYesterday), ...Object.keys(rival.owed)].every((id) => town(Number(id)))) return "the rival's line is mixed up";
  return null;
}

/**
 * How its trains see the world: its own track and platforms, no signals, no single-track working, no
 * main line; another of its trains, or one of the player's on a crossing, in the way.
 */
class RivalView implements TrainWorld {
  readonly mainLine: ReadonlySet<number> = new Set();
  constructor(private readonly world: World) {}
  get width(): number {
    return this.world.width;
  }
  get height(): number {
    return this.world.height;
  }
  get track(): Uint8Array {
    return this.layer.track;
  }
  get stationOf(): Int32Array {
    return this.layer.stationOf;
  }
  get time(): number {
    return this.world.time;
  }
  /** Its trains run only on lines it has laid, so there is a layer while there are any. */
  private get layer(): RivalLayer {
    return this.world.rivalLayer!;
  }
  neighbor(tile: number, d: Dir): number {
    return this.world.neighbor(tile, d);
  }
  speedFactor(): number {
    return this.world.speedFactor();
  }
  /** Hills slow its trains as they do yours, but not on its own platforms. */
  gradeFactor(train: Train, tile: number): number {
    return this.stationOf[tile] === -1 ? this.world.gradeFactor(train, tile) : 1;
  }
  occupant(train: Train, tile: number): Train | undefined {
    return this.world.rivalTrains.find((t) => t !== train && t.path.some((s) => s.tile === tile)) ?? (this.world.track[tile] !== 0 ? this.world.trainOnTile(tile) : undefined);
  }
  onArrive(): void {}
  signalHold(): { by: Train; block: number } | undefined {
    return undefined;
  }
  inBlock(): boolean {
    return false;
  }
  lineHold(): { by: Train; section: number } | undefined {
    return undefined;
  }
  inSection(): boolean {
    return false;
  }
  wouldHold(_train: Train, _route: readonly RouteStep[]): Train | undefined {
    return undefined;
  }
  platformHold(): Train | undefined {
    return undefined;
  }
}

const views = new WeakMap<World, RivalView>();

/** The view its trains are stepped through (see RivalView). */
export function rivalView(world: World): TrainWorld {
  let view = views.get(world);
  if (!view) views.set(world, (view = new RivalView(world)));
  return view;
}
