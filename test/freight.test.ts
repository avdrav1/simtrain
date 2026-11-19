import { describe, expect, it } from "vitest";
import { E, N, S, W } from "../src/sim/dir";
import { FACTORY_OUTPUT, OFF_MAP_MINUTES, STOCKPILE_CAPACITY } from "../src/sim/industry";
import { type Train, WAGON_CAPACITY } from "../src/sim/train";
import { INTERCHANGE_REACH, World } from "../src/sim/world";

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
  const quarry = world.addFactory("quarry", "Hill Quarry", 10, 2);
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
    expect(pit.stock.stone).toBe(0);
    run(world, 0.25);
    expect(pit.stock.stone).toBe(FACTORY_OUTPUT);
    run(world, 60 * 24);
    expect(pit.stock.stone).toBe(STOCKPILE_CAPACITY);
    expect(depot.stock.stone).toBe(0);
  });

  it("share each hour's output between the yards collecting from them, and fill the others when one is full", () => {
    const { world, quarry, pit } = freightLine();
    const second = unwrap(world.placeStation(15, 6, "x", N));
    expect(second.factoryId).toBe(quarry.id);
    run(world, 60);
    expect([pit.stock.stone, second.stock.stone]).toEqual([FACTORY_OUTPUT / 2, FACTORY_OUTPUT / 2]);
    pit.stock.stone = STOCKPILE_CAPACITY - 2;
    run(world, 60);
    expect([pit.stock.stone, second.stock.stone]).toEqual([STOCKPILE_CAPACITY, FACTORY_OUTPUT / 2 + FACTORY_OUTPUT - 2]);
    expect(quarry.lostToday).toBe(0);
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
    pit.stock.stone = 100;
    const train = unwrap(world.addTrain(pit.id, 3, "freight"));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: pit.id, dwell: 1, departures: [], freight: "load" },
        { stationId: depot.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    run(world, 5);
    expect(train.cargo).toBe(3 * WAGON_CAPACITY);
    expect(pit.stock.stone).toBe(100 - 3 * WAGON_CAPACITY);
    run(world, 15);
    expect(train.cargo).toBe(0);
    expect(depot.stock.stone).toBe(3 * WAGON_CAPACITY);
  });

  it("keep what does not fit in a full yard aboard", () => {
    const { world, pit, depot } = freightLine();
    pit.stock.stone = 100;
    depot.stock.stone = STOCKPILE_CAPACITY - 10;
    const train = unwrap(world.addTrain(pit.id, 3, "freight"));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: pit.id, dwell: 1, departures: [], freight: "load" },
        { stationId: depot.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    run(world, 20);
    expect(depot.stock.stone).toBe(STOCKPILE_CAPACITY);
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
    expect(pit.stock.stone).toBe(0);
  });

  it("are the only trains that can be told to load or unload", () => {
    const { world, halt } = freightLine();
    const train = unwrap(world.addTrain(halt.id, 1));
    const result = world.setTimetable(train.id, [{ stationId: halt.id, dwell: 1, departures: [], freight: "unload" }]);
    expect(result).toEqual({ ok: false, reason: "Only freight trains carry materials" });
    expect(train.stops).toEqual([{ stationId: halt.id, dwell: 1, departures: [], freight: "none" }]);
  });
});

