/**
 * A reference play of the steel mission, built the way a player would build it: freight stations at the
 * works and its mines, track dragged between platform ends with the Track tool's own route planner,
 * and freight trains bought and given Load and Unload stops. Not a test itself; mission.test.ts uses it,
 * and campaign-play.ts builds the campaign's maps with its helpers.
 */
import { type Dir, E, N, S, W, bit } from "../src/sim/dir";
import { FACTORY_CATCHMENT, FACTORY_SIZE, type Factory, factoryCargo } from "../src/sim/industry";
import type { Train } from "../src/sim/train";
import { INTERCHANGE_REACH, type Station, type World, yardSides } from "../src/sim/world";

export function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

export const xy = (world: World, t: number) => ({ x: t % world.width, y: Math.floor(t / world.width) });

/** The best freight station site among (x, y) in `area` passing `fits`, nearest `toward`, built. */
export function placeNear(
  world: World,
  area: { x0: number; y0: number; x1: number; y1: number },
  fits: (tiles: number[]) => boolean,
  toward: { x: number; y: number },
): Station {
  let best: { x: number; y: number; axis: "x" | "y"; yard: Dir; dist: number } | null = null;
  for (let y = area.y0; y <= area.y1; y++) {
    for (let x = area.x0; x <= area.x1; x++) {
      for (const axis of ["x", "y"] as const) {
        const tiles = world.stationTiles(x, y, axis);
        if (!tiles || tiles.some((t) => world.track[t] !== 0) || !fits(tiles)) continue;
        for (const yard of yardSides(axis)) {
          if (world.checkStation(x, y, axis, yard) !== null) continue;
          const dist = Math.hypot(x - toward.x, y - toward.y);
          if (!best || dist < best.dist) best = { x, y, axis, yard, dist };
        }
      }
    }
  }
  if (!best) throw new Error("no room for a freight station");
  return unwrap(world.placeStation(best.x, best.y, best.axis, best.yard));
}

/** A freight station collecting from `factory` and serving no town, as near `toward` as it can be. */
export function stationAt(world: World, factory: Factory, toward: { x: number; y: number }): Station {
  const reach = FACTORY_CATCHMENT + 1;
  return placeNear(
    world,
    { x0: factory.x - reach, y0: factory.y - reach, x1: factory.x + FACTORY_SIZE + reach - 1, y1: factory.y + FACTORY_SIZE + reach - 1 },
    (tiles) => world.factoryNear(tiles)?.id === factory.id && !world.townNear(tiles),
    toward,
  );
}

/** An interchange by the depot, as near `toward` as it can be. */
function interchangeAt(world: World, toward: { x: number; y: number }): Station {
  const depot = world.depots()[0]!;
  const { x: cx, y: cy } = xy(world, depot.tiles[1]!);
  const reach = INTERCHANGE_REACH + 1;
  return placeNear(
    world,
    { x0: cx - reach, y0: cy - reach, x1: cx + reach, y1: cy + reach },
    (tiles) => world.depotNear(tiles)?.id === depot.id && !world.townNear(tiles) && !world.factoryNear(tiles),
    toward,
  );
}

/** The platform ends of `station` with nothing built beyond them yet. */
export function freeEnds(world: World, station: Station): number[] {
  return [station.tiles[0]!, station.tiles.at(-1)!].filter((end) => {
    const inner = end === station.tiles[0] ? station.tiles[1]! : station.tiles.at(-2)!;
    const beyond = 2 * end - inner;
    return beyond >= 0 && beyond < world.track.length && Math.abs((beyond % world.width) - (end % world.width)) <= 1 && world.track[beyond] === 0;
  });
}

/** Drags track from a free platform end of `a` to `to` (a free end of a station, or a tile of track), the shortest such route; the tiles it laid on. */
export function drag(world: World, a: Station, to: Station | number): number[] {
  const targets = typeof to === "number" ? [to] : freeEnds(world, to);
  let best: Array<[number, number]> | null = null;
  for (const from of freeEnds(world, a)) {
    for (const end of targets) {
      const p = xy(world, from);
      const q = xy(world, end);
      const path = world.planTrack(p.x, p.y, q.x, q.y);
      if (path && (!best || path.length < best.length)) best = path;
    }
  }
  if (!best) throw new Error(`no way to lay track from ${a.name}`);
  unwrap(world.layTrack(best));
  return best.map(([x, y]) => world.index(x, y));
}

