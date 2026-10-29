/**
 * The map behind the intro (src/ui/intro.ts): a huge developed showcase, twelve towns on three
 * passenger lines and a short line or two more, with more freight trains than its own, warmed up so the trains are spread along
 * their lines when it is first seen. It is scenery, never saved and never played. Pure sim: no DOM and
 * no storage, so it can be built in a worker (intro.worker.ts).
 */

import { largestModel } from "./models";
import { MAP_SIZES, addPassingLoop, addShuttle, createShowcase } from "./scenario";
import { DEVELOPED_START_YEAR } from "./time";
import type { World } from "./world";

/**
 * Showcase maps that take the extra lines and trains, run cleanly with them for three game days
 * (test/intro.test.ts checks), and look good from the intro's camera: water in view and a clear
 * biggest city.
 */
export const INTRO_SEEDS: readonly number[] = [3, 32, 42, 102];

/** How many game minutes the worker runs the map before handing it over, so trains are spread along the lines. */
export const INTRO_WARMUP_MINUTES = 120;

/** The intro's step, the game's own: a train never skips a tile in one. */
const STEP_MINUTES = 0.25;

/** A train held at a signal this long, in game minutes, is taken as stuck (as in the showcase's own trial). */
export const JAM_ALONE_MINUTES = 8 * 60;
/** Two trains each held up by the other this long, in game minutes, are stuck for good. */
export const JAM_FACING_MINUTES = 3 * 60;

/** Short passenger lines added between towns no line joins yet, at most, and the towns tried for them. */
const SHUTTLES = 2;
const SHUTTLE_TRIES = 8;
/** The furthest apart, in tiles, two towns joined by a short line are. */
const SHUTTLE_REACH = 60;

export function createIntroWorld(seed: number): World {
  const world = busy(createShowcase(seed, { ...MAP_SIZES.huge, startYear: DEVELOPED_START_YEAR, rival: false }, true, null).world);
  for (let m = 0; m < INTRO_WARMUP_MINUTES; m += STEP_MINUTES) world.step(STEP_MINUTES);
  world.clearUndo();
  return world;
}

/**
 * Adds to a showcase's traffic with the showcase's own pattern, a passing loop and a second train the
 * other way round: on each freight line that runs between two stations, as each passenger line already
 * has, and on a short passenger line or two of their own between the nearest towns no line joins yet,
 * each with its own track and stations. Freight rounds of three stations or more, and the long
 * passenger lines, keep the trains they have: on single track a third train, or a second one on a
 * round, gets them stuck nose to nose within a game day (tried on every map, with copies the same way
 * and the other, with more loops). Returns the world with them, which may be a copy of `world`.
 */
export function busy(world: World): World {
  const freight = world.trains.filter((t) => !t.railway && t.kind === "freight" && new Set(t.stops.map((s) => s.stationId)).size === 2);
  for (const train of freight) {
    try {
      addPassingLoop(world, train.id);
    } catch {
      // A piece of the loop the rules refuse (a bridge, a tunnel): the line keeps its one train.
    }
  }
  // Towns next to each other on a passenger line already.
  const joined = new Set<string>();
  const pair = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const townOf = (stationId: number) => world.stations.get(stationId)?.townId ?? -1;
  for (const train of world.trains) {
    if (train.railway || train.kind !== "passenger") continue;
    train.stops.forEach((stop, i) => joined.add(pair(townOf(stop.stationId), townOf(train.stops[(i + 1) % train.stops.length]!.stationId))));
  }
  const pairs = world.towns
    .flatMap((a, i) => world.towns.slice(i + 1).map((b) => ({ a: a.id, b: b.id, gap: Math.hypot(a.x - b.x, a.y - b.y) })))
    .filter((p) => p.gap <= SHUTTLE_REACH && !joined.has(pair(p.a, p.b)))
    .sort((p, q) => p.gap - q.gap);
  // Most of the way between two towns is taken by other lines' track: try the nearest few, a town on one short line at most.
  let busier = world;
  const used = new Set<number>();
  let added = 0;
  let tries = 0;
  for (const { a, b } of pairs) {
    if (added >= SHUTTLES || tries >= SHUTTLE_TRIES) break;
    if (used.has(a) || used.has(b)) continue;
    tries++;
    const built = addShuttle(busier, a, b);
    if (!built) continue;
    busier = built;
    used.add(a);
    used.add(b);
    added++;
  }
  // As a developed showcase's are, so the second trains on the lines match.
  const model = largestModel("passenger", (id) => busier.modelOnSale(id));
  for (const train of busier.trains) if (!train.railway && train.kind === "passenger") train.model = model;
  return busier;
}

/**
 * The intro's safety net against a jam, checked every couple of real seconds: a train held up longer
 * than JAM_ALONE_MINUTES, or two held up by each other longer than JAM_FACING_MINUTES. It names the
 * train to take off the map, the one with the higher id, so the rest keep running. On the tested seeds
 * it never fires.
 */
export class JamWatch {
  /** When each blocked train was first seen blocked, in game minutes. */
  private readonly since = new Map<number, number>();

  /** The train to remove now, if any. */
  check(world: World): number | null {
    for (const id of this.since.keys()) if (!world.trains.some((t) => t.id === id && t.status === "blocked")) this.since.delete(id);
    for (const train of world.trains) {
      if (train.status !== "blocked") continue;
      const since = this.since.get(train.id);
      if (since === undefined) {
        this.since.set(train.id, world.time);
        continue;
      }
      const other = train.blockedBy === null ? undefined : world.trains.find((t) => t.id === train.blockedBy);
      const facing = other !== undefined && other.blockedBy === train.id;
      if (world.time - since > (facing ? JAM_FACING_MINUTES : JAM_ALONE_MINUTES)) {
        this.since.delete(train.id);
        return facing ? Math.max(train.id, other.id) : train.id;
      }
    }
    return null;
  }
}
