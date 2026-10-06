import { describe, expect, it } from "vitest";
import { TRANSFER_APPEAL, fare } from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/** Westby–Midby on one train and Midby–Eastby on another, both calling at Midby's station. */
function twoLines() {
  const world = new World(40, 16);
  const west = world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  const mid = world.addTown("Midby", 19, 6, [world.index(19, 6)]);
  const east = world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  for (const town of [west, mid, east]) {
    for (const t of town.buildings) world.buildingLevel[t] = 4;
    town.residents = world.capacity(town);
  }
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const w = unwrap(world.placeStation(4, 10, "x"));
  const m = unwrap(world.placeStation(19, 10, "x"));
  const e = unwrap(world.placeStation(34, 10, "x"));
  world.money = 10_000_000;
  const westLine = unwrap(world.addTrain(w.id, 1));
  unwrap(world.setTimetable(westLine.id, [{ stationId: w.id, dwell: 0, departures: [] }, { stationId: m.id, dwell: 0, departures: [] }]));
  const eastLine = unwrap(world.addTrain(e.id, 1));
  unwrap(world.setTimetable(eastLine.id, [{ stationId: e.id, dwell: 0, departures: [] }, { stationId: m.id, dwell: 0, departures: [] }]));
  return { world, west, mid, east, w, m, e, westLine, eastLine };
}

describe("changing trains", () => {
  it("finds journeys with one change at a station two lines share, and none needed where one train goes", () => {
    const { world, west, mid, east, m } = twoLines();
    const routes = world.routes();
    expect(routes.get(west.id)!.get(mid.id)).toBeNull();
    expect(routes.get(west.id)!.get(east.id)).toBe(m.id);
    expect(routes.get(east.id)!.get(west.id)).toBe(m.id);
    expect(routes.get(mid.id)!.get(east.id)).toBeNull();
  });

  it("sends fewer riders on a journey with a change than on a straight one", () => {
    const { world, west, mid, east } = twoLines();
    // Midby and Eastby are the same size; Eastby is twice as far and needs a change.
    const split = world.destinations(west, world.routes().get(west.id), 1000);
    const to = (id: number) => split.find(([t]) => t === id)![2];
    expect(to(east.id) / to(mid.id)).toBeCloseTo(TRANSFER_APPEAL / 2, 1);
  });

  it("carries riders on two trains, a fare for each leg, getting off for good only in their town", () => {
    const { world, east, w, m, e, westLine, eastLine } = twoLines();
    w.waiting.push({ count: 20, since: world.time, to: east.id, via: m.id });
    let changed = 0;
    for (let t = 0; t < 600 && eastLine.stats.today.riders < 20; t += 0.25) {
      world.step(0.25);
      changed = Math.max(changed, m.waiting.filter((g) => g.to === east.id && g.via === null).reduce((s, g) => s + g.count, 0));
    }
    // They waited at Midby for the second train, bound for Eastby.
    expect(changed).toBeGreaterThan(0);
    // Westby–Midby is 15 tiles, Midby–Eastby 15: a fare for each leg.
    expect(westLine.stats.today.earned).toBeGreaterThanOrEqual(20 * fare(15));
    expect(eastLine.stats.today.earned).toBeGreaterThanOrEqual(20 * fare(15));
    expect(eastLine.stats.today.riders).toBeGreaterThanOrEqual(20);
    expect(e.arrived.riders).toBeGreaterThanOrEqual(20);
    // Changing at Midby isn't arriving there.
    expect(m.arrived.riders).toBe(0);
  });

  it("lets riders off at the next stop if their train stops calling where they were to change", () => {
    const { world, east, w, m, westLine } = twoLines();
    westLine.passengers.push({ count: 5, from: w.id, to: east.id, via: m.id });
    unwrap(world.setTimetable(westLine.id, [{ stationId: w.id, dwell: 0, departures: [] }]));
    run(world, 60);
    expect(westLine.passengers).toEqual([]);
    expect(w.waiting.some((g) => g.to === east.id && g.via === null)).toBe(true);
  });

  it("saves riders changing trains, and older saves go straight", () => {
    const { world, east, w, m, westLine } = twoLines();
    w.waiting.push({ count: 3, since: 0, to: east.id, via: m.id });
    westLine.passengers.push({ count: 4, from: w.id, to: east.id, via: m.id });
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data));
    expect(loaded.stations.get(w.id)!.waiting.at(-1)!.via).toBe(m.id);
    expect(loaded.trains.find((t) => t.id === westLine.id)!.passengers.at(-1)!.via).toBe(m.id);
    for (const s of data.stations) for (const g of s.waiting) delete g.via;
    for (const t of data.trains) for (const g of t.passengers) delete g.via;
    expect(unwrap(deserializeWorld(data)).stations.get(w.id)!.waiting.every((g) => g.via === null)).toBe(true);
  });
});

describe("changing trains with a walk across town", () => {
  /** Westby–Midby and Midby–Eastby on separate track, each with its own station in Midby. */
  function walkLines() {
    const world = new World(40, 20);
    const west = world.addTown("Westby", 4, 6, [world.index(4, 6)]);
    const mid = world.addTown("Midby", 19, 11, [world.index(19, 11)]);
    const east = world.addTown("Eastby", 34, 16, [world.index(34, 16)]);
    for (const town of [west, mid, east]) {
      for (const t of town.buildings) world.buildingLevel[t] = 4;
      town.residents = world.capacity(town);
    }
    unwrap(world.layTrack(World.trackPath(2, 9, 18, 9)));
    unwrap(world.layTrack(World.trackPath(20, 13, 37, 13)));
    const w = unwrap(world.placeStation(4, 9, "x"));
    const m1 = unwrap(world.placeStation(16, 9, "x"));
    const m2 = unwrap(world.placeStation(22, 13, "x"));
    const e = unwrap(world.placeStation(34, 13, "x"));
    world.money = 10_000_000;
    const westLine = unwrap(world.addTrain(w.id, 1));
    unwrap(world.setTimetable(westLine.id, [{ stationId: w.id, dwell: 0, departures: [] }, { stationId: m1.id, dwell: 0, departures: [] }]));
    const eastLine = unwrap(world.addTrain(e.id, 1));
    unwrap(world.setTimetable(eastLine.id, [{ stationId: e.id, dwell: 0, departures: [] }, { stationId: m2.id, dwell: 0, departures: [] }]));
    return { world, west, mid, east, w, m1, m2, e, westLine, eastLine };
  }

  it("route through a town where the two lines have different stations", () => {
    const { world, west, east, m1, m2 } = walkLines();
    expect(m1.townId).toBe(m2.townId);
    expect(world.routes().get(west.id)!.get(east.id)).toBe(m1.id);
    expect(world.routes().get(east.id)!.get(west.id)).toBe(m2.id);
  });

  it("get off at one station, walk to the other, and ride on, paying for each leg", () => {
    const { world, east, w, m1, m2, e, eastLine } = walkLines();
    w.waiting.push({ count: 15, since: world.time, to: east.id, via: m1.id });
    let walked = 0;
    for (let t = 0; t < 600 && e.arrived.riders < 15; t += 0.25) {
      world.step(0.25);
      walked = Math.max(walked, m2.waiting.filter((g) => g.to === east.id).reduce((s, g) => s + g.count, 0));
    }
    expect(walked).toBeGreaterThan(0);
    // Nobody is left at the first station waiting for a train that won't come.
    expect(m1.waiting.some((g) => g.to === east.id)).toBe(false);
    expect(eastLine.stats.today.riders).toBeGreaterThanOrEqual(15);
    expect(m1.arrived.riders).toBe(0);
  });
});
