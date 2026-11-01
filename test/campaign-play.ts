/**
 * Reference plays of the campaign's maps, built the way a player would build them with only the tools
 * each map offers: stations where the Station tool's pointer suggests, track dragged between platform
 * ends with the Track tool's route planner, trains bought and timetabled. Not a test itself;
 * campaign.test.ts uses it. The freight helpers are steel-play.ts's.
 */
import { E, N, S, W, bit } from "../src/sim/dir";
import { FACTORY_SIZE, MATERIAL_KINDS } from "../src/sim/industry";
import { suggestedStationTile } from "../src/sim/scenario";
import type { Train } from "../src/sim/train";
import { CATCHMENT, type Station, type Town, type World } from "../src/sim/world";
import { centre, drag, freightTrain, placeNear, stationAt, unwrap, xy } from "./steel-play";

/** A passenger station for `town` where the Station tool's pointer suggests one, facing `toward`. */
function townStation(world: World, town: Town, toward: { x: number; y: number }): Station {
  const axes = Math.abs(toward.x - town.x) >= Math.abs(toward.y - town.y) ? (["x", "y"] as const) : (["y", "x"] as const);
  for (const axis of axes) {
    const tile = suggestedStationTile(world, town, toward, axis);
    if (tile === null) continue;
    const placed = world.placeStation(xy(world, tile).x, xy(world, tile).y, axis);
    if (placed.ok) return placed.value;
  }
  throw new Error(`no room for a station in ${town.name}`);
}

/** `towns` from `first`, each followed by the nearest one not yet visited. */
function nearestOrder(towns: readonly Town[], first: Town): Town[] {
  const order = [first];
  const rest = towns.filter((t) => t !== first);
  while (rest.length > 0) {
    const here = order.at(-1)!;
    rest.sort((a, b) => Math.hypot(a.x - here.x, a.y - here.y) - Math.hypot(b.x - here.x, b.y - here.y));
    order.push(rest.shift()!);
  }
  return order;
}

/** A passenger station in each of `towns`, in order, each joined to the next by track: the stations, and each stretch of track laid. */
export function passengerLine(world: World, towns: readonly Town[]): { stations: Station[]; stretches: number[][] } {
  const stations = towns.map((town, i) => townStation(world, town, towns[i + 1] ?? towns[i - 1]!));
  const stretches = stations.slice(1).map((station, i) => drag(world, stations[i]!, station));
  return { stations, stretches };
}

/** A passenger train of `cars` cars at `stations[0]`, running out along them and back, calling everywhere. */
export function passengerTrain(world: World, stations: readonly Station[], cars: number): Train {
  const train = unwrap(world.addTrain(stations[0]!.id, cars));
  const there = stations.map((s) => ({ stationId: s.id, dwell: 0, departures: [] }));
  unwrap(world.setTimetable(train.id, [...there, ...there.slice(1, -1).reverse()]));
  return train;
}

/** Straight tiles a passing loop takes: a junction at each end, and room for a whole train between. */
const LOOP_RUN = 10;

/**
 * A passing loop beside the straight stretch of `line` (tiles in order) nearest its middle, on open
 * land: track laid alongside, from one tile of the line round to another, as a player lays one. No
 * signals: trains on single track take turns section by section, so they pass at the loop without.
 * Throws if there is no straight stretch with room beside it.
 */
export function passingLoop(world: World, line: readonly number[]): void {
  const at = (t: number) => [xy(world, t).x, xy(world, t).y] as const;
  const plain = (t: number) => t >= 0 && world.buildable(t) && world.stationOf[t] === -1 && !world.mainLine.has(t);
  let best: { tiles: number[]; side: number[]; score: number } | null = null;
  for (let i = 0; i + LOOP_RUN <= line.length; i++) {
    const tiles = line.slice(i, i + LOOP_RUN);
    for (const [mask, outs] of [
      [bit(E) | bit(W), [N, S]],
      [bit(N) | bit(S), [E, W]],
    ] as const) {
      if (!tiles.every((t) => plain(t) && world.track[t] === mask)) continue;
      for (const out of outs) {
        const side = tiles.map((t) => world.neighbor(t, out));
        if (!side.every((t) => plain(t) && world.track[t] === 0) || world.checkTrack([tiles[0]!, ...side, tiles.at(-1)!].map(at)) !== null) continue;
        const score = Math.abs(i + LOOP_RUN / 2 - line.length / 2);
        if (!best || score < best.score) best = { tiles, side, score };
      }
    }
  }
  if (!best) throw new Error("no straight stretch with room for a passing loop");
  const { tiles, side } = best;
  unwrap(world.layTrack([tiles[0]!, ...side, tiles.at(-1)!].map(at)));
}

/**
 * A freight station serving `town` and collecting from no factory, as near `toward` as it can be. Within
 * a new town's square (CATCHMENT), however far the town has grown: the plays then build where they always have.
 */