describe("the line off the map", () => {
  /**
   * The railway's main line along row 6: an exit off the west edge, track east to x 20 and the
   * depot, a freight station on the line at x 17–19 with its yard to the north.
   */
  function mainLine() {
    const world = new World(30, 12);
    unwrap(world.layTrack(World.trackPath(2, 6, 20, 6)));
    const exit = unwrap(world.placeExit(1, 6, W, "West line"));
    for (let x = 0; x <= 20; x++) world.mainLine.add(world.index(x, 6));
    const yard = unwrap(world.placeStation(18, 6, "x", N, true));
    return { world, exit, yard };
  }

  function shuttle(world: World, exit: number, yard: number, name = "Main Line"): Train {
    return unwrap(
      world.addRailwayTrain(yard, 2, name, [
        { stationId: exit, dwell: 0, departures: [] },
        { stationId: yard, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
  }

  it("takes the railway's train off the map at an exit and brings it back full an hour later", () => {
    const { world, exit, yard } = mainLine();
    const train = shuttle(world, exit.id, yard.id);
    runUntil(world, () => train.status === "away");
    const leftAt = world.time;
    expect(exit.tiles.some((t) => world.trainOnTile(t))).toBe(false);
    runUntil(world, () => train.status !== "away");
    expect(world.time - leftAt).toBeCloseTo(OFF_MAP_MINUTES);
    expect(train.cargo).toBe(2 * WAGON_CAPACITY);
    runUntil(world, () => yard.stock.timber > 0);
    expect(yard.stock.timber).toBe(2 * WAGON_CAPACITY);
  });

  it("keeps a train off the map while another stands where it would come back", () => {
    const { world, exit, yard } = mainLine();
    const train = shuttle(world, exit.id, yard.id);
    runUntil(world, () => train.status === "away");
    const blocker = unwrap(world.addRailwayTrain(exit.id, 1, "Blocker", []));
    run(world, OFF_MAP_MINUTES * 2);
    expect(train.status).toBe("away");
    world.trains.splice(world.trains.indexOf(blocker), 1);
    run(world, 0.25);
    expect(train.status).not.toBe("away");
  });

  it("cannot be removed, and takes no Load or Unload", () => {
    const { world, exit, yard } = mainLine();
    expect(world.bulldoze(0, 6).ok).toBe(false);
    expect(world.stations.has(exit.id)).toBe(true);
    expect(world.addRailwayTrain(yard.id, 1, "Loader", [{ stationId: exit.id, dwell: 0, departures: [], freight: "load" }]).ok).toBe(false);
  });

  it("runs the railway's own train for free, and keeps it, its depot and the main line out of the player's hands", () => {
    const { world, exit, yard } = mainLine();
    world.money = 1_000_000;
    const train = shuttle(world, exit.id, yard.id);
    expect(world.money).toBe(1_000_000);
    expect(world.removeTrain(train.id).ok).toBe(false);
    expect(world.setTimetable(train.id, []).ok).toBe(false);
    expect(world.bulldoze(18, 6).ok).toBe(false);
    expect(world.bulldoze(10, 6).ok).toBe(false);
    runUntil(world, () => yard.stock.stone > 0, 4 * 60);
    expect(yard.stock.stone).toBe(2 * WAGON_CAPACITY);
  });
});

describe("the main line belongs to the railway", () => {
  /** The main line of the tests above, with a passenger halt north of it at x 10 and one south of it, track between. */
  function crossing() {
    const world = new World(30, 12);
    unwrap(world.layTrack(World.trackPath(2, 6, 20, 6)));
    const exit = unwrap(world.placeExit(1, 6, W, "West line"));
    for (let x = 0; x <= 20; x++) world.mainLine.add(world.index(x, 6));
    const depot = unwrap(world.placeStation(18, 6, "x", N, true));
    world.money = 1_000_000;
    return { world, exit, depot };
  }

  it("lets your track cross it straight across, and nothing else", () => {
    const { world } = crossing();
    const station = "The main line belongs to the railway: build your stations off it. Its depot supplies freight stations within 6 tiles";
    const track = "The main line belongs to the railway: your track can only cross it, straight across. Its depot supplies freight stations within 6 tiles";
    expect(world.checkStation(10, 6, "x")).toBe(station);
    expect(world.checkStation(10, 6, "y")).toBe(station);
    // Joining it, ending on it, or turning on it.
    expect(world.checkTrack(World.trackPath(10, 3, 10, 6))).toBe(track);
    expect(world.checkTrack(World.trackPath(10, 6, 10, 9))).toBe(track);
    expect(world.checkTrack([[10, 5], [10, 6], [11, 6]])).toBe(track);
    // Square across a straight piece is fine, and so is going over the same crossing again.
    unwrap(world.layTrack(World.trackPath(10, 2, 10, 10)));
    expect(world.track[world.index(10, 6)]).toBe(0b1111);
    expect(world.checkTrack(World.trackPath(10, 4, 10, 8))).toBeNull();
    // Not over a station on it.
    expect(world.checkTrack([[18, 8], [18, 7], [18, 6], [18, 5]])).toBe(track);
  });

  it("will not take your trains at the depot or the exits", () => {
    const { world, exit, depot } = crossing();
    unwrap(world.layTrack(World.trackPath(24, 2, 24, 10)));
    const yard = unwrap(world.placeStation(24, 3, "y", E));
    expect(world.checkTrain(depot.id, 1, "freight")).toBe(`${depot.name} belongs to the railway: your trains can't use the main line`);
    expect(world.checkTrain(exit.id, 1, "passenger")).toBe(`${exit.name} belongs to the railway: your trains can't use the main line`);
    const train = unwrap(world.addTrain(yard.id, 1, "freight"));
    expect(world.setTimetable(train.id, [{ stationId: depot.id, dwell: 1, departures: [], freight: "load" }]).ok).toBe(false);
    expect(world.setTimetable(train.id, [{ stationId: exit.id, dwell: 0, departures: [] }]).ok).toBe(false);
  });

  it("sends trains straight over a crossing, never along the main line", () => {
    const { world, exit, depot } = crossing();
    unwrap(world.layTrack(World.trackPath(10, 1, 10, 11)));
    const north = unwrap(world.placeStation(10, 2, "y"));
    const south = unwrap(world.placeStation(10, 10, "y"));
    const passenger = unwrap(world.addTrain(north.id, 2));
    unwrap(
      world.setTimetable(passenger.id, [
        { stationId: south.id, dwell: 0, departures: [] },
        { stationId: north.id, dwell: 0, departures: [] },
      ]),
    );
    const railway = unwrap(
      world.addRailwayTrain(depot.id, 2, "Main Line", [
        { stationId: exit.id, dwell: 0, departures: [] },
        { stationId: depot.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    const crossingTile = world.index(10, 6);
    let arrivedSouth = false;
    for (let t = 0; t < 6 * 60; t += 0.25) {
      world.step(0.25);
      for (const { tile } of passenger.path) expect(!world.mainLine.has(tile) || tile === crossingTile).toBe(true);
      if (railway.status !== "away") for (const { tile } of railway.path) expect(world.mainLine.has(tile)).toBe(true);
      if (passenger.status === "dwelling" && passenger.stopIndex === 0) arrivedSouth = true;
    }
    expect(arrivedSouth).toBe(true);
    expect(depot.stock.stone).toBeGreaterThan(0);
  });

  it("gives your train no route that would run along it", () => {
    const { world } = crossing();
    // Two halts joined only by the main line: the train cannot get from one to the other.
    unwrap(world.layTrack(World.trackPath(5, 2, 5, 5)));
    unwrap(world.layTrack(World.trackPath(14, 2, 14, 5)));
    const a = unwrap(world.placeStation(5, 3, "y"));
    const b = unwrap(world.placeStation(14, 3, "y"));
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 0, departures: [] }]));
    expect(train.status).toBe("noRoute");
  });
});

describe("the depot's interchange", () => {
  /** The main line along row 6 with the depot at x 17–19 (yard to the north), as above. */
  function depotLine() {
    const world = new World(30, 14);
    unwrap(world.layTrack(World.trackPath(2, 6, 20, 6)));
    const exit = unwrap(world.placeExit(1, 6, W, "West line"));
    for (let x = 0; x <= 20; x++) world.mainLine.add(world.index(x, 6));
    const depot = unwrap(world.placeStation(18, 6, "x", N, true));
    unwrap(world.renameStation(depot.id, "Main Line Depot"));
    return { world, exit, depot };
  }

  it("names a freight station beside the depot after it, and passes on what the railway unloads", () => {
    const { world, exit, depot } = depotLine();
    // Platform x 17–19 on row 9: three tiles south of the depot.
    const interchange = unwrap(world.placeStation(18, 9, "x", S));
    expect(interchange.name).toBe("Main Line Interchange");
    expect(world.interchangesOf(depot).map((s) => s.id)).toEqual([interchange.id]);
    // Past the depot's reach, a station isn't an interchange.
    const far = unwrap(world.placeStation(18, 6 + INTERCHANGE_REACH + 1, "x", N));
    expect(world.depotNear(far.tiles)).toBeUndefined();
    const train = unwrap(
      world.addRailwayTrain(depot.id, 2, "Main Line", [
        { stationId: exit.id, dwell: 0, departures: [] },
        { stationId: depot.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    runUntil(world, () => train.status === "away");
    runUntil(world, () => interchange.stock.stone > 0, 4 * 60);
    run(world, 2);
    expect(interchange.stock.stone).toBe(2 * WAGON_CAPACITY);
    expect(depot.stock.stone).toBe(0);
    expect(far.stock.stone).toBe(0);
  });

  it("shares the depot's materials between interchanges, and keeps them when there are none or no room", () => {
    const { world, depot } = depotLine();
    depot.stock.stone = 50;
    run(world, 0.25);
    expect(depot.stock.stone).toBe(50);
    const a = unwrap(world.placeStation(18, 9, "x", S));
    const b = unwrap(world.placeStation(15, 3, "x", N));
    run(world, 0.25);
    expect(depot.stock.stone).toBe(0);
    expect([a.stock.stone, b.stock.stone].sort()).toEqual([25, 25]);
    a.stock.stone = STOCKPILE_CAPACITY;
    b.stock.stone = STOCKPILE_CAPACITY - 5;
    depot.stock.stone = 30;
    run(world, 0.25);
    expect(b.stock.stone).toBe(STOCKPILE_CAPACITY);
    expect(depot.stock.stone).toBe(25);
  });
});

