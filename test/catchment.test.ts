import { describe, expect, it } from "vitest";
import { catchmentRect } from "../src/render/renderer";
import { N, S, W } from "../src/sim/dir";
import { openFactory } from "../src/sim/events";
import { FACTORY_CATCHMENT, distanceToFactory } from "../src/sim/industry";
import { createRng } from "../src/sim/rng";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MAP_SIZES, MAP_SIZE_NAMES, createScenario, createShowcase, suggestedStationTile } from "../src/sim/scenario";
import { CATCHMENT, CATCHMENT_MARGIN, CATCHMENT_MAX, STATION_LENGTH, type Station, type Town, World } from "../src/sim/world";
import { cheb, growAll, platformsByFactoriesAndDepots } from "./catchment-maps";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** A one-storey house of `town`'s at (x, y), as growth would build it. */
function addHouse(world: World, town: Town, x: number, y: number): void {
  const tile = world.index(x, y);
  world.buildingOf[tile] = town.id;
  world.buildingLevel[tile] = 1;
  world.buildingUse[tile] = 0;
  town.buildings.push(tile);
  world.buildingsVersion++;
}

/** Ten houses in a row `d` tiles south of `town`'s centre: enough to set its 90th percentile at `d` for a town that small. */
function houseRow(world: World, town: Town, d: number): void {
  for (let i = -4; i <= 5; i++) addHouse(world, town, town.x + i, town.y + d);
}

/** The catchment worked out from scratch, for checking World.catchment against. */
function expectedCatchment(world: World, town: Town): number {
  const dists = town.buildings.map((b) => cheb(world, b, town.x, town.y)).sort((a, b) => a - b);
  const p90 = dists.length === 0 ? 0 : dists[Math.ceil(dists.length * 0.9) - 1]!;
  let cap = CATCHMENT_MAX;
  for (const f of world.factories) cap = Math.min(cap, distanceToFactory(f.x, f.y, town.x, town.y) - 6);
  for (const d of world.depots().flatMap((s) => s.tiles)) cap = Math.min(cap, cheb(world, d, town.x, town.y) - 9);
  for (const o of world.towns) if (o !== town) cap = Math.min(cap, Math.floor((Math.max(Math.abs(o.x - town.x), Math.abs(o.y - town.y)) - STATION_LENGTH) / 2));
  return Math.max(CATCHMENT, Math.min(p90 + 2, cap));
}

