import { describe, expect, it } from "vitest";
import { metalBuyers } from "../src/sim/buyers";
import { N, S, W } from "../src/sim/dir";
import { freightPay } from "../src/sim/economy";
import { STOREY_COST } from "../src/sim/growth";
import { steelRailPrice } from "../src/sim/history";
import { STOCKPILE_CAPACITY, emptyStock } from "../src/sim/industry";
import { MINUTES_PER_DAY } from "../src/sim/time";
import type { Train } from "../src/sim/train";
import { EAST_HAUL_TILES, RAIL_TONNES, World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/**
 * A steel works north of an east–west line on row 6 with its freight station at x 10–12 (yard to the
 * north), a colliery with its station at x 20–22, and a main line on row 12 whose depot at x 39–41
 * makes the freight station at x 39–41 on row 6 an interchange. The clock starts at 06:00.
 */
function steelLine(startYear = 1875) {
  const world = new World(50, 16);
  world.startYear = startYear;
  const works = world.addFactory("steelWorks", "Braddock Steel Works", 10, 2);
  const colliery = world.addFactory("colliery", "Pit Colliery", 20, 2);
  unwrap(world.layTrack(World.trackPath(1, 6, 48, 6)));
  unwrap(world.layTrack(World.trackPath(2, 12, 48, 12)));
  unwrap(world.placeExit(1, 12, W, "West line"));
  for (let x = 0; x <= 48; x++) world.mainLine.add(world.index(x, 12));
  unwrap(world.placeStation(40, 12, "x", S, true));
  const yard = unwrap(world.placeStation(11, 6, "x", N));
  const pit = unwrap(world.placeStation(21, 6, "x", N));
  const interchange = unwrap(world.placeStation(40, 6, "x", N));
  return { world, works, colliery, yard, pit, interchange };
}

/** A freight train at `stationId` with `tonnes` of `kind` aboard, loaded at `fromId`, that unloads where it stands. */
function unloadingTrain(world: World, stationId: number, kind: Train["cargoKind"], tonnes: number, fromId: number): Train {
  const train = unwrap(world.addTrain(stationId, 2, "freight", "american_freight"));
  train.cargo = tonnes;
  train.cargoKind = kind;
  train.cargoFrom = fromId;
  unwrap(world.setTimetable(train.id, [{ stationId, dwell: 5, departures: [], freight: "unload" }]));
  return train;
}

describe("a steel works", () => {
  it("collects from its own yard, and the interchange is the one by the depot", () => {
    const { world, works, yard, interchange } = steelLine();
    expect(yard.factoryId).toBe(works.id);
    expect(world.worksOf(yard)).toBe(works);
    expect(world.isInterchange(interchange)).toBe(true);
    expect(world.isInterchange(yard)).toBe(false);
  });

  it("puddles iron from the ore and coal in its yard before Bessemer steel, as far as they go", () => {
    const { world, works, yard } = steelLine(1864);
    works.level = 2;
    yard.stock = { ...emptyStock(), ore: 20, coal: 30 };
    run(world, 60);
    expect(yard.stock).toEqual({ ...emptyStock(), ore: 8, coal: 12, iron: 6 });
    run(world, 60);
    expect(yard.stock).toEqual({ ...emptyStock(), ore: 0, coal: 0, iron: 10 });
    run(world, 60);
    expect(yard.stock.iron).toBe(10);
  });

  it("makes steel at the Bessemer ratios once Bessemer steel reaches America", () => {
    const { world, works, yard } = steelLine(1866);
    works.level = 2;
    yard.stock = { ...emptyStock(), ore: 20, coal: 30 };
    run(world, 60);
    expect(yard.stock).toEqual({ ...emptyStock(), ore: 0, coal: 5, steel: 10 });
  });

  it("lets trains load only its metal", () => {
    const { world, yard } = steelLine();
    yard.stock = { ...emptyStock(), steel: 30, coal: 100 };
    const train = unwrap(world.addTrain(yard.id, 2, "freight", "american_freight"));
    unwrap(world.setTimetable(train.id, [{ stationId: yard.id, dwell: 5, departures: [], freight: "load" }]));
    run(world, 2);
    expect([train.cargoKind, train.cargo]).toEqual(["steel", 30]);
    expect(yard.stock.coal).toBe(100);
  });

  it("pays for coal unloaded in its yard, which keeps it", () => {
    const { world, yard, interchange } = steelLine();
    world.money = 1_000_000;
    unloadingTrain(world, yard.id, "coal", 20, interchange.id);
    run(world, 2);
    expect(world.ledger.today.freight).toBe(20 * freightPay(29, "coal"));
    expect(yard.stock.coal).toBe(20);
  });

  it("sells metal at an interchange, the whole load, paid as if carried on to the eastern market", () => {
    const { world, yard, interchange } = steelLine();
    world.money = 1_000_000;
    interchange.stock.steel = STOCKPILE_CAPACITY;
    const train = unloadingTrain(world, interchange.id, "steel", 30, yard.id);
    run(world, 2);
    expect(world.ledger.today.freight).toBe(30 * freightPay(29 + EAST_HAUL_TILES, "steel"));
    expect(train.cargo).toBe(0);
    expect(interchange.stock.steel).toBe(STOCKPILE_CAPACITY);
  });

  it("pays nothing for metal left at a freight station that is no customer", () => {
    const { world, yard, pit } = steelLine();
    world.money = 1_000_000;
    unloadingTrain(world, pit.id, "steel", 30, yard.id);
    run(world, 2);
    expect(world.ledger.today.freight).toBe(0);
    expect(pit.stock.steel).toBe(30);
  });

  it("is a customer of the mines whose trains unload in its yard, and the eastern market is its own", () => {
    const { world, works, colliery, yard, pit, interchange } = steelLine();
    const coal = unwrap(world.addTrain(pit.id, 2, "freight", "american_freight"));
    unwrap(
      world.setTimetable(coal.id, [
        { stationId: pit.id, dwell: 5, departures: [], freight: "load" },
        { stationId: yard.id, dwell: 5, departures: [], freight: "unload" },
      ]),
    );
    expect(world.factoryCustomers(colliery)).toEqual([works.name]);
    expect(world.factoryCustomers(works)).toEqual([]);
    const metal = unwrap(world.addTrain(yard.id, 2, "freight", "american_freight"));
    unwrap(
      world.setTimetable(metal.id, [
        { stationId: yard.id, dwell: 5, departures: [], freight: "load" },
        { stationId: interchange.id, dwell: 5, departures: [], freight: "unload" },
      ]),
    );
    expect(world.factoryCustomers(works)).toEqual(["the eastern market"]);
  });

  it("sells its metal at the eastern market and in every town, which builds with Iron and stores Steel until skyscrapers", () => {
    const { world, works, yard, interchange } = steelLine();
    world.addTown("Ashby", 30, 2, [world.index(30, 2)]);
    const buyers = () => metalBuyers(world, works).map((b) => [b.depot?.id ?? b.town?.name, b.use, b.stations.map((s) => s.id), b.supplied]);
    const depot = world.depots()[0]!;
    expect(buyers()).toEqual([
      [depot.id, "market", [interchange.id], false],
      ["Ashby", "stockpiles", [], false],
    ]);
    const metal = unwrap(world.addTrain(yard.id, 2, "freight", "american_freight"));
    unwrap(
      world.setTimetable(metal.id, [
        { stationId: yard.id, dwell: 5, departures: [], freight: "load" },
        { stationId: interchange.id, dwell: 5, departures: [], freight: "unload" },
      ]),
    );
    expect(buyers()[0]).toEqual([depot.id, "market", [interchange.id], true]);
    const iron = steelLine(1864);
    iron.world.addTown("Ashby", 30, 2, [iron.world.index(30, 2)]);
    expect(metalBuyers(iron.world, iron.works).map((b) => b.use)).toEqual(["market", "stone"]);
  });
});

describe("railroad technology", () => {
  /** Minutes a 1-car American takes along 30 tiles of track in a game starting in `startYear`. */
  const runTime = (startYear: number) => {
    const world = new World(40, 16);
    world.startYear = startYear;
    unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
    const a = unwrap(world.placeStation(4, 10, "x"));
    const b = unwrap(world.placeStation(34, 10, "x"));
    const train = unwrap(world.addTrain(a.id, 1, "passenger", "american"));
    unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 0, departures: [] }]));
    let t = 0;
    for (; t < 300 && !(train.status === "dwelling" || train.status === "idle"); t += 0.25) world.step(0.25);
    return t;
  };

  it("runs trains faster once the air brake is in", () => {
    expect(runTime(1870)).toBeLessThan(runTime(1868));
  });

  it("carries a quarter more in pressed-steel freight cars from 1897", () => {
    const load = (startYear: number) => {
      const world = new World(30, 12);
      world.startYear = startYear;
      world.addFactory("quarry", "Hill Quarry", 10, 2);
      unwrap(world.layTrack(World.trackPath(1, 6, 28, 6)));
      const pit = unwrap(world.placeStation(11, 6, "x", N));
      pit.stock.stone = STOCKPILE_CAPACITY;
      const train = unwrap(world.addTrain(pit.id, 3, "freight", "consolidation"));
      unwrap(world.setTimetable(train.id, [{ stationId: pit.id, dwell: 5, departures: [], freight: "load" }]));
      run(world, 2);
      return train.cargo;
    };
    expect(load(1897)).toBe(3 * Math.floor(35 * 1.25));
    expect(load(1896)).toBe(105);
  });

  it("digs half as much ore again at an iron mine once Mesabi ore ships", () => {
    const dug = (startYear: number) => {
      const world = new World(30, 12);
      world.startYear = startYear;
      // October of the start year.
      world.time = 9 * MINUTES_PER_DAY + 6 * 60;
      world.addFactory("ironMine", "Range Iron Mine", 10, 2);
      unwrap(world.layTrack(World.trackPath(1, 6, 28, 6)));
      const pit = unwrap(world.placeStation(11, 6, "x", N));
      run(world, 60);
      return pit.stock.ore;
    };
    expect(dug(1892)).toBe(15);
    expect(dug(1891)).toBe(10);
  });

  it("announces technology in the month it arrives", () => {
    const world = new World(10, 10);
    world.startYear = 1869;
    run(world, 3 * MINUTES_PER_DAY);
    expect(world.news.some((n) => n.text.startsWith("George Westinghouse patents the air brake") && n.tone === "info")).toBe(true);
  });
});

