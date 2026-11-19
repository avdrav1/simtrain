import { describe, expect, it } from "vitest";
import { N, opposite } from "../src/sim/dir";
import { buildReferenceNetwork, createScenario, DEFAULT_SCENARIO } from "../src/sim/scenario";
import type { Terrain } from "../src/sim/terrain";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { COSTS, DEPOT_TOWN_GAP, FACTORY_TOWN_GAP, World, yardSides } from "../src/sim/world";
import { distanceToFactory, MATERIAL_KINDS } from "../src/sim/industry";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/**
 * Three towns along row 10 of a flat map, a goal to connect them by the end of Day 2, and funds.
 * Each town has one house on its centre tile.
 */
function goalWorld(money = 10_000_000): World {
  const world = new World(60, 20);
  world.addTown("Ashford", 8, 6, [world.index(8, 6)]);
  world.addTown("Brookvale", 30, 6, [world.index(30, 6)]);
  world.addTown("Cedar Hill", 52, 6, [world.index(52, 6)]);
  world.money = money;
  world.goal = { deadlineDay: 2, startingFunds: money, status: "playing", connected: [], endedAt: null, bankrupt: false };
  return world;
}

describe("spending", () => {
  it("charges only for new connections, plus woods cleared for them", () => {
    const terrain: Terrain[] = Array.from({ length: 200 }, () => "grass");
    terrain[5] = "forest";
    const world = new World(20, 10, terrain);
    world.money = 1_000_000;
    unwrap(world.layTrack(World.trackPath(0, 0, 9, 0)));
    expect(world.money).toBe(1_000_000 - 9 * world.connectionPrice("track", world.defaultRail()) - world.price(COSTS.clearing));
    // Re-laying over existing track and extending by two tiles pays only for the extension.
    unwrap(world.layTrack(World.trackPath(0, 0, 11, 0)));
    expect(world.money).toBe(1_000_000 - 11 * world.connectionPrice("track", world.defaultRail()) - world.price(COSTS.clearing));
  });

  it("gives back half this year's price of each connection of the track bulldozed, but not the clearing", () => {
    const terrain: Terrain[] = Array.from({ length: 200 }, () => "grass");
    terrain[5] = "forest";
    terrain[7] = "water";
    const world = new World(20, 10, terrain);
    world.money = 1_000_000;
    unwrap(world.layTrack(World.trackPath(0, 0, 9, 0)));
    const track = world.connectionPrice("track", world.defaultRail()) * COSTS.trackRefund;
    const bridge = world.connectionPrice("bridge", world.defaultRail()) * COSTS.trackRefund;
    const cases: Array<[number, number]> = [
      // The cleared tile: two connections, nothing back for the woods.
      [5, 2 * track],
      // The bridge: two spans.
      [7, 2 * bridge],
      // The end of the line, beside a gap now: one connection.
      [0, track],
    ];
    for (const [x, back] of cases) {
      const before = world.money!;
      expect(unwrap(world.bulldoze(x, 0))).toBe("track");
      expect(world.money! - before).toBe(back);
    }
  });

  it("refuses anything you cannot afford and changes nothing", () => {
    const world = new World(20, 10);
    world.money = world.connectionPrice("track", world.defaultRail()) * 3;
    const result = world.layTrack(World.trackPath(0, 0, 4, 0));
    expect(result.ok).toBe(false);
    expect(world.money).toBe(world.connectionPrice("track", world.defaultRail()) * 3);
    expect([...world.track].every((m) => m === 0)).toBe(true);
    expect(world.placeStation(5, 5, "x").ok).toBe(false);
  });

  it("charges for stations and trains and refunds half a train when it is sold after the first half hour", () => {
    const world = new World(20, 10);
    world.money = 1_000_000;
    const station = unwrap(world.placeStation(5, 5, "x"));
    const train = unwrap(world.addTrain(station.id, 2));
    expect(world.money).toBe(1_000_000 - world.price(COSTS.station) - world.trainPrice(2));
    world.time += 31;
    unwrap(world.removeTrain(train.id));
    expect(world.money).toBe(1_000_000 - world.price(COSTS.station) - world.trainPrice(2) + world.trainResale(2));
    const before = world.money!;
    unwrap(world.placeStation(5, 8, "x", N));
    expect(world.money).toBe(before - world.price(COSTS.freightStation));
  });
});

describe("towns", () => {
  it("houses block track and platforms", () => {
    const world = goalWorld();
    expect(world.layTrack(World.trackPath(5, 6, 11, 6)).ok).toBe(false);
    expect(world.placeStation(8, 6, "y").ok).toBe(false);
  });

  it("a station near a town serves it and takes its name; one further out serves nothing", () => {
    const world = goalWorld();
    const near = unwrap(world.placeStation(8, 10, "x"));
    const second = unwrap(world.placeStation(4, 9, "y"));
    const far = unwrap(world.placeStation(19, 15, "x"));
    expect([near.name, near.townId]).toEqual(["Ashford", 1]);
    expect([second.name, second.townId]).toEqual(["Ashford 2", 1]);
    expect(far.townId).toBeNull();
  });
});

