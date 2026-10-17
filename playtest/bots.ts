/**
 * Playtest bots: simple players with different habits, built only from what a player can do with the
 * tools (place a station, drag track, buy a train, set a timetable) plus the in-game helpers a player
 * can press ("Build my first line", the checklist's cheapest-link pointer). None of them is clever on
 * purpose: they stand in for the kinds of players a small group of testers will include.
 */
import { RATING_FAIR } from "../src/sim/economy";
import { MATERIAL_KINDS } from "../src/sim/industry";
import { buildFirstLine, buildReferenceNetwork, cheapestLink } from "../src/sim/scenario";
import { type Axis, COSTS, CATCHMENT, type Station, type StopInput, type World } from "../src/sim/world";
import { DIRS, type Dir, dx, dy } from "../src/sim/dir";
import type { Bot } from "./harness";

type Memory = Record<string, unknown>;
type Path = Array<[number, number]>;

const log = (memory: Memory, world: World, text: string) => {
  (memory.log as string[]).push(`day ${(world.time / 1440).toFixed(2)}: ${text}`);
};

const xy = (world: World, t: number): [number, number] => [t % world.width, Math.floor(t / world.width)];
const playerTrains = (world: World) => world.trains.filter((t) => !t.railway);

/**
 * The cheapest track a player could drag between an end of `aEnds` and an end of `bEnds` (a built or planned
 * platform): one drag if the Track tool finds a route, else two drags via a waypoint, as a player goes round
 * a lake or a range the tool won't search past.
 */
function cheapestJoin(world: World, aEnds: number[], bEnds: number[], twoDrags = false): { paths: Path[]; cost: number } | null {
  let best: { paths: Path[]; cost: number } | null = null;
  for (const p of aEnds) {
    for (const q of bEnds) {
      const [ax, ay] = xy(world, p);
      const [bx, by] = xy(world, q);
      const path = world.planTrack(ax, ay, bx, by);
      if (!path) continue;
      const cost = world.trackCost(path);
      if (!best || cost < best.cost) best = { paths: [path], cost };
    }
  }
  if (best || !twoDrags) return best;
  // Two drags: waypoints on a coarse grid around the pair of nearest ends.
  const pairs = aEnds.flatMap((p) => bEnds.map((q) => [p, q] as const));
  pairs.sort((m, n) => Math.hypot(...sub(world, m[0], m[1])) - Math.hypot(...sub(world, n[0], n[1])));
  const [p, q] = pairs[0]!;
  const [ax, ay] = xy(world, p);
  const [bx, by] = xy(world, q);
  const pad = 16;
  for (let wy = Math.max(1, Math.min(ay, by) - pad); wy <= Math.min(world.height - 2, Math.max(ay, by) + pad); wy += 3) {
    for (let wx = Math.max(1, Math.min(ax, bx) - pad); wx <= Math.min(world.width - 2, Math.max(ax, bx) + pad); wx += 3) {
      if (world.track[world.index(wx, wy)] !== 0) continue;
      const first = world.planTrack(ax, ay, wx, wy);
      if (!first) continue;
      const second = world.planTrack(wx, wy, bx, by);
      if (!second) continue;
      const cost = world.trackCost(first) + world.trackCost(second);
      if (!best || cost < best.cost) best = { paths: [first, second], cost };
    }
  }
  return best;
}

const sub = (world: World, a: number, b: number): [number, number] => {
  const [ax, ay] = xy(world, a);
  const [bx, by] = xy(world, b);
  return [ax - bx, ay - by];
};

/** Lays a join drag by drag, planning each again as the one before it is down. */
function layJoin(world: World, join: { paths: Path[] }): Result<void> {
  for (const [i, planned] of join.paths.entries()) {
    const [ax, ay] = planned[0]!;
    const [bx, by] = planned.at(-1)!;
    const path = i === 0 ? planned : (world.planTrack(ax, ay, bx, by) ?? planned);
    const laid = world.layTrack(path);
    if (!laid.ok) return { ok: false, reason: laid.reason };
  }
  return { ok: true, value: undefined };
}

const ends = (tiles: readonly number[]) => [tiles[0]!, tiles.at(-1)!];

interface Site {
  x: number;
  y: number;
  axis: Axis;
  yard: Dir | null;
  tiles: number[];
}