describe("iron rails", () => {
  /** Ten tiles of track laid with `rail` rails in 1870, run on to the midnight 36 months later. */
  const wornLine = (rail: "iron" | "steel") => {
    const world = new World(20, 10);
    world.startYear = 1870;
    world.money = 10_000_000;
    unwrap(world.layTrack(World.trackPath(0, 0, 9, 0), rail));
    world.time = 36 * MINUTES_PER_DAY - 0.25;
    run(world, 0.5);
    return world;
  };

  it("wear out after three years and are relaid in steel, at that year's steel price", () => {
    const iron = wornLine("iron");
    const steel = wornLine("steel");
    expect(iron.ironRails.size).toBe(0);
    // Ten tiles with 18 tile-to-tile connection ends between them: 9 connections.
    const cost = Math.round(((RAIL_TONNES * 18) / 2) * steelRailPrice(1873));
    expect(iron.ledger.yesterday.upkeep - steel.ledger.yesterday.upkeep).toBe(cost);
    expect(iron.news.some((n) => n.text === `Relaid 10 tiles of worn iron rail in steel: $${cost.toLocaleString("en-US")}`)).toBe(true);
    expect(steel.news.some((n) => n.text.startsWith("Relaid"))).toBe(false);
  });

  it("are relaid in iron while steel isn't made, and keep wearing", () => {
    const world = new World(20, 10);
    world.startYear = 1840;
    world.money = 10_000_000;
    unwrap(world.layTrack(World.trackPath(0, 0, 9, 0)));
    expect(world.ironRails.size).toBe(10);
    world.time = 36 * MINUTES_PER_DAY - 0.25;
    run(world, 0.5);
    expect([...world.ironRails.values()].every((day) => day === 37)).toBe(true);
  });
});

