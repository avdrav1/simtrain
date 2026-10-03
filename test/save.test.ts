import { describe, expect, it } from "vitest";
import { E, N, S } from "../src/sim/dir";
import { SAVE_VERSION, deserializeWorld, serializeWorld } from "../src/sim/save";
import { generateTerrain } from "../src/sim/terrain";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/**
 * A busy little network on a goal map: two towns, a quarry, a line with two spurs, three passenger
 * stations, two freight stations on the line, a freight station off it serving Westby with materials
 * waiting, an exit off the south edge on a stretch of railway main line, and four trains
 * mid-journey, so a save carries money, goal progress, each train's last town, materials in yards
 * and aboard a freight train, a town growing, and the railway's own train off the map.
 */
function busyWorld(): World {
  const world = new World(30, 20);
  world.addTown("Westby", 2, 6, [world.index(2, 6), world.index(3, 6)]);
  world.addTown("Eastby", 27, 6, [world.index(27, 6)]);
  world.money = 5_000_000;
  world.goal = { deadlineDay: 3, startingFunds: 5_000_000, status: "playing", connected: [], endedAt: null };
  world.addFactory("Southby Quarry", 20, 13);
  unwrap(world.layTrack(World.trackPath(1, 10, 28, 10)));
  unwrap(world.layTrack(World.trackPath(14, 10, 14, 4)));
  unwrap(world.layTrack(World.trackPath(5, 10, 5, 17)));
  const south = unwrap(world.placeExit(5, 18, S, "South line"));
  const west = unwrap(world.placeStation(2, 10, "x"));
  const east = unwrap(world.placeStation(27, 10, "x"));
  const north = unwrap(world.placeStation(14, 3, "y"));
  const yard = unwrap(world.placeStation(21, 10, "x", N));
  yard.stock = 35;
  const mill = unwrap(world.placeStation(9, 10, "x", N));
  const westYard = unwrap(world.placeStation(4, 3, "x", N));
  westYard.stock = 40;
  const a = unwrap(world.addTrain(west.id, 2));
  const b = unwrap(world.addTrain(north.id, 3));
  unwrap(
    world.setTimetable(a.id, [
      { stationId: east.id, dwell: 2, departures: [] },
      { stationId: west.id, dwell: 1, departures: [7 * 60, 9 * 60] },
    ]),
  );
  unwrap(
    world.setTimetable(b.id, [
      { stationId: east.id, dwell: 3, departures: [] },
      { stationId: north.id, dwell: 3, departures: [] },
    ]),
  );
  const freight = unwrap(world.addTrain(yard.id, 2, "freight"));
  unwrap(
    world.setTimetable(freight.id, [
      { stationId: yard.id, dwell: 30, departures: [], freight: "load" },
      { stationId: mill.id, dwell: 2, departures: [], freight: "unload" },
    ]),
  );
  // The main line runs down column 5 from just below the junction on row 10 to the exit.
  for (let y = 11; y < 20; y++) world.mainLine.add(world.index(5, y));
  const depot = unwrap(world.placeStation(5, 14, "y", E, true));
  const railway = unwrap(
    world.addRailwayTrain(south.id, 1, "Main Line", [
      { stationId: south.id, dwell: 0, departures: [] },
      { stationId: depot.id, dwell: 2, departures: [], freight: "unload" },
    ]),
  );
  expect(railway.status).toBe("away");
  world.renameStation(north.id, "Hilltop");
  return world;
}

function reload(world: World): World {
  return unwrap(deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world)))));
}

describe("save and load", () => {
  it("a loaded game carries on exactly as the original would have", () => {
    const original = busyWorld();
    run(original, 37.25);
    const restored = reload(original);
    run(original, 600);
    run(restored, 600);
    expect(serializeWorld(restored)).toEqual(serializeWorld(original));
  });

  it("keeps handing out fresh ids after loading", () => {
    const original = busyWorld();
    const removed = original.trains[0]!.id;
    unwrap(original.removeTrain(removed));
    const restored = reload(original);
    const station = [...restored.stations.values()].find((s) => s.kind === "passenger")!;
    const train = unwrap(restored.addTrain(station.id, 1));
    expect(train.id).not.toBe(removed);
    expect(new Set(restored.trains.map((t) => t.id)).size).toBe(restored.trains.length);
  });

  it("round-trips generated terrain", () => {
    const world = new World(40, 40, generateTerrain(40, 40, 7));
    expect(reload(world).terrain).toEqual(world.terrain);
  });
});

describe("games saved when your trains could use the main line", () => {
  it("sell your trains standing on the main line and drop your stops there when loaded", () => {
    const world = busyWorld();
    const south = [...world.stations.values()].find((s) => s.exit !== null)!;
    const west = [...world.stations.values()].find((s) => s.name === "Westby")!;
    // Built the way older games allowed: a passenger train put on the depot's line, and the exit in another's timetable.
    world.mainLine.clear();
    const depot = [...world.stations.values()].find((s) => s.tiles.includes(world.index(5, 14)))!;
    world.stations.get(depot.id)!.kind = "passenger";
    const stray = unwrap(world.addTrain(depot.id, 1));
    const regular = world.trains.find((t) => !t.railway && t.kind === "passenger" && t.stops.some((s) => s.stationId === west.id))!;
    unwrap(world.setTimetable(regular.id, [...regular.stops, { stationId: south.id, dwell: 0, departures: [] }]));
    world.stations.get(depot.id)!.kind = "freight";
    for (let y = 11; y < 20; y++) world.mainLine.add(world.index(5, y));
    const money = world.money!;
    const loaded = reload(world);
    expect(loaded.trains.some((t) => t.id === stray.id)).toBe(false);
    expect(loaded.money).toBe(money + 30_000 + 20_000);
    const kept = loaded.trains.find((t) => t.id === regular.id)!;
    expect(kept.stops.some((s) => s.stationId === south.id)).toBe(false);
    expect(kept.stops.length).toBe(regular.stops.length - 1);
  });
});

describe("refusing bad saves", () => {
  const good = () => serializeWorld(busyWorld());

  it("rejects files that are not saves", () => {
    expect(deserializeWorld({ hello: "world" })).toEqual({ ok: false, reason: "This is not a SimTrain save file" });
    expect(deserializeWorld(undefined).ok).toBe(false);
  });

  it("names the version when it cannot read it", () => {
    const result = deserializeWorld({ ...good(), version: SAVE_VERSION + 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain(`version ${SAVE_VERSION + 1}`);
  });

  it("rejects track that does not join up with its neighbour", () => {
    const data = good();
    const i = data.track.split("").findIndex((c) => c !== "0");
    const track = data.track.slice(0, i) + "0" + data.track.slice(i + 1);
    const result = deserializeWorld({ ...data, track });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("track does not join up");
  });

  it("rejects a timetable naming a station that is not in the save", () => {
    const data = good();
    data.stations = data.stations.filter((s) => s.name !== "Hilltop");
    expect(deserializeWorld(data).ok).toBe(false);
  });
});
