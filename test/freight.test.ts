import { describe, expect, it } from "vitest";
import { N, W } from "../src/sim/dir";
import { FACTORY_OUTPUT, OFF_MAP_MINUTES, STOCKPILE_CAPACITY } from "../src/sim/industry";
import { type Train, WAGON_CAPACITY } from "../src/sim/train";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/** Steps until `done` holds, failing if it takes longer than `limit` game minutes. */
function runUntil(world: World, done: () => boolean, limit = 240): void {
  for (let t = 0; !done(); t += 0.25) {
    if (t > limit) throw new Error("condition not reached");
    world.step(0.25);
  }
}

/**
 * A quarry just north of an east–west line on row 6, a freight station beside it (tiles x 10–12,
 * yard to the north) and one at the far end (x 25–27), 15 tiles apart, plus a passenger halt at
 * x 4–6. The clock starts at 06:00, an hour before the first output.
 */
function freightLine() {
  const world = new World(30, 12);
  const quarry = world.addFactory("Hill Quarry", 10, 2);
  unwrap(world.layTrack(World.trackPath(1, 6, 28, 6)));
  const pit = unwrap(world.placeStation(11, 6, "x", N));
  const depot = unwrap(world.placeStation(26, 6, "x", N));
  const halt = unwrap(world.placeStation(5, 6, "x"));
  return { world, quarry, pit, depot, halt };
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
    const { world, halt } = freightLine();
    const train = unwrap(world.addTrain(halt.id, 1));
    const result = world.setTimetable(train.id, [{ stationId: halt.id, dwell: 1, departures: [], freight: "unload" }]);
    expect(result).toEqual({ ok: false, reason: "Only freight trains carry materials" });
    expect(train.stops).toEqual([]);
  });
});

describe("the line off the map", () => {
  /** An exit off the west edge of row 6, line east from it to a freight yard at x 17–19. */
  function mainLine() {
    const world = new World(30, 12);
    unwrap(world.layTrack(World.trackPath(2, 6, 20, 6)));
    const exit = unwrap(world.placeExit(1, 6, W, "West line"));
    const yard = unwrap(world.placeStation(18, 6, "x", N));
    return { world, exit, yard };
  }

  function shuttle(world: World, exit: number, yard: number): Train {
    const train = unwrap(world.addTrain(yard, 2, "freight"));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: exit, dwell: 0, departures: [] },
        { stationId: yard, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    return train;
  }

  it("takes a train off the map at an exit and brings it back full an hour later", () => {
    const { world, exit, yard } = mainLine();
    const train = shuttle(world, exit.id, yard.id);
    runUntil(world, () => train.status === "away");
    const leftAt = world.time;
    expect(exit.tiles.some((t) => world.trainOnTile(t))).toBe(false);
    runUntil(world, () => train.status !== "away");
    expect(world.time - leftAt).toBeCloseTo(OFF_MAP_MINUTES);
    expect(train.cargo).toBe(2 * WAGON_CAPACITY);
    runUntil(world, () => yard.stock > 0);
    expect(yard.stock).toBe(2 * WAGON_CAPACITY);
  });

  it("keeps a train off the map while another stands where it would come back", () => {
    const { world, exit, yard } = mainLine();
    const train = shuttle(world, exit.id, yard.id);
    runUntil(world, () => train.status === "away");
    const blocker = unwrap(world.addTrain(exit.id, 1));
    run(world, OFF_MAP_MINUTES * 2);
    expect(train.status).toBe("away");
    unwrap(world.removeTrain(blocker.id));
    run(world, 0.25);
    expect(train.status).not.toBe("away");
  });

  it("cannot be removed, and takes no Load or Unload", () => {
    const { world, exit } = mainLine();
    expect(world.bulldoze(0, 6).ok).toBe(false);
    expect(world.stations.has(exit.id)).toBe(true);
    const train = unwrap(world.addTrain(exit.id, 1, "freight"));
    expect(world.setTimetable(train.id, [{ stationId: exit.id, dwell: 0, departures: [], freight: "load" }]).ok).toBe(false);
  });

  it("trains stop only at their own kind of station; exits take both", () => {
    const { world, exit, yard } = mainLine();
    const halt = unwrap(world.placeStation(10, 6, "x"));
    expect(world.checkTrain(halt.id, 1, "freight")).toBe("Freight trains can only be placed at freight stations");
    expect(world.checkTrain(yard.id, 1, "passenger")).toBe("Passenger trains can only be placed at passenger stations");
    const passenger = unwrap(world.addTrain(halt.id, 1));
    const freight = unwrap(world.addTrain(yard.id, 1, "freight"));
    expect(world.setTimetable(passenger.id, [{ stationId: yard.id, dwell: 1, departures: [] }])).toEqual({
      ok: false,
      reason: `Passenger trains stop only at passenger stations; ${yard.name} is a freight station`,
    });
    expect(world.setTimetable(freight.id, [{ stationId: halt.id, dwell: 1, departures: [] }])).toEqual({
      ok: false,
      reason: `Freight trains stop only at freight stations; ${halt.name} is a passenger station`,
    });
    unwrap(
      world.setTimetable(passenger.id, [
        { stationId: exit.id, dwell: 0, departures: [] },
        { stationId: halt.id, dwell: 1, departures: [] },
      ]),
    );
    unwrap(
      world.setTimetable(freight.id, [
        { stationId: exit.id, dwell: 0, departures: [] },
        { stationId: yard.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
  });

  it("runs the railway's own train for free, and keeps it, its depot and the main line out of the player's hands", () => {
    const { world, exit, yard } = mainLine();
    for (let x = 0; x <= 20; x++) world.mainLine.add(world.index(x, 6));
    world.money = 1_000_000;
    const train = unwrap(
      world.addRailwayTrain(exit.id, 3, "Main Line", [
        { stationId: exit.id, dwell: 0, departures: [] },
        { stationId: yard.id, dwell: 10, departures: [], freight: "unload" },
      ]),
    );
    expect(world.money).toBe(1_000_000);
    expect(world.removeTrain(train.id).ok).toBe(false);
    expect(world.setTimetable(train.id, []).ok).toBe(false);
    expect(world.bulldoze(18, 6).ok).toBe(false);
    expect(world.bulldoze(10, 6).ok).toBe(false);
    runUntil(world, () => yard.stock > 0, 4 * 60);
    expect(yard.stock).toBe(3 * WAGON_CAPACITY);
  });
});