function townFreightStation(world: World, town: Town, toward: { x: number; y: number }): Station {
  const reach = CATCHMENT + 1;
  const inFloor = (t: number) => Math.max(Math.abs((t % world.width) - town.x), Math.abs(Math.floor(t / world.width) - town.y)) <= CATCHMENT;
  return placeNear(
    world,
    { x0: town.x - reach, y0: town.y - reach, x1: town.x + reach, y1: town.y + reach },
    (tiles) => tiles.some(inFloor) && world.townNear(tiles)?.id === town.id && !world.factoryNear(tiles),
    toward,
  );
}

/** One line through every town, nearest first from the first town, and one train of `cars` cars calling at them all: map 2's reference play with 3 cars. */
export function lineThroughEveryTown(world: World, cars: number): Train {
  const { stations } = passengerLine(world, nearestOrder(world.towns, world.towns[0]!));
  return passengerTrain(world, stations, cars);
}

/** Map 3: borrow first, then one line through every town, over the water to the island, and a 1-car train calling at them all. */
export function playAcrossTheWater(world: World): void {
  unwrap(world.takeLoan());
  lineThroughEveryTown(world, 1);
}

/**
 * Map 4: for each building-materials factory, a freight station collecting from it and one in the
 * nearest town, track between, and a 1-car freight train loading at the factory and unloading in town.
 */
export function playBuildingMaterials(world: World): void {
  for (const factory of world.factories.filter((f) => MATERIAL_KINDS.includes(f.kind))) {
    const mid = { x: factory.x + FACTORY_SIZE / 2, y: factory.y + FACTORY_SIZE / 2 };
    const town = [...world.towns].sort((a, b) => Math.hypot(a.x - mid.x, a.y - mid.y) - Math.hypot(b.x - mid.x, b.y - mid.y))[0]!;
    const yard = stationAt(world, factory, town);
    const depot = townFreightStation(world, town, centre(world, yard));
    drag(world, yard, depot);
    freightTrain(world, 1, [
      { station: yard, freight: "load", dwell: 20 },
      { station: depot, freight: "unload", dwell: 5 },
    ]);
  }
}

/**
 * Map 5: a line between the two towns with a passing loop halfway, and two 1-car trains, one from
 * each end, so they pass at the loop.
 */
export function playSharingTheLine(world: World): void {
  const { stations, stretches } = passengerLine(world, world.towns);
  passingLoop(world, stretches[0]!);
  passengerTrain(world, stations, 1);
  passengerTrain(world, [...stations].reverse(), 1);
}

/** A passenger station in each town, in order round their middle, joined in a ring: the stations, and each stretch of track between them. */
export function ringLine(world: World): { stations: Station[]; stretches: number[][] } {
  const mx = world.towns.reduce((sum, t) => sum + t.x, 0) / world.towns.length;
  const my = world.towns.reduce((sum, t) => sum + t.y, 0) / world.towns.length;
  const round = [...world.towns].sort((a, b) => Math.atan2(a.y - my, a.x - mx) - Math.atan2(b.y - my, b.x - mx));
  const { stations, stretches } = passengerLine(world, round);
  stretches.push(drag(world, stations.at(-1)!, stations[0]!));
  return { stations, stretches };
}

/** Signals along each stretch of `stretches`, about every `every` tiles, on the plain straight track nearest each spot. */
export function signalsAlong(world: World, stretches: readonly number[][], every: number): void {
  for (const stretch of stretches) {
    for (let i = every; i < stretch.length - every / 2; i += every) {
      const near = [0, 1, -1, 2, -2].map((d) => stretch[i + d]).filter((t): t is number => t !== undefined);
      const spot = near.find((t) => world.checkSignal(xy(world, t).x, xy(world, t).y) === null);
      if (spot !== undefined) unwrap(world.placeSignal(xy(world, spot).x, xy(world, spot).y));
    }
  }
}

/**
 * `count` passenger trains of `cars` cars round the ring of `stations`, each calling at every station in
 * turn the same way round, set off from the stations in turn as their platforms come free.
 */
export function ringTrains(world: World, stations: readonly Station[], count: number, cars: number): Train[] {
  const trains: Train[] = [];
  for (let k = 0; k < count; k++) {
    const first = k % stations.length;
    let bought = world.addTrain(stations[first]!.id, cars);
    for (let wait = 0; !bought.ok && wait < 24 * 60; wait += 0.25) {
      world.step(0.25);
      bought = world.addTrain(stations[first]!.id, cars);
    }
    const train = unwrap(bought);
    unwrap(world.setTimetable(train.id, stations.map((_, j) => ({ stationId: stations[(first + j) % stations.length]!.id, dwell: 0, departures: [] }))));
    trains.push(train);
  }
  return trains;
}

/** Map 7: a ring through the three towns, signals along it, and six 1-car trains following each other round. */
export function playEveryHalfHour(world: World): void {
  const { stations, stretches } = ringLine(world);
  signalsAlong(world, stretches, 10);
  ringTrains(world, stations, 6, 1);
}
