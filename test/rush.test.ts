import { describe, expect, it } from "vitest";
import { COMMUTE_BACK, COMMUTE_OUT, RIDERS_PER_PERSON_HOUR, commuteRiders, fare, isRushHour, leisureFactor } from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { type Town, World } from "../src/sim/world";
import { daylight, skyTint } from "../src/render/daylight";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/** Three towns on row 6, 15 tiles apart, each with a passenger station on one line along row 10. */
function threeTowns() {
  const world = new World(40, 16);
  const west = world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  const mid = world.addTown("Midby", 19, 6, [world.index(19, 6)]);
  const east = world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const w = unwrap(world.placeStation(4, 10, "x"));
  const m = unwrap(world.placeStation(19, 10, "x"));
  const e = unwrap(world.placeStation(34, 10, "x"));
  world.money = 10_000_000;
  return { world, west, mid, east, w, m, e };
}

/** Puts `storeys` storeys on each of a town's buildings, and fills them. */
function grow(world: World, town: Town, storeys: number): void {
  for (const t of town.buildings) world.buildingLevel[t] = storeys;
  town.residents = world.capacity(town);
}

describe("rush hours", () => {
  it("are when commuters ride: every one of a day's flow sets out in its window, none outside it", () => {
    for (let count = 1; count <= 50; count++) {
      for (const table of [COMMUTE_OUT, COMMUTE_BACK]) {
        const hours = Array.from({ length: 24 }, (_, h) => commuteRiders(count, h, table));
        expect(hours.reduce((a, b) => a + b, 0)).toBe(count);
        hours.forEach((n, h) => {
          expect(n).toBeGreaterThanOrEqual(0);
          if (table[h] === undefined) expect(n).toBe(0);
        });
      }
    }
    expect([isRushHour(7 * 60), isRushHour(8 * 60 + 30), isRushHour(17 * 60), isRushHour(12 * 60), isRushHour(2 * 60)]).toEqual([true, true, true, false, false]);
  });

  it("leave other trips steady through the day and halve them overnight", () => {
    expect([leisureFactor(8 * 60 + 30), leisureFactor(12 * 60), leisureFactor(2 * 60), leisureFactor(22 * 60)]).toEqual([1, 1, 0.5, 0.5]);
    let people = 0;
    const riders = (hour: number) => {
      const { world, west, w } = threeTowns();
      grow(world, west, 20);
      world.time = (hour + 1) * 60 - 0.25;
      run(world, 0.25);
      people = world.population(west);
      return world.waitingAt(w);
    };
    const midday = riders(12);
    expect(midday).toBe(Math.ceil(people * RIDERS_PER_PERSON_HOUR));
    // With no line, nobody commutes: the rush hour is like any other.
    expect(riders(8)).toBe(midday);
    expect(riders(2)).toBe(Math.ceil(people * RIDERS_PER_PERSON_HOUR * 0.5));
  });
});