/** Station sites within `radius` of (cx, cy) that pass `ok`, nearest `toward` first. */
function sites(world: World, cx: number, cy: number, radius: number, freight: boolean, ok: (tiles: number[]) => boolean, toward: [number, number]): Site[] {
  const found: Array<Site & { score: number }> = [];
  for (let oy = -radius; oy <= radius; oy++) {
    for (let ox = -radius; ox <= radius; ox++) {
      for (const axis of ["x", "y"] as const) {
        const x = cx + ox;
        const y = cy + oy;
        const tiles = world.stationTiles(x, y, axis);
        if (!tiles) continue;
        for (const yard of freight ? DIRS : [null]) {
          if (world.checkStation(x, y, axis, yard) !== null) continue;
          if (!ok(tiles)) continue;
          found.push({ x, y, axis, yard, tiles, score: Math.hypot(x - toward[0], y - toward[1]) });
          break;
        }
      }
    }
  }
  return found.sort((a, b) => a.score - b.score);
}

/**
 * Builds a station on one of `candidates` and track to it from `from` (ends of an existing platform), whichever
 * of the first few candidates is cheapest to join; nothing unless both can be paid for with `reserve` to spare.
 */
function buildJoined(
  world: World,
  from: number[],
  candidates: Site[],
  stationPrice: number,
  reserve: number,
  note?: (text: string) => void,
  twoDrags = false,
): Result<Station> {
  let best: { site: Site; cost: number } | null = null;
  // A route planned before the station exists must not run over its platform or yard.
  const clear = (site: Site, join: { paths: Path[] } | null) => {
    if (!join) return false;
    const yard = site.yard === null ? [] : site.tiles.map((t) => world.index((t % world.width) + dx(site.yard!), Math.floor(t / world.width) + dy(site.yard!)));
    const blocked = new Set([site.tiles[1]!, ...yard]);
    return join.paths.every((path) => path.every(([x, y]) => !blocked.has(world.index(x, y))));
  };
  // One drag to any of the nearest sites; failing that, two drags to the very nearest few.
  for (const site of candidates.slice(0, 30)) {
    const join = cheapestJoin(world, from, ends(site.tiles));
    if (join && clear(site, join) && (!best || join.cost < best.cost)) best = { site, cost: join.cost };
  }
  if (!best && twoDrags) {
    for (const site of candidates.slice(0, 2)) {
      const join = cheapestJoin(world, from, ends(site.tiles), true);
      if (join && clear(site, join) && (!best || join.cost < best.cost)) best = { site, cost: join.cost };
    }
  }
  if (!best) return { ok: false, reason: "no route" };
  const total = best.cost + world.price(stationPrice);
  if (!world.unlimitedMoney && (world.money ?? 0) - total < reserve) return { ok: false, reason: `short: needs $${Math.round(total)}` };
  const placed = world.placeStation(best.site.x, best.site.y, best.site.axis, best.site.yard);
  if (!placed.ok) return placed;
  const join = cheapestJoin(world, from, ends(placed.value.tiles), twoDrags);
  if (!join) return { ok: false, reason: "route vanished after placing the station" };
  const laid = layJoin(world, join);
  if (!laid.ok) return { ok: false, reason: laid.reason };
  if (join.paths.length > 1) note?.(`the Track tool found no route in one drag to ${placed.value.name}; two drags did it`);
  return placed;
}

type Result<T> = { ok: true; value: T } | { ok: false; reason: string };

const thereAndBack = (ids: number[]): StopInput[] => {
  const there = ids.map((stationId) => ({ stationId, dwell: 0, departures: [] }));
  return [...there, ...there.slice(1, -1).reverse()];
};

// ---------------------------------------------------------------------------------------------
// Goal-phase strategies

/** Builds nothing. Every map should be lost by the deadline, never by a crash. */
const idleGoal = (_world: World, _memory: Memory) => {};

/** Presses "Build my first line" and stops: the player who tries the helper and gets stuck. */
function firstLineGoal(world: World, memory: Memory) {
  if (memory.first) return;
  memory.first = true;
  const r = buildFirstLine(world);
  log(memory, world, r.ok ? `first line built for $${r.value.cost}` : `first line refused: ${r.reason}`);
  if (r.ok) {
    memory.chain = [...r.value.stationIds];
    memory.trainId = r.value.trainId;
  }
}