/** Of the plain track tiles of `line` (not platforms, not the main line, straight), the nearest to `toward`. */
export function junctionOn(world: World, line: readonly number[], toward: { x: number; y: number }): number {
  const dist = (t: number) => Math.hypot(xy(world, t).x - toward.x, xy(world, t).y - toward.y);
  const straight = [bit(N) | bit(S), bit(E) | bit(W)];
  const candidates = line.filter((t) => world.stationOf[t] === -1 && !world.mainLine.has(t) && straight.includes(world.track[t]!));
  if (candidates.length === 0) throw new Error("no straight track to branch from");
  return candidates.reduce((a, b) => (dist(b) < dist(a) ? b : a));
}

/** A freight train of the default model and `cars` cars at `stops[0]`, running the stops in turn. */
export function freightTrain(world: World, cars: number, stops: ReadonlyArray<{ station: Station; freight: "load" | "unload"; dwell: number }>): Train {
  const train = unwrap(world.addTrain(stops[0]!.station.id, cars, "freight"));
  unwrap(world.setTimetable(train.id, stops.map((s) => ({ stationId: s.station.id, dwell: s.dwell, departures: [], freight: s.freight }))));
  return train;
}

/** Where a station's middle platform tile is, or a factory's middle. */
export function centre(world: World, s: Station | Factory): { x: number; y: number } {
  if ("axis" in s) return xy(world, s.tiles[1]!);
  return { x: s.x + FACTORY_SIZE / 2, y: s.y + FACTORY_SIZE / 2 };
}

/** The steel works and the nearest mine of each kind. */
function steelSites(world: World): { works: Factory; coal: Factory; ore: Factory } {
  const works = world.factories.find((f) => f.kind === "steelWorks")!;
  const nearest = (cargo: "coal" | "ore") =>
    world.factories
      .filter((f) => factoryCargo(f, world) === cargo)
      .sort((a, b) => Math.hypot(a.x - works.x, a.y - works.y) - Math.hypot(b.x - works.x, b.y - works.y))[0]!;
  return { works, coal: nearest("coal"), ore: nearest("ore") };
}

/**
 * Feeding the works: a freight station at the works and at each mine, track from each mine's station
 * to the works' (by the works' platform end, or a junction on the first line), and one 1-car freight
 * train fetching coal and then ore. The default model and one car, as Buy a train gives it.
 */
export function feedWorks(world: World): { works: Station; coal: Station; ore: Station; lines: number[] } {
  const sites = steelSites(world);
  const mid = { x: (centre(world, sites.coal).x + centre(world, sites.ore).x) / 2, y: (centre(world, sites.coal).y + centre(world, sites.ore).y) / 2 };
  const works = stationAt(world, sites.works, mid);
  const coal = stationAt(world, sites.coal, centre(world, works));
  const ore = stationAt(world, sites.ore, centre(world, works));
  const first = drag(world, coal, works);
  let second: number[];
  try {
    second = drag(world, ore, works);
  } catch {
    second = drag(world, ore, junctionOn(world, first, centre(world, ore)));
  }
  freightTrain(world, 1, [
    { station: coal, freight: "load", dwell: 20 },
    { station: works, freight: "unload", dwell: 5 },
    { station: ore, freight: "load", dwell: 20 },
    { station: works, freight: "unload", dwell: 5 },
  ]);
  return { works, coal, ore, lines: [...first, ...second] };
}

/**
 * The reference play: the works fed as feedWorks does, and one 1-car freight train taking the steel
 * to an interchange by the depot to sell.
 */
export function playSteel(world: World): { works: Station; coal: Station; ore: Station; market: Station } {
  const { works, coal, ore, lines } = feedWorks(world);
  const market = interchangeAt(world, centre(world, works));
  try {
    drag(world, market, works);
  } catch {
    drag(world, market, junctionOn(world, lines, centre(world, market)));
  }
  freightTrain(world, 1, [
    { station: works, freight: "load", dwell: 30 },
    { station: market, freight: "unload", dwell: 5 },
  ]);
  return { works, coal, ore, market };
}