describe("a town's catchment square", () => {
  it("is 4 for a new town, and for one with no buildings", () => {
    const world = new World(60, 40);
    const town = world.addTown("Westby", 20, 20, [world.index(20, 20)]);
    const empty = world.addTown("Eastby", 45, 20, []);
    expect(world.catchment(town)).toBe(CATCHMENT);
    expect(world.catchment(empty)).toBe(CATCHMENT);
  });

  it("reaches two tiles past 90% of the town's buildings, and pulls back as it shrinks, never under 4", () => {
    const world = new World(60, 40);
    const town = world.addTown("Westby", 20, 20, [world.index(20, 20)]);
    // Nine near the centre and one far straggler: the straggler doesn't stretch it.
    for (let y = 19; y <= 21; y++) for (let x = 19; x <= 21; x++) if (x !== 20 || y !== 20) addHouse(world, town, x, y);
    addHouse(world, town, 20, 28);
    expect(world.catchmentWanted(town)).toBe(1 + CATCHMENT_MARGIN);
    expect(world.catchment(town)).toBe(CATCHMENT);
    // The cache follows the buildings: a row six out moves it at once.
    houseRow(world, town, 6);
    expect(world.catchment(town)).toBe(6 + CATCHMENT_MARGIN);
    expect(world.catchment(town)).toBe(expectedCatchment(world, town));
    // Back to the centre: back to the floor.
    town.buildings.splice(1);
    world.buildingsVersion++;
    expect(world.catchment(town)).toBe(CATCHMENT);
  });

  it("stops at 10, however far the town spreads", () => {
    const world = new World(60, 60);
    const town = world.addTown("Westby", 30, 30, []);
    houseRow(world, town, 11);
    expect(world.catchmentWanted(town)).toBe(11 + CATCHMENT_MARGIN);
    expect(world.catchment(town)).toBe(CATCHMENT_MAX);
    expect(catchmentRect(world, town)).toEqual({ x0: 20, y0: 20, x1: 41, y1: 41 });
  });

  it("stays at 5 for a town 11 from a factory, short of where a platform could reach both, on every side", () => {
    const world = new World(60, 60);
    const town = world.addTown("Westby", 30, 30, []);
    world.addFactory("sawmill", "Westby Sawmill", 41, 29);
    expect(distanceToFactory(41, 29, 30, 30)).toBe(11);
    houseRow(world, town, 8);
    expect(world.catchment(town)).toBe(5);
    expect(world.catchment(town)).toBe(expectedCatchment(world, town));
    // The factory is east, the houses south: a city by a factory spreads past its square on the far side too.
    expect(world.townNear([world.index(30, 38)])).toBeUndefined();
    // A closed factory's yards are still its own: it keeps holding the square back.
    world.factories[0]!.closed = true;
    world.buildingsVersion++;
    expect(world.catchment(town)).toBe(5);
  });

  it("is outlined as a square of its radius round the centre", () => {
    const world = new World(40, 40);
    const town = world.addTown("Westby", 20, 20, [world.index(20, 20)]);
    expect(catchmentRect(world, town)).toEqual({ x0: 16, y0: 16, x1: 25, y1: 25 });
    houseRow(world, town, 5);
    const r = world.catchment(town);
    expect(r).toBe(7);
    expect(catchmentRect(world, town)).toEqual({ x0: 20 - r, y0: 20 - r, x1: 21 + r, y1: 21 + r });
  });

  it("lets a station six tiles out serve a grown town, where a new town's square doesn't reach", () => {
    const world = new World(60, 40);
    const town = world.addTown("Westby", 20, 20, [world.index(20, 20)]);
    const platform = [world.index(19, 26), world.index(20, 26), world.index(21, 26)];
    expect(world.townNear(platform)).toBeUndefined();
    houseRow(world, town, 5);
    expect(world.townNear(platform)?.id).toBe(town.id);
  });

  it("steps back only once the town has pulled back two tiles, and then to a tile past it", () => {
    const world = new World(60, 40);
    const town = world.addTown("Westby", 20, 20, [world.index(20, 20)]);
    const row = (d: number) => {
      const from = town.buildings.length;
      houseRow(world, town, d);
      return town.buildings.slice(from);
    };
    const drop = (tiles: number[]) => {
      town.buildings = town.buildings.filter((b) => !tiles.includes(b));
      world.buildingsVersion++;
    };
    const six = row(6);
    world.step(15);
    expect(world.catchment(town)).toBe(8);
    // Houses at the edge rebuilt a tile further in: the square holds.
    drop(six);
    const five = row(5);
    world.step(15);
    expect(world.catchmentWanted(town)).toBe(7);
    expect(world.catchment(town)).toBe(8);
    // Two tiles further in: it steps back, to a tile past them.
    drop(five);
    row(4);
    world.step(15);
    expect(world.catchmentWanted(town)).toBe(6);
    expect(world.catchment(town)).toBe(7);
    // Growing is at once.
    row(9);
    row(9);
    expect(world.catchment(town)).toBe(CATCHMENT_MAX);
  });

  it("leaves two tiles between neighbouring towns' squares, so no platform reaches into both", () => {
    // Queensferry and Juniper Falls, 19 apart on a Large map, grown full: squares of 9 each would touch.
    const world = createScenario(32, MAP_SIZES.large);
    growAll(world);
    const queensferry = world.towns.find((t) => t.name === "Queensferry")!;
    const juniper = world.towns.find((t) => t.name === "Juniper Falls")!;
    const gap = Math.max(Math.abs(queensferry.x - juniper.x), Math.abs(queensferry.y - juniper.y));
    expect(gap).toBe(19);
    expect(world.catchment(queensferry) + world.catchment(juniper)).toBeLessThanOrEqual(gap - STATION_LENGTH);
    const tiles = world.stationTiles(34, 42, "y")!;
    const reaches = (t: Town) => tiles.some((tile) => cheb(world, tile, t.x, t.y) <= world.catchment(t));
    expect(reaches(queensferry) && reaches(juniper)).toBe(false);
  }, 60_000);

  it("matches a direct count on every town of a grown Huge map", () => {
    const world = createScenario(2, MAP_SIZES.huge);
    growAll(world);
    const sizes = world.towns.map((t) => world.catchment(t));
    for (const town of world.towns) expect(world.catchment(town)).toBe(expectedCatchment(world, town));
    // Some grow past a new town's square.
    expect(Math.max(...sizes)).toBeGreaterThan(CATCHMENT);
  });
});

