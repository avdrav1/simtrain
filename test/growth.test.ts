import { describe, expect, it } from "vitest";
import { E, N, S, W } from "../src/sim/dir";
import { DISTRICT_RADIUS, MASONRY_MAX_LEVEL, heightLimit, townReach } from "../src/sim/growth";
import { STOCKPILE_CAPACITY, emptyStock } from "../src/sim/industry";
import { SHOWCASE_FUNDS, createShowcase } from "../src/sim/scenario";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/** Hillby, one house on its centre (10, 10), and a freight station 4 tiles south serving it. The clock starts at 06:00. */
function hillby() {
  const world = new World(30, 20);
  const town = world.addTown("Hillby", 10, 10, [world.index(10, 10)]);
  const goods = unwrap(world.placeStation(10, 14, "x", S));
  return { world, town, goods };
}

describe("town growth", () => {
  it("builds nothing without materials", () => {
    const { world, town, goods } = hillby();
    expect(goods.townId).toBe(town.id);
    run(world, 120);
    expect(town.buildings).toEqual([world.index(10, 10)]);
    expect(world.buildingLevel[world.index(10, 10)]).toBe(1);
    expect(world.buildingsVersion).toBe(0);
  });

  it("spends delivered materials one job every 30 minutes without passenger service, filling in next to the centre first", () => {
    const { world, town, goods } = hillby();
    goods.stock = { ...emptyStock(), timber: 30, stone: 0 };
    run(world, 30);
    const beside = (t: number) => Math.max(Math.abs((t % world.width) - 10), Math.abs(Math.floor(t / world.width) - 10)) === 1;
    expect(town.buildings).toHaveLength(2);
    expect(beside(town.buildings[1]!)).toBe(true);
    expect(goods.stock.timber).toBe(20);
    run(world, 30);
    expect(town.buildings).toHaveLength(3);
    expect(beside(town.buildings[2]!)).toBe(true);
    expect(goods.stock.timber).toBe(10);
    run(world, 30);
    expect(goods.stock.timber).toBe(0);
    run(world, 120);
    expect(town.buildings).toHaveLength(4);
  });

  it("keeps buildings within the town's outline and height limits, tallest in the middle", () => {
    const { world, town, goods } = hillby();
    for (let hour = 0; hour < 96; hour++) {
      goods.stock = { ...emptyStock(), timber: STOCKPILE_CAPACITY, stone: STOCKPILE_CAPACITY };
      run(world, 60);
    }
    for (const tile of town.buildings) {
      const reach = townReach(town, tile % world.width, Math.floor(tile / world.width));
      expect(reach).toBeLessThanOrEqual(1);
      expect(world.buildingLevel[tile]).toBeLessThanOrEqual(heightLimit(town, tile, reach));
      expect(world.track[tile]).toBe(0);
      expect(world.stationOf[tile]).toBe(-1);
      expect(world.yardOf[tile]).toBe(-1);
    }
    expect(world.buildingLevel[world.index(town.x, town.y)]).toBe(MASONRY_MAX_LEVEL);
  });
});