describe("the connect-the-towns goal", () => {
  /** Line along row 10 with stations at Ashford, a halt between towns, Brookvale and Cedar Hill. */
  function line(world: World) {
    unwrap(world.layTrack(World.trackPath(2, 10, 58, 10)));
    return {
      a: unwrap(world.placeStation(8, 10, "x")),
      halt: unwrap(world.placeStation(19, 10, "x")),
      b: unwrap(world.placeStation(30, 10, "x")),
      c: unwrap(world.placeStation(52, 10, "x")),
    };
  }

  it("connects two towns only when a train runs between them, not via a station outside any town", () => {
    const world = goalWorld();
    const { a, halt, b } = line(world);
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [{ stationId: halt.id, dwell: 1, departures: [] }]));
    run(world, 30);
    expect(world.goal!.connected).toEqual([]);
    unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 1, departures: [] }]));
    run(world, 30);
    expect(world.goal!.connected).toEqual([1, 2]);
    expect(world.goal!.status).toBe("playing");
  });

  it("counts a run already under way when the timetable is changed mid-run", () => {
    const world = goalWorld();
    const { a, b, c } = line(world);
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [a, b].map((s) => ({ stationId: s.id, dwell: 1, departures: [] }))));
    run(world, 5);
    expect(train.status).toBe("running");
    // Another stop, put first, and longer dwells: it carries on to Brookvale rather than turning back.
    unwrap(world.setTimetable(train.id, [c, a, b].map((s) => ({ stationId: s.id, dwell: 2, departures: [] }))));
    expect(train.stops[train.stopIndex]!.stationId).toBe(b.id);
    for (let t = 0; t < 60 && train.status !== "dwelling"; t += 0.25) world.step(0.25);
    expect(world.stationOf[train.path[0]!.tile]).toBe(b.id);
    expect(world.goal!.connected).toEqual([1, 2]);
  });

  it("is won the moment the last town is connected", () => {
    const world = goalWorld();
    const { a, b, c } = line(world);
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: b.id, dwell: 0, departures: [] },
        { stationId: c.id, dwell: 0, departures: [] },
      ]),
    );
    run(world, 120);
    expect(world.goal!.status).toBe("won");
    expect(world.goal!.endedAt).toBeLessThan(world.time);
    expect(world.goal!.endedAt).toBeGreaterThan(6 * 60);
  });

  it("is lost at the end of the deadline day, and later arrivals no longer count", () => {
    const world = goalWorld();
    const { a, b } = line(world);
    world.time = 2 * MINUTES_PER_DAY - 1;
    run(world, 1);
    expect(world.goal!.status).toBe("lost");
    expect(world.goal!.endedAt).toBe(2 * MINUTES_PER_DAY);
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 1, departures: [] }]));
    run(world, 60);
    expect(world.goal!.connected).toEqual([]);
  });
});

describe("counted goals", () => {
  it("count riders as they get off in the town they were going to, and are won at the target", () => {
    const world = goalWorld();
    world.goal!.quota = { kind: "riders", target: 30, done: 0 };
    unwrap(world.layTrack(World.trackPath(2, 10, 58, 10)));
    const a = unwrap(world.placeStation(8, 10, "x"));
    const b = unwrap(world.placeStation(30, 10, "x"));
    const c = unwrap(world.placeStation(52, 10, "x"));
    const train = unwrap(world.addTrain(a.id, 3));
    // Twenty for Brookvale, and twenty for Cedar Hill changing at Brookvale onto a train that never comes.
    train.passengers.push({ count: 20, from: a.id, to: 2, via: null }, { count: 20, from: a.id, to: 3, via: b.id });
    // One stop only, so nobody boards: just the riders above get off.
    unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 1, departures: [] }]));
    run(world, 120);
    // Only those who reached their own town count; changing trains isn't arriving.
    expect(world.goal!.quota!.done).toBe(20);
    expect(world.goal!.status).toBe("playing");
    // Linking towns counts for nothing on a counted goal.
    expect(world.goal!.connected).toEqual([]);
    train.passengers.push({ count: 15, from: b.id, to: 3, via: null });
    unwrap(world.setTimetable(train.id, [{ stationId: c.id, dwell: 1, departures: [] }]));
    run(world, 240);
    expect(world.goal!.quota!.done).toBe(35);
    expect(world.goal!.status).toBe("won");
  });

  it("count timber and stone unloaded at a town's freight station, not coal, and not at a factory", () => {
    const world = goalWorld();
    world.goal!.quota = { kind: "materials", target: 1000, done: 0 };
    unwrap(world.layTrack(World.trackPath(2, 10, 58, 10)));
    const town = unwrap(world.placeStation(30, 10, "x", 2));
    const away = unwrap(world.placeStation(45, 10, "x", 2));
    const unload = (station: typeof town, cargo: "timber" | "coal") => {
      const train = unwrap(world.addTrain(station.id, 1, "freight"));
      train.cargo = 20;
      train.cargoKind = cargo;
      unwrap(world.setTimetable(train.id, [{ stationId: station.id, dwell: 1, departures: [], freight: "unload" }]));
      run(world, 30);
      unwrap(world.removeTrain(train.id));
    };
    expect(town.townId).toBe(2);
    expect(away.townId).toBeNull();
    unload(town, "timber");
    expect(world.goal!.quota!.done).toBe(20);
    unload(town, "coal");
    unload(away, "timber");
    expect(world.goal!.quota!.done).toBe(20);
  });
});

