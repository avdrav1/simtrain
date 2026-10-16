import { describe, expect, it } from "vitest";
import { N } from "../src/sim/dir";
import { FACTORY_MAX_LEVEL, FACTORY_OUTPUT, FACTORY_SHRINK_DAYS, nextFactoryLevel } from "../src/sim/industry";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** Steps the world to just after game time `until`. */
function runTo(world: World, until: number): void {
  while (world.time <= until) world.step(0.25);
}

/** A day's figures for nextFactoryLevel: made `made` t, of which `lost` t found no room. */
const day = (level: number, made: number, lost: number, lossDays = 0) => ({ level, madeToday: made, lostToday: lost, lossDays });

describe("factory levels", () => {
  it("grow one level a midnight toward the towns served, while little output is lost", () => {
    expect(nextFactoryLevel(day(1, 240, 0), 3)).toEqual({ level: 2, lossDays: 0 });
    expect(nextFactoryLevel(day(2, 480, 120), 3)).toEqual({ level: 3, lossDays: 0 });
    expect(nextFactoryLevel(day(3, 720, 0), 3)).toEqual({ level: 3, lossDays: 0 });
    expect(nextFactoryLevel(day(FACTORY_MAX_LEVEL, 960, 0), 9).level).toBe(FACTORY_MAX_LEVEL);
  });

  it("don't grow on a day that lost more than a quarter of its output, or made nothing", () => {
    expect(nextFactoryLevel(day(1, 240, 61), 3)).toEqual({ level: 1, lossDays: 1 });
    expect(nextFactoryLevel(day(1, 0, 0), 3)).toEqual({ level: 1, lossDays: 0 });
  });

  it("cut back a level a midnight when bigger than the towns served, never below 1", () => {
    expect(nextFactoryLevel(day(3, 720, 0), 1)).toEqual({ level: 2, lossDays: 0 });
    expect(nextFactoryLevel(day(1, 240, 0), 0)).toEqual({ level: 1, lossDays: 0 });
  });

  it("cut back after days in a row of lost output, and start counting again", () => {
    expect(nextFactoryLevel(day(2, 480, 400, FACTORY_SHRINK_DAYS - 2), 2)).toEqual({ level: 2, lossDays: FACTORY_SHRINK_DAYS - 1 });
    expect(nextFactoryLevel(day(2, 480, 400, FACTORY_SHRINK_DAYS - 1), 2)).toEqual({ level: 1, lossDays: 0 });
    expect(nextFactoryLevel(day(1, 240, 240, FACTORY_SHRINK_DAYS - 1), 2)).toEqual({ level: 1, lossDays: FACTORY_SHRINK_DAYS });
    // A good day breaks the run.
    expect(nextFactoryLevel(day(2, 480, 0, FACTORY_SHRINK_DAYS - 1), 2)).toEqual({ level: 2, lossDays: 0 });
  });
});

/**
 * A quarry by a freight station at x 10–12 on an east–west line on row 6, and two towns with a
 * freight station each further east. One freight train loads at the quarry and unloads in both.
 */
function quarryLine() {
  const world = new World(40, 12);
  const quarry = world.addFactory("quarry", "Hill Quarry", 10, 2);
  const east = world.addTown("Eastby", 26, 2, [world.index(26, 1)]);
  const far = world.addTown("Farley", 35, 2, [world.index(35, 1)]);
  unwrap(world.layTrack(World.trackPath(1, 6, 38, 6)));
  const pit = unwrap(world.placeStation(11, 6, "x", N));
  const eastYard = unwrap(world.placeStation(26, 6, "x", N));
  const farYard = unwrap(world.placeStation(35, 6, "x", N));
  const train = unwrap(world.addTrain(pit.id, 3, "freight"));
  unwrap(
    world.setTimetable(train.id, [
      { stationId: pit.id, dwell: 1, departures: [], freight: "load" },
      { stationId: eastYard.id, dwell: 1, departures: [], freight: "unload" },
      { stationId: farYard.id, dwell: 1, departures: [], freight: "unload" },
    ]),
  );
  return { world, quarry, east, far, pit, eastYard, farYard, train };
}

describe("a factory's customers", () => {
  it("are the towns its trains unload in after loading at its yard, and it grows to make more for them", () => {
    const { world, quarry, east, pit, eastYard, train } = quarryLine();
    expect(eastYard.townId).toBe(east.id);
    expect(world.factoryCustomers(quarry)).toEqual(["Eastby", "Farley"]);

    runTo(world, MINUTES_PER_DAY);
    expect(quarry.level).toBe(2);
    // Sold, so nothing loads from the yard while the hour's output lands, and it supplies no town.
    unwrap(world.removeTrain(train.id));
    const before = pit.stock.stone;
    runTo(world, MINUTES_PER_DAY + 60);
    expect(pit.stock.stone - before).toBe(2 * FACTORY_OUTPUT);

    // With no train taking its output to a town, it cuts back at the next midnight.
    expect(world.factoryCustomers(quarry)).toEqual([]);
    runTo(world, 2 * MINUTES_PER_DAY);
    expect(quarry.level).toBe(1);
  });

  it("keep their level in a save, and factories from older saves start at level 1", () => {
    const { world, quarry } = quarryLine();
    quarry.level = 3;
    quarry.lossDays = 2;
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data)).factories[0]!;
    expect(loaded.level).toBe(3);
    expect(loaded.lossDays).toBe(2);
    delete data.factories[0].level;
    delete data.factories[0].lossDays;
    expect(unwrap(deserializeWorld(data)).factories[0]!.level).toBe(1);
  });
});