/** The generator's own plan: one station per town, one line, one train. The map is meant to be won this way. */
function referenceGoal(world: World, memory: Memory) {
  if (memory.ref) return;
  memory.ref = true;
  const r = buildReferenceNetwork(world, 1);
  log(memory, world, r.ok ? `reference network built, $${world.money} left` : `reference network failed: ${r.reason}`);
  if (r.ok) {
    memory.chain = r.value.lines.flat();
    memory.trainId = r.value.trainId;
  }
}

/**
 * Follows the checklist: "Build my first line", then from the last station built, joins the town the
 * pointer names when it can be paid for, and stretches its one train's timetable over the whole line.
 */
function greedyGoal(world: World, memory: Memory) {
  if (!memory.chain) {
    firstLineGoal(world, memory);
    if (!memory.chain) return;
  }
  if (world.goal?.status !== "playing") return;
  const chain = memory.chain as number[];
  const served = new Set(chain.map((id) => world.stations.get(id)!.townId!).filter((id) => id !== null));
  if (served.size >= world.towns.length) return;
  // After a failed search, look again in a game day (money may have come in), not every hour.
  if ((memory.retryAt as number | undefined) !== undefined && world.time < (memory.retryAt as number)) return;
  if ((memory.needMoney as number | undefined) !== undefined && (world.money ?? 0) < (memory.needMoney as number) && world.time < (memory.retryAt as number) + 1440) return;
  const tail = world.stations.get(chain.at(-1)!)!;
  const pointed = cheapestLink(world, tail, served)?.[1];
  // The pointer first; when it names nobody, or its town can't be joined, what a player tries next:
  // the nearest unserved towns, from whichever of their stations is nearest.
  const tries: Array<{ from: Station; to: (typeof world.towns)[number] }> = [];
  if (pointed) tries.push({ from: tail, to: pointed });
  else if (!memory.pointerGone) {
    memory.pointerGone = true;
    log(memory, world, `checklist pointer names no next town (${served.size}/${world.towns.length} served)`);
  }
  const mine = chain.map((id) => world.stations.get(id)!);
  const pairs = mine.flatMap((from) =>
    world.towns.filter((t) => !served.has(t.id) && t !== pointed).map((to) => {
      const [fx, fy] = xy(world, from.tiles[1]!);
      return { from, to, gap: Math.hypot(fx - to.x, fy - to.y) };
    }),
  );
  pairs.sort((a, b) => a.gap - b.gap);
  tries.push(...pairs.slice(0, 10));
  let built: Result<Station> = { ok: false, reason: "nothing to try" };
  let next = tries[0]?.to;
  // One drag from anywhere first; two drags only from the first pair, so a turn stays quick.
  for (const twoDrags of [false, true]) {
    for (const t of twoDrags ? tries.slice(0, 1) : tries) {
      next = t.to;
      const candidates = sites(world, t.to.x, t.to.y, CATCHMENT, false, (tiles) => world.townNear(tiles)?.id === t.to.id, xy(world, t.from.tiles[1]!));
      built = buildJoined(world, ends(t.from.tiles), candidates, COSTS.station, 0, (text) => log(memory, world, text), twoDrags);
      if (built.ok || built.reason.startsWith("short")) break;
    }
    if (built.ok || built.reason.startsWith("short")) break;
  }
  if (!built.ok || !next) {
    const why = `can't join ${next?.name ?? "anyone"} yet: ${built.ok ? "" : built.reason}`;
    if (memory.lastRefusal !== why) log(memory, world, why);
    memory.lastRefusal = why;
    const reason = built.ok ? "" : built.reason;
    const short = reason.startsWith("short");
    memory.retryAt = world.time + (short ? 60 : 1440);
    memory.needMoney = short ? Number(reason.replace(/\D/g, "")) : undefined;
    return;
  }
  if (pointed && next !== pointed) log(memory, world, `pointer named ${pointed.name}, but it couldn't be joined from the last station`);
  chain.push(built.value.id);
  log(memory, world, `joined ${next.name}; $${world.money} left`);
  const tt = world.setTimetable(memory.trainId as number, thereAndBack(chain));
  if (!tt.ok) log(memory, world, `timetable refused: ${tt.reason}`);
}

// ---------------------------------------------------------------------------------------------
// After the goal: what an engaged player tries next