describe("no station serves a town and a factory, a depot or another town", () => {
  it("as factories open on a grown Huge map: each keeps clear of the grown squares, which never shrink for it", () => {
    const { world } = createShowcase(3, MAP_SIZES.huge, true);
    const before = new Map(world.towns.map((t) => [t.id, world.catchment(t)]));
    expect(Math.max(...before.values())).toBeGreaterThan(5);
    let opened = 0;
    for (let i = 0; i < 50; i++) {
      const factory = openFactory(world, createRng(1000 + i));
      if (!factory) continue;
      opened++;
      for (const town of world.towns) {
        expect(distanceToFactory(factory.x, factory.y, town.x, town.y)).toBeGreaterThanOrEqual(world.catchment(town) + FACTORY_CATCHMENT + STATION_LENGTH);
        expect(world.catchment(town)).toBe(before.get(town.id));
      }
    }
    expect(opened).toBeGreaterThan(0);
    for (const s of world.stations.values()) {
      if (s.townId === null) continue;
      expect(s.factoryId).toBeNull();
      expect(world.isInterchange(s)).toBe(false);
    }
    for (const tiles of platformsByFactoriesAndDepots(world)) expect(world.townNear(tiles)).toBeUndefined();
  }, 60_000);

  it("which a single cap of 7 for every town would not promise: some town lies 11 from a factory", () => {
    let conflicts = 0;
    for (const size of MAP_SIZE_NAMES) {
      for (let seed = 1; seed <= 3 && conflicts === 0; seed++) {
        const world = createScenario(seed, MAP_SIZES[size]);
        growAll(world);
        const flat = new Map(world.towns.map((t) => [t.id, Math.max(CATCHMENT, Math.min(world.catchmentWanted(t), 7))]));
        for (const tiles of platformsByFactoriesAndDepots(world)) {
          if (world.towns.some((t) => tiles.some((tile) => cheb(world, tile, t.x, t.y) <= flat.get(t.id)!))) conflicts++;
        }
      }
    }
    expect(conflicts).toBeGreaterThan(0);
  }, 60_000);
});

/**
 * Westby at (20, 20) with one house, and track running east–west seven tiles south and north of it
 * on rows 27 and 13: a passenger station on the south line and a freight station on the north line,
 * both just outside its square. Building is free.
 */
function spareStations() {
  const world = new World(60, 40);
  const town = world.addTown("Westby", 20, 20, [world.index(20, 20)]);
  unwrap(world.layTrack(World.trackPath(5, 27, 50, 27)));
  unwrap(world.layTrack(World.trackPath(5, 13, 50, 13)));
  const platform = unwrap(world.placeStation(20, 27, "x"));
  const goods = unwrap(world.placeStation(20, 13, "x", N));
  callAt(world, platform);
  callAt(world, goods);
  return { world, town, platform, goods };
}