describe("station districts", () => {
  /**
   * Platby, one house at (20, 15) on a 40×30 map, with a freight station serving it, and (with
   * `passenger`) a passenger station 4 tiles out on the side where the town's outline ends soonest,
   * so there is open land past the outline within 3 tiles of the platform. The freight station is on
   * the opposite side.
   */
  function platby(passenger: boolean) {
    const world = new World(40, 30);
    const town = world.addTown("Platby", 20, 15, [world.index(20, 15)]);
    const sides = [
      { dx: 4, dy: 0, axis: "y" as const, back: W },
      { dx: -4, dy: 0, axis: "y" as const, back: E },
      { dx: 0, dy: 4, axis: "x" as const, back: N },
      { dx: 0, dy: -4, axis: "x" as const, back: S },
    ];
    // Tiles past the outline within 3 of the platform's middle and ends, for each side.
    const beyond = (s: (typeof sides)[number]) => {
      let n = 0;
      for (let y = 0; y < 30; y++) {
        for (let x = 0; x < 40; x++) {
          const near = [-1, 0, 1].some((k) => Math.hypot(x - (20 + s.dx + (s.axis === "x" ? k : 0)), y - (15 + s.dy + (s.axis === "y" ? k : 0))) <= 3);
          if (near && townReach(town, x, y) > 1) n++;
        }
      }
      return n;
    };
    const side = sides.reduce((a, b) => (beyond(b) > beyond(a) ? b : a));
    expect(beyond(side)).toBeGreaterThan(0);
    const goods = unwrap(world.placeStation(20 - side.dx, 15 - side.dy, side.axis, side.back));
    expect(goods.townId).toBe(town.id);
    const station = passenger ? unwrap(world.placeStation(20 + side.dx, 15 + side.dy, side.axis)) : null;
    if (station) expect(station.townId).toBe(town.id);
    // Three days of plenty, kept well served so it builds at full pace.
    for (let hour = 0; hour < 72; hour++) {
      goods.stock = { ...emptyStock(), timber: STOCKPILE_CAPACITY, stone: STOCKPILE_CAPACITY };
      if (station) town.rating = 0.9;
      run(world, 60);
    }
    const platform = (station?.tiles ?? []).map((t) => [t % world.width, Math.floor(t / world.width)] as const);
    const toPlatform = (t: number) => Math.min(...platform.map(([px, py]) => Math.hypot((t % world.width) - px, Math.floor(t / world.width) - py)));
    const reachOf = (t: number) => townReach(town, t % world.width, Math.floor(t / world.width));
    return { world, town, toPlatform, reachOf };
  }

  it("let a town build past its outline round its passenger platforms, tallest beside them", () => {
    const { world, town, toPlatform, reachOf } = platby(true);
    const outside = town.buildings.filter((t) => reachOf(t) > 1);
    expect(outside.length).toBeGreaterThan(0);
    for (const t of outside) expect(toPlatform(t)).toBeLessThanOrEqual(DISTRICT_RADIUS);
    const beside = town.buildings.filter((t) => toPlatform(t) <= 1.5);
    expect(beside.some((t) => world.buildingLevel[t] === MASONRY_MAX_LEVEL || world.buildingLevel[t]! > heightLimit(town, t, reachOf(t)))).toBe(true);
  });

  it("leave a town with no passenger station inside its outline", () => {
    const { town, reachOf } = platby(false);
    expect(town.buildings.length).toBeGreaterThan(10);
    expect(town.buildings.filter((t) => reachOf(t) > 1)).toEqual([]);
  });
});

describe("showcase maps", () => {
  // 298_190 once laid its passenger line across the main line twice, and the train turned onto it.
  it.each([1, 298_190])("seed %i joins every town, and every train keeps moving while the towns grow", (seed) => {
    const { world, unserved } = createShowcase(seed);
    expect(unserved).toEqual([]);
    expect(world.money).toBe(SHOWCASE_FUNDS);
    expect(world.goal).toBeNull();
    const before = world.towns.map((t) => t.buildings.length);
    const blockedSince = new Map<number, number>();
    for (let i = 0; i < 36 * 60 * 4; i++) {
      world.step(0.25);
      for (const train of world.trains) {
        if (train.status !== "blocked") blockedSince.delete(train.id);
        else if (!blockedSince.has(train.id)) blockedSince.set(train.id, world.time);
        else expect(world.time - blockedSince.get(train.id)!).toBeLessThan(120);
      }
    }
    world.towns.forEach((town, i) => expect(town.buildings.length).toBeGreaterThan(before[i]!));
  });
});