/** A freight line from a materials factory to the nearest town, when there is money for it. */
function addFreightLine(world: World, memory: Memory, reserve: number): boolean {
  const done = (memory.freightFactories ??= []) as number[];
  const factory = world.factories.find((f) => !f.closed && MATERIAL_KINDS.includes(f.kind) && !done.includes(f.id));
  if (!factory) return false;
  const town = [...world.towns].sort((a, b) => Math.hypot(a.x - factory.x, a.y - factory.y) - Math.hypot(b.x - factory.x, b.y - factory.y))[0]!;
  const needed = world.price(COSTS.freightStation) * 2 + world.trainPrice(2) + reserve;
  if (!world.unlimitedMoney && (world.money ?? 0) < needed) return false;
  done.push(factory.id);
  const pick = sites(world, factory.x, factory.y, 4, true, (tiles) => world.factoryNear(tiles)?.id === factory.id, [town.x, town.y])[0];
  if (!pick) {
    log(memory, world, `no room for a freight station at ${factory.name}`);
    return false;
  }
  const placed = world.placeStation(pick.x, pick.y, pick.axis, pick.yard);
  if (!placed.ok) {
    log(memory, world, `freight station at ${factory.name} refused: ${placed.reason}`);
    return false;
  }
  const candidates = sites(world, town.x, town.y, CATCHMENT, true, (tiles) => world.townNear(tiles)?.id === town.id, [factory.x, factory.y]);
  const dest = buildJoined(world, ends(placed.value.tiles), candidates, COSTS.freightStation, reserve / 2);
  if (!dest.ok) {
    log(memory, world, `freight to ${town.name} refused: ${dest.reason}`);
    return false;
  }
  const train = world.addTrain(placed.value.id, 2, "freight");
  if (!train.ok) {
    log(memory, world, `freight train refused: ${train.reason}`);
    return false;
  }
  world.setTimetable(train.value.id, [
    { stationId: placed.value.id, dwell: 30, departures: [], freight: "load" },
    { stationId: dest.value.id, dwell: 0, departures: [], freight: "unload" },
  ]);
  log(memory, world, `freight line ${factory.name} → ${town.name}; $${world.money} left`);
  return true;
}

/** Another passenger train like the first ("Buy another like this"), when towns are poorly served. The naive move. */
function addCopyTrain(world: World, memory: Memory, opposite: boolean, poorService: boolean): void {
  const trainId = memory.trainId as number | undefined;
  if (trainId === undefined) return;
  const waiting = [...world.stations.values()].reduce((sum, s) => sum + world.waitingAt(s), 0);
  const added = (memory.added as number | undefined) ?? 0;
  if (added >= 3 || (waiting < 120 && !poorService)) return;
  if (!world.unlimitedMoney && (world.money ?? 0) < world.trainPrice(2) * 3) return;
  const copy = world.copyTrain(trainId, opposite && added % 2 === 0);
  memory.added = added + 1;
  // The warning the HUD gives when a copy shares a line with nowhere to pass.
  const warned = copy.ok ? world.noPassingWith(copy.value) : undefined;
  if (warned) log(memory, world, `the game warned: ${copy.ok ? copy.value.name : ""} and ${warned.name} share a line with nowhere to pass`);
  log(memory, world, copy.ok ? `bought another train like the first${opposite && added % 2 === 0 ? ", run the other way" : ""} (${waiting} waiting); $${world.money} left` : `another train refused: ${copy.reason}`);
}

/**
 * A shuttle of its own for the worst-served town: a new passenger station there and in its nearest
 * neighbour, track of its own between them, and a 2-car train. Never shares track, so it can't deadlock.
 */