describe("skyscrapers", () => {
  /**
   * A town grown in 1884 to room for 2,000 people or more, its centre built up to four storeys, with
   * 400 t of steel in its yard: in January 1884, or a year on in January 1885.
   */
  const city = (year: 1884 | 1885) => {
    const world = new World(40, 40);
    world.startYear = 1884;
    const town = world.addTown("Chicago", 20, 20, [world.index(20, 20)]);
    const goods = unwrap(world.placeStation(20, 24, "x", S));
    world.developTown(town, 400);
    world.time += (year - 1884) * 12 * MINUTES_PER_DAY;
    const centre = world.index(20, 20);
    expect(world.buildingLevel[centre]).toBe(4);
    expect(world.capacity(town)).toBeGreaterThanOrEqual(2_000);
    goods.stock = { ...emptyStock(), steel: 400 };
    return { world, centre, goods };
  };

  it("go up with Steel in a big town from 1885", () => {
    const { world, centre, goods } = city(1885);
    run(world, 4 * 60);
    expect(world.buildingLevel[centre]).toBeGreaterThanOrEqual(5);
    expect(goods.stock.steel).toBeLessThanOrEqual(400 - 5 * STOREY_COST);
  });

  it("don't before the first is finished", () => {
    const { world, centre, goods } = city(1884);
    run(world, 4 * 60);
    expect(world.buildingLevel[centre]).toBe(4);
    expect(goods.stock.steel).toBe(400);
  });
});
