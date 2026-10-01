import { describe, expect, it } from "vitest";
import { FACTORY_OUTPUT, STOCKPILE_CAPACITY } from "../src/sim/industry";
import { WAGON_CAPACITY } from "../src/sim/train";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/**
 * A quarry just north of an east–west line on row 6, a station beside it (tiles x 10–12) and one at
 * the far end (x 25–27), 15 tiles apart. The clock starts at 06:00, an hour before the first output.
 */
function freightLine() {
  const world = new World(30, 12);
  const quarry = world.addFactory("Hill Quarry", 10, 2);
  unwrap(world.layTrack(World.trackPath(1, 6, 28, 6)));
  const pit = unwrap(world.placeStation(11, 6, "x"));
  const depot = unwrap(world.placeStation(26, 6, "x"));
  return { world, quarry, pit, depot };
}

describe("factories", () => {
  it("fill the yard of the station collecting from them every hour, up to its capacity", () => {
    const { world, quarry, pit, depot } = freightLine();
    expect(pit.factoryId).toBe(quarry.id);
    expect(pit.name).toBe("Hill Quarry");
    expect(depot.factoryId).toBeNull();
    run(world, 59.75);
    expect(pit.stock).toBe(0);
    run(world, 0.25);
    expect(pit.stock).toBe(FACTORY_OUTPUT);
    run(world, 60 * 24);
    expect(pit.stock).toBe(STOCKPILE_CAPACITY);
    expect(depot.stock).toBe(0);
  });

  it("block track and platforms", () => {
    const { world } = freightLine();
    expect(world.checkTrack(World.trackPath(9, 3, 13, 3))).toBe("Cannot build over Hill Quarry");
    expect(world.placeStation(11, 2, "y").ok).toBe(false);
  });
});

describe("freight trains", () => {
  it("carry materials from the Load stop to the Unload stop, a train-load at a time", () => {
    const { world, pit, depot } = freightLine();
    pit.stock = 100;
    const train = unwrap(world.addTrain(pit.id, 3, "freight"));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: pit.id, dwell: 1, departures: [], freight: "load" },
        { stationId: depot.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    run(world, 5);
    expect(train.cargo).toBe(3 * WAGON_CAPACITY);
    expect(pit.stock).toBe(100 - 3 * WAGON_CAPACITY);
    run(world, 15);
    expect(train.cargo).toBe(0);
    expect(depot.stock).toBe(3 * WAGON_CAPACITY);
  });

  it("keep what does not fit in a full yard aboard", () => {
    const { world, pit, depot } = freightLine();
    pit.stock = 100;
    depot.stock = STOCKPILE_CAPACITY - 10;
    const train = unwrap(world.addTrain(pit.id, 3, "freight"));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: pit.id, dwell: 1, departures: [], freight: "load" },
        { stationId: depot.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    run(world, 20);
    expect(depot.stock).toBe(STOCKPILE_CAPACITY);
    expect(train.cargo).toBe(3 * WAGON_CAPACITY - 10);
  });

  it("go on loading what the factory makes while they stand at a Load stop", () => {
    const { world, pit, depot } = freightLine();
    const train = unwrap(world.addTrain(pit.id, 1, "freight"));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: pit.id, dwell: 90, departures: [], freight: "load" },
        { stationId: depot.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    run(world, 61);
    expect(train.status).toBe("dwelling");
    expect(train.cargo).toBe(FACTORY_OUTPUT);
    expect(pit.stock).toBe(0);
  });

  it("are the only trains that can be told to load or unload", () => {
    const { world, pit, depot } = freightLine();
    const train = unwrap(world.addTrain(pit.id, 1));
    const result = world.setTimetable(train.id, [{ stationId: depot.id, dwell: 1, departures: [], freight: "unload" }]);
    expect(result).toEqual({ ok: false, reason: "Only freight trains carry materials" });
    expect(train.stops).toEqual([]);
  });
});