function addShuttle(world: World, memory: Memory): void {
  const shuttles = (memory.shuttles ??= []) as number[];
  if (shuttles.length >= 4) return;
  const worst = world.towns
    .filter((t) => t.rating !== null && t.rating < RATING_FAIR && !shuttles.includes(t.id))
    .sort((a, b) => a.rating! - b.rating!)[0];
  if (!worst) return;
  const need = world.price(COSTS.station) * 2 + world.trainPrice(2) + 150_000;
  if (!world.unlimitedMoney && (world.money ?? 0) < need) return;
  shuttles.push(worst.id);
  const other = world.towns
    .filter((t) => t !== worst)
    .sort((a, b) => Math.hypot(a.x - worst.x, a.y - worst.y) - Math.hypot(b.x - worst.x, b.y - worst.y))[0]!;
  const here = sites(world, worst.x, worst.y, CATCHMENT, false, (tiles) => world.townNear(tiles)?.id === worst.id, [other.x, other.y])[0];
  if (!here) return log(memory, world, `no room for a second station in ${worst.name}`);
  const placed = world.placeStation(here.x, here.y, here.axis);
  if (!placed.ok) return log(memory, world, `second station in ${worst.name} refused: ${placed.reason}`);
  const candidates = sites(world, other.x, other.y, CATCHMENT, false, (tiles) => world.townNear(tiles)?.id === other.id, [worst.x, worst.y]);
  const dest = buildJoined(world, ends(placed.value.tiles), candidates, COSTS.station, 0);
  if (!dest.ok) return log(memory, world, `shuttle ${worst.name} → ${other.name} refused: ${dest.reason}`);
  const train = world.addTrain(placed.value.id, 2);
  if (!train.ok) return log(memory, world, `shuttle train refused: ${train.reason}`);
  world.setTimetable(train.value.id, thereAndBack([placed.value.id, dest.value.id]));
  log(memory, world, `shuttle ${worst.name} ⇄ ${other.name} (rating ${worst.rating!.toFixed(2)}); $${world.money} left`);
}

// ---------------------------------------------------------------------------------------------

function bot(name: string, description: string, goal: (w: World, m: Memory) => void, after?: (w: World, m: Memory) => void): Bot {
  return {
    name,
    description,
    act(world, memory) {
      const goalOn = !world.goal || world.goal.status === "playing";
      if (goalOn) goal(world, memory);
      // Runs: the goal is done once won; then the years' targets need growth.
      if (after && world.goal?.status === "won" && world.time % 1440 < 60) after(world, memory);
    },
  };
}

/** Borrows when an expansion needs it, up to a cautious $1M; pays back once flush. */
function manageLoan(world: World, memory: Memory, need: number): void {
  if (world.loan > 0 && (world.money ?? 0) > 1_500_000) {
    if (world.repayLoan().ok) log(memory, world, `repaid part of the loan; loan now $${world.loan}`);
  }
  if ((world.money ?? 0) < need && world.loan < 1_000_000 && world.takeLoan().ok) log(memory, world, `took a loan; loan now $${world.loan}`);
}

const expand = (more: "shuttle" | "copy" | "copy-opposite") => (world: World, memory: Memory) => {
  const freightNeed = world.price(COSTS.freightStation) * 2 + world.trainPrice(2) + 100_000;
  const factoriesLeft = world.factories.some((f) => !f.closed && MATERIAL_KINDS.includes(f.kind) && !((memory.freightFactories as number[] | undefined) ?? []).includes(f.id));
  if (factoriesLeft) manageLoan(world, memory, freightNeed);
  addFreightLine(world, memory, 100_000);
  const poor = world.towns.some((t) => t.rating !== null && t.rating < RATING_FAIR);
  if (poor) manageLoan(world, memory, world.trainPrice(2) * 3);
  if (more === "shuttle") addShuttle(world, memory);
  else addCopyTrain(world, memory, more === "copy-opposite", poor);
};

export const BOTS: Record<string, Bot> = {
  idle: bot("idle", "Builds nothing. Checks that a do-nothing game ends cleanly at the deadline.", idleGoal),
  "first-line": bot("first-line", "Presses Build my first line, then does nothing: a stuck beginner.", firstLineGoal),
  reference: bot("reference", "Builds the generator's own plan (one line through every town, one train). The yardstick.", referenceGoal),
  greedy: bot("greedy", "Follows the checklist pointer town by town with the Track tool, extending one train's route.", greedyGoal),
  builder: bot(
    "builder",
    "Greedy to win the goal, then each morning: freight lines from factories, and a separate shuttle line for any poorly served town; borrows up to $1M.",
    greedyGoal,
    expand("shuttle"),
  ),
  "builder-copy": bot(
    "builder-copy",
    "Like builder, but adds trains with Buy another like this on the one line, the obvious button for a new player.",
    greedyGoal,
    expand("copy"),
  ),
  "builder-opposite": bot(
    "builder-opposite",
    "Like builder-copy, but runs every other added train the other way along the single track.",
    greedyGoal,
    expand("copy-opposite"),
  ),
};