describe("generated scenarios", () => {
  it.each([1, 2, 3, 5, 10, 42, 1985])("seed %i can be won with the money and time the player is given", (seed) => {
    const world = createScenario(seed);
    expect(world.towns).toHaveLength(DEFAULT_SCENARIO.towns);
    expect(new Set(world.towns.map((t) => t.name)).size).toBe(world.towns.length);
    expect(world.factories.filter((f) => MATERIAL_KINDS.includes(f.kind))).toHaveLength(DEFAULT_SCENARIO.factories);
    const funds = world.money!;
    unwrap(buildReferenceNetwork(world));
    // Even with the reference network built, a freight station can still go where it collects from each factory.
    for (const factory of world.factories) {
      const sites = [];
      for (let y = factory.y - 4; y <= factory.y + 5; y++) {
        for (let x = factory.x - 4; x <= factory.x + 5; x++) {
          for (const axis of ["x", "y"] as const) {
            const tiles = world.stationTiles(x, y, axis);
            if (!tiles || world.factoryNear(tiles)?.id !== factory.id) continue;
            for (const d of yardSides(axis)) if (world.checkStation(x, y, axis, d) === null) sites.push(tiles);
          }
        }
      }
      expect(sites.length).toBeGreaterThan(0);
    }
    // Money is tight: the reference network costs most of it, then pays its way to the deadline.
    expect(world.money!).toBeGreaterThan(0);
    expect(world.money!).toBeLessThan(funds * 0.25);
    while (world.time < DEFAULT_SCENARIO.deadlineDay * MINUTES_PER_DAY) world.step(0.25);
    expect(world.goal!.status).toBe("won");
    expect(world.goal!.endedAt!).toBeLessThan(DEFAULT_SCENARIO.deadlineDay * MINUTES_PER_DAY);
    expect(world.money!).toBeGreaterThanOrEqual(0);
    // The main line runs between exits on opposite edges, which are the railway's alone.
    const exits = [...world.stations.values()].filter((s) => s.exit !== null);
    expect(exits).toHaveLength(2);
    expect(exits[1]!.exit).toBe(opposite(exits[0]!.exit!));
    expect(world.checkTrain(exits[0]!.id, 1, "passenger")).not.toBeNull();
    // The railway's Main Line train delivers to a depot on the main line within the first day.
    const railway = world.trains.find((t) => t.railway)!;
    const depot = world.stations.get(railway.stops.find((s) => s.freight === "unload")!.stationId)!;
    expect(depot.exit).toBeNull();
    expect(depot.kind).toBe("freight");
    expect(depot.yard).toHaveLength(3);
    expect(depot.tiles.every((t) => world.mainLine.has(t))).toBe(true);
    // Towns stand well clear of where stations take from the depot or a factory.
    for (const town of world.towns) {
      for (const t of depot.tiles) {
        expect(Math.max(Math.abs((t % world.width) - town.x), Math.abs(Math.floor(t / world.width) - town.y))).toBeGreaterThanOrEqual(DEPOT_TOWN_GAP);
      }
      for (const f of world.factories) expect(distanceToFactory(f.x, f.y, town.x, town.y)).toBeGreaterThanOrEqual(FACTORY_TOWN_GAP);
    }
    // There is room beside it for an interchange of the player's.
    let interchange = false;
    for (const t of depot.tiles) {
      for (let oy = -4; oy <= 4 && !interchange; oy++) {
        for (let ox = -4; ox <= 4 && !interchange; ox++) {
          const [x, y] = [(t % world.width) + ox, Math.floor(t / world.width) + oy];
          for (const axis of ["x", "y"] as const) {
            const tiles = world.stationTiles(x, y, axis);
            if (!tiles || world.depotNear(tiles)?.id !== depot.id) continue;
            if (yardSides(axis).some((d) => world.checkStation(x, y, axis, d) === null)) interchange = true;
          }
        }
      }
    }
    expect(interchange).toBe(true);
    for (let t = 0; t < MINUTES_PER_DAY && depot.stock.timber + depot.stock.stone === 0; t += 0.25) world.step(0.25);
    expect(depot.stock.timber + depot.stock.stone).toBeGreaterThan(0);
  });

  it("is the same map for the same seed", () => {
    const a = createScenario(77);
    const b = createScenario(77);
    expect(b.terrain).toEqual(a.terrain);
    expect(b.towns).toEqual(a.towns);
    expect(b.factories).toEqual(a.factories);
    expect(b.money).toBe(a.money);
  });
});