describe("showcase freight", () => {
  it.each([1, 2, 9, 298_190])("seed %i brings materials from the factories and the depot's interchange, on track a player could lay", (seed) => {
    const { world, unserved } = createShowcase(seed);
    expect(unserved).toEqual([]);
    // No lines off the map but the main line's two ends.
    expect([...world.stations.values()].filter((s) => s.kind === "exit")).toHaveLength(2);
    const depot = world.trains.find((t) => t.railway)!.stops.find((s) => s.freight === "unload")!.stationId;
    const freight = world.trains.filter((t) => !t.railway && t.kind === "freight");
    expect(freight.length).toBeGreaterThan(0);
    for (const train of freight) {
      for (const stop of train.stops) {
        const station = world.stations.get(stop.stationId)!;
        expect(station.id).not.toBe(depot);
        // Loads at a factory's station (a steel works' too) or the depot's interchange; unloads at a
        // town's, at a steel works' (its coal and ore), or at an interchange (its metal).
        if (stop.freight === "load") expect(station.factoryId !== null || world.depotNear(station.tiles) !== undefined).toBe(true);
        else expect([stop.freight, station.townId !== null || world.worksOf(station) !== undefined || world.isInterchange(station)]).toEqual(["unload", true]);
      }
    }
    // The depot's interchange is one of the sources, and its train waits for a delivery each time.
    const interchange = freight.find((t) => t.stops.some((s) => s.freight === "load" && world.depotNear(world.stations.get(s.stationId)!.tiles)));
    expect(interchange).toBeDefined();
    for (const stop of interchange!.stops) if (stop.freight === "load") expect(stop.dwell).toBeGreaterThan(60);
    // Every town is on some freight train's round.
    const fed = new Set(freight.flatMap((t) => t.stops.map((s) => world.stations.get(s.stationId)!.townId)));
    for (const town of world.towns) expect(fed.has(town.id)).toBe(true);
  });

  it("runs coal or ore to a steel works on seed 1", () => {
    const { world } = createShowcase(1);
    const toWorks = world.trains.filter((t) => !t.railway && t.stops.some((s) => s.freight === "unload" && world.worksOf(world.stations.get(s.stationId)!)));
    expect(toWorks.length).toBeGreaterThan(0);
  });
});

describe("developed showcase maps", () => {
  it("starts from the same lines, with every town grown and one of them a city", () => {
    const plain = createShowcase(1);
    const { world, unserved } = createShowcase(1, undefined, true);
    expect(unserved).toEqual([]);
    expect(world.trains.length).toBe(plain.world.trains.length);
    expect([...world.track]).toEqual([...plain.world.track]);
    // Every building job adds a house or a storey, so the storeys a town gained count its jobs.
    const storeys = (w: typeof world, i: number) => w.towns[i]!.buildings.reduce((sum, b) => sum + w.buildingLevel[b]!, 0);
    world.towns.forEach((_, i) => expect(storeys(world, i)).toBeGreaterThanOrEqual(storeys(plain.world, i) + 40));
    const tall = (town: (typeof world.towns)[number]) => town.buildings.filter((b) => world.buildingLevel[b]! >= 3).length;
    expect(Math.max(...world.towns.map(tall))).toBeGreaterThanOrEqual(15);
    // Grown round the lines, never over them.
    for (const town of world.towns) {
      for (const tile of town.buildings) {
        expect(world.track[tile]).toBe(0);
        expect(world.stationOf[tile]).toBe(-1);
        expect(world.yardOf[tile]).toBe(-1);
      }
    }
  });

  it("is the same map every time for a seed", () => {
    const a = createShowcase(7, undefined, true).world;
    const b = createShowcase(7, undefined, true).world;
    expect([...a.buildingLevel]).toEqual([...b.buildingLevel]);
  });

  it("keeps every train moving among the grown towns", () => {
    const { world } = createShowcase(1, undefined, true);
    const blockedSince = new Map<number, number>();
    for (let i = 0; i < 12 * 60 * 4; i++) {
      world.step(0.25);
      for (const train of world.trains) {
        if (train.status !== "blocked") blockedSince.delete(train.id);
        else if (!blockedSince.has(train.id)) blockedSince.set(train.id, world.time);
        else expect(world.time - blockedSince.get(train.id)!).toBeLessThan(120);
      }
      expect(world.trains.every((t) => t.status !== "noRoute")).toBe(true);
    }
  });
});

describe("showcase money", () => {
  it("starts with the funds asked for, or with free building and no money when asked for none", () => {
    expect(createShowcase(5, undefined, false, 250_000).world.money).toBe(250_000);
    const free = createShowcase(5, undefined, false, null).world;
    expect(free.money).toBeNull();
    for (let i = 0; i < 24 * 60 * 4; i++) free.step(0.25);
    expect(free.money).toBeNull();
    expect(free.towns.some((t) => t.rating !== null)).toBe(true);
  });

  it("goes bankrupt with no goal in play, and carries on", () => {
    // Deep enough in debt that two days' takings can't get it out.
    const { world } = createShowcase(5, undefined, false, -5_000_000);
    for (let i = 0; i < 3 * 24 * 60 * 4; i++) world.step(0.25);
    expect(world.bankruptAt).not.toBeNull();
    expect(world.goal).toBeNull();
    expect(world.trains.every((t) => t.status !== "idle")).toBe(true);
  });
});