/** A train of the right kind put at `station`, timetabled to call there. */
function callAt(world: World, station: Station): void {
  const train = unwrap(world.addTrain(station.id, 1, station.kind === "freight" ? "freight" : "passenger"));
  unwrap(world.setTimetable(train.id, [{ stationId: station.id, dwell: 0, departures: [] }]));
}

describe("a station a grown square reaches", () => {
  it("starts serving the town and takes its name, once", () => {
    const { world, town, platform, goods } = spareStations();
    expect([platform.name, platform.townId, goods.name, goods.townId]).toEqual([`Station ${platform.id}`, null, `Station ${goods.id}`, null]);
    expect(world.adoptStations(false)).toEqual([]);
    houseRow(world, town, 5);
    expect(world.adoptStations(false).map((s) => s.id)).toEqual([platform.id, goods.id]);
    expect([platform.name, platform.townId, goods.name, goods.townId]).toEqual(["Westby", town.id, "Westby Freight", town.id]);
    expect(world.adoptStations(false)).toEqual([]);
  });

  it("is numbered after the town's other stations of its kind, and a name the player gave it is kept", () => {
    const { world, town, platform, goods } = spareStations();
    unwrap(world.layTrack(World.trackPath(23, 19, 28, 19)));
    const first = unwrap(world.placeStation(25, 19, "x"));
    expect(first.name).toBe("Westby");
    unwrap(world.renameStation(goods.id, "Goods Shed"));
    houseRow(world, town, 5);
    world.adoptStations(false);
    expect([platform.name, platform.townId]).toEqual(["Westby 2", town.id]);
    expect([goods.name, goods.townId]).toEqual(["Goods Shed", town.id]);
  });

  it("waits for a train to call there: a spare station with none would only strand the town's riders", () => {
    const world = new World(60, 40);
    const town = world.addTown("Westby", 20, 20, [world.index(20, 20)]);
    unwrap(world.layTrack(World.trackPath(5, 27, 50, 27)));
    const spare = unwrap(world.placeStation(20, 27, "x"));
    houseRow(world, town, 5);
    expect(world.townNear(spare.tiles)?.id).toBe(town.id);
    world.step(120);
    expect(world.adoptStations(true)).toEqual([]);
    expect([spare.townId, spare.name]).toEqual([null, `Station ${spare.id}`]);
    // Given a train, it is taken in on the next hour.
    callAt(world, spare);
    world.step(60);
    expect([spare.townId, spare.name]).toEqual([town.id, "Westby"]);
  });

  it("is never an exit, the railway's depot, an interchange or a factory's yard, even where a town's square reaches", () => {
    const world = new World(60, 40);
    unwrap(world.layTrack(World.trackPath(1, 30, 58, 30)));
    const exit = unwrap(world.placeExit(1, 30, W, "West line"));
    for (let x = 1; x <= 58; x++) world.mainLine.add(world.index(x, 30));
    const depot = unwrap(world.placeStation(30, 30, "x", S, true));
    unwrap(world.layTrack(World.trackPath(1, 25, 58, 25)));
    const interchange = unwrap(world.placeStation(30, 25, "x", N));
    world.addFactory("sawmill", "Mill", 50, 21);
    const yard = unwrap(world.placeStation(51, 25, "x", S));
    expect(yard.factoryId).not.toBeNull();
    expect(world.isInterchange(interchange)).toBe(true);
    // Towns put down after them, so close that the floor of 4 overrides the cap and their squares take the stations in.
    for (const [x, y] of [[3, 27], [30, 27], [51, 27]] as const) world.addTown(`T${x}`, x, y, [world.index(x, y)]);
    for (const s of [interchange, yard]) callAt(world, s);
    expect(world.townNear(exit.tiles)).toBeDefined();
    expect(world.townNear(depot.tiles)).toBeDefined();
    expect(world.townNear(interchange.tiles)).toBeDefined();
    expect(world.townNear(yard.tiles)).toBeDefined();
    expect(world.adoptStations(true)).toEqual([]);
    for (const s of [exit, depot, interchange, yard]) expect(s.townId).toBeNull();
  });

  it("is taken in on the hour while the game runs, with one piece of news", () => {
    const { world, town, platform } = spareStations();
    world.step(60);
    expect(platform.townId).toBeNull();
    houseRow(world, town, 5);
    world.step(30);
    expect(platform.townId).toBeNull();
    world.step(30);
    expect(platform.townId).toBe(town.id);
    world.step(120);
    const news = world.news.filter((n) => n.text.includes("has grown out to it"));
    expect(news.map((n) => [n.text, n.tone])).toEqual([
      [`Station ${platform.id} now serves Westby, which has grown out to it: it's now Westby`, "good"],
      [`Station ${platform.id + 1} now serves Westby, which has grown out to it: it's now Westby Freight`, "good"],
    ]);
  });

  it("is taken in when a game saved before squares grew is loaded", () => {
    const { world, town, platform } = spareStations();
    const data = serializeWorld(world);
    // As if the town had grown out to it under the old fixed square: the save itself says nothing of squares.
    const saved = data.towns[0]!;
    for (let i = -4; i <= 5; i++) {
      saved.buildings.push([world.index(town.x + i, town.y + 5), 1]);
      saved.uses?.push("home");
    }
    const loaded = unwrap(deserializeWorld(JSON.parse(JSON.stringify(data))));
    const station = loaded.stations.get(platform.id)!;
    expect([station.townId, station.name]).toEqual([town.id, "Westby"]);
    // And saved again, it loads the same.
    const again = unwrap(deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(loaded)))));
    expect(again.stations.get(platform.id)!.townId).toBe(town.id);
  });

  it("keeps serving through saving, growth and the town shrinking back inside its first square", () => {
    const { world, town, platform } = spareStations();
    houseRow(world, town, 5);
    world.adoptStations(false);
    const loaded = unwrap(deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world)))));
    const westby = loaded.towns[0]!;
    westby.minStoreys = 0;
    loaded.developTown(westby, 50);
    expect(loaded.stations.get(platform.id)!.townId).toBe(westby.id);
    for (let i = 0; i < 500 && westby.buildings.some((b) => cheb(loaded, b, westby.x, westby.y) > 2); i++) loaded["shrinkTown"](westby);
    expect(loaded.catchment(westby)).toBe(CATCHMENT);
    expect(loaded.townNear(platform.tiles)).toBeUndefined();
    expect(loaded.stations.get(platform.id)!.townId).toBe(westby.id);
    loaded.step(120);
    const reloaded = unwrap(deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(loaded)))));
    expect(reloaded.stations.get(platform.id)!.townId).toBe(westby.id);
  });
});

describe("the checklist's pointer", () => {
  it("stays among a grown city's houses, not at the far edge of its square, and a station built there serves the city", () => {
    const { world } = createShowcase(3, MAP_SIZES.huge, true);
    const city = [...world.towns].sort((a, b) => world.catchment(b) - world.catchment(a))[0]!;
    const r = world.catchment(city);
    expect(r).toBeGreaterThan(CATCHMENT + 1);
    const tile = suggestedStationTile(world, city, { x: city.x + 2 * r, y: city.y + 2 * r }, "x");
    expect(tile).not.toBeNull();
    const [x, y] = [tile! % world.width, Math.floor(tile! / world.width)];
    expect(Math.max(Math.abs(x - city.x), Math.abs(y - city.y))).toBeLessThan(r);
    expect(Math.min(...city.buildings.map((b) => cheb(world, b, x, y)))).toBeLessThanOrEqual(2);
    const station = world.stationTiles(x, y, "x") && world.checkStation(x, y, "x") === null ? unwrap(world.placeStation(x, y, "x")) : unwrap(world.placeStation(x, y, "y"));
    expect(station.townId).toBe(city.id);
  }, 60_000);
});