describe("destinations", () => {
  it("go to the towns trains link, more to bigger and nearer ones; none to a town no train reaches", () => {
    const { world, west, mid, east, w, m, e } = threeTowns();
    const far = world.addTown("Farby", 30, 2, [world.index(30, 2)]);
    unwrap(world.layTrack(World.trackPath(26, 1, 36, 1)));
    unwrap(world.placeStation(30, 1, "x"));
    grow(world, west, 20);
    const train = unwrap(world.addTrain(w.id, 1));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: w.id, dwell: 0, departures: [] },
        { stationId: m.id, dwell: 0, departures: [] },
        { stationId: e.id, dwell: 0, departures: [] },
        { stationId: m.id, dwell: 0, departures: [] },
      ]),
    );
    const links = world.links().get(west.id)!;
    expect([...links].sort()).toEqual([mid.id, east.id].sort());
    const reach = world.routes().get(west.id)!;
    const split = new Map(world.destinations(west, reach, 30).map(([to, , n]) => [to, n]));
    expect((split.get(mid.id) ?? 0) + (split.get(east.id) ?? 0)).toBe(30);
    // Same size, Midby is half as far.
    expect(split.get(mid.id)!).toBeGreaterThan(split.get(east.id)!);
    // Bigger draws more.
    grow(world, east, 4);
    const bigger = new Map(world.destinations(west, reach, 30).map(([to, , n]) => [to, n]));
    expect(bigger.get(east.id)!).toBeGreaterThan(split.get(east.id)!);
    expect(split.has(far.id)).toBe(false);
    // With no train calling, riders take any train.
    expect(world.destinations(far, world.routes().get(far.id), 5)).toEqual([[null, null, 5]]);
  });

  it("board only a train going on to their town, and aren't counted as left behind by one going elsewhere", () => {
    const { world, west, east, w, m, e } = threeTowns();
    const train = unwrap(world.addTrain(m.id, 1));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: m.id, dwell: 1, departures: [] },
        { stationId: e.id, dwell: 1, departures: [] },
        { stationId: m.id, dwell: 1, departures: [] },
        { stationId: w.id, dwell: 1, departures: [] },
      ]),
    );
    m.waiting.push({ count: 15, since: world.time, to: west.id, via: null }, { count: 50, since: world.time, to: east.id, via: null });
    run(world, 0.5);
    expect(world.ridersAboard(train)).toBe(40);
    expect(train.passengers).toEqual([{ count: 40, from: m.id, to: east.id, via: null }]);
    expect(m.waiting).toEqual([
      { count: 15, since: world.time - 0.5, to: west.id, via: null },
      { count: 10, since: world.time - 0.5, to: east.id, via: null },
    ]);
    run(world, 1);
    expect(train.status).not.toBe("dwelling");
    expect(train.stats.today.leftBehind).toBe(10);
  });

  it("ride past other towns to their own, and pay the fare from where they boarded", () => {
    const { world, east, w, m, e } = threeTowns();
    const train = unwrap(world.addTrain(w.id, 1));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: w.id, dwell: 1, departures: [] },
        { stationId: m.id, dwell: 1, departures: [] },
        { stationId: e.id, dwell: 1, departures: [] },
      ]),
    );
    w.waiting.push({ count: 12, since: world.time, to: east.id, via: null });
    run(world, 0.5);
    expect(world.ridersAboard(train)).toBe(12);
    let passedMid = false;
    for (let t = 0; t < 240 && world.ridersAboard(train) > 0; t += 0.25) {
      world.step(0.25);
      if (train.status === "dwelling" && train.stops[train.stopIndex]!.stationId === m.id) passedMid = true;
    }
    expect(passedMid).toBe(true);
    expect(world.ridersAboard(train)).toBe(0);
    expect(world.ledger.today.fares).toBe(12 * fare(30));
  });

  it("are saved, and riders from older saves take any train", () => {
    const { world, east, w } = threeTowns();
    const train = unwrap(world.addTrain(w.id, 1));
    w.waiting.push({ count: 7, since: world.time, to: east.id, via: null });
    train.passengers.push({ count: 3, from: w.id, to: east.id, via: null });
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data));
    expect(loaded.stations.get(w.id)!.waiting).toEqual([{ count: 7, since: world.time, to: east.id, via: null }]);
    expect(loaded.trains[0]!.passengers).toEqual([{ count: 3, from: w.id, to: east.id, via: null }]);
    for (const s of data.stations) for (const g of s.waiting) delete g.to;
    for (const t of data.trains) for (const g of t.passengers) delete g.to;
    const old = unwrap(deserializeWorld(data));
    expect(old.stations.get(w.id)!.waiting[0]!.to).toBeNull();
    expect(old.trains[0]!.passengers[0]!.to).toBeNull();
  });
});

describe("day and night", () => {
  it("is light by day, dark at night, and fades smoothly through dusk and dawn", () => {
    expect(daylight(12 * 60)).toBe(1);
    expect(daylight(60)).toBe(0);
    expect(daylight(23 * 60)).toBe(0);
    let last = 1;
    for (let m = 17 * 60; m <= 21 * 60; m += 5) {
      expect(daylight(m)).toBeLessThanOrEqual(last);
      expect(last - daylight(m)).toBeLessThan(0.05);
      last = daylight(m);
    }
    last = 0;
    for (let m = 5 * 60; m <= 7 * 60; m += 5) {
      expect(daylight(m)).toBeGreaterThanOrEqual(last);
      last = daylight(m);
    }
    expect(skyTint(1)).toBe(0xffffff);
    expect(skyTint(0)).toBeLessThan(0x808080);
  });
});
