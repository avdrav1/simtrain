import { describe, expect, it } from "vitest";
import { UPKEEP_PER_BRIDGE_TILE, UPKEEP_PER_STATION, UPKEEP_PER_TRACK_TILE } from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { DEFAULT_SCENARIO, buildReferenceNetwork, createScenario, createShowcase } from "../src/sim/scenario";
import type { Terrain } from "../src/sim/terrain";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { COSTS, World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** A 30×12 map with a river three tiles wide down columns 14–16. */
function river(): World {
  const terrain: Terrain[] = Array.from({ length: 30 * 12 }, (_, i) => ((i % 30) >= 14 && (i % 30) <= 16 ? "water" : "grass"));
  const world = new World(30, 12, terrain);
  world.money = 1_000_000;
  return world;
}

describe("bridges", () => {
  it("carry track straight across water, at a bridge's price for each span", () => {
    const world = river();
    const path = World.trackPath(10, 5, 20, 5);
    // 10 connections: 4 over the water's edge or across it, 6 on land.
    const price = 4 * world.connectionPrice("bridge", world.defaultRail()) + 6 * world.connectionPrice("track", world.defaultRail());
    expect(world.trackCost(path)).toBe(price);
    const before = world.money!;
    unwrap(world.layTrack(path));
    expect(before - world.money!).toBe(price);
    expect(world.track[world.index(15, 5)]).not.toBe(0);
  });

  it("are quoted apart from the rest of the track, with what the new tiles add to the upkeep", () => {
    const world = river();
    const path = World.trackPath(10, 5, 20, 5);
    const quote = world.trackQuote(path);
    expect(quote.cost).toBe(world.trackCost(path));
    expect(quote.bridge).toBe(4 * world.connectionPrice("bridge", world.defaultRail()));
    expect(quote.tunnel).toBe(0);
    const before = world.upkeepDue();
    unwrap(world.layTrack(path));
    const after = world.upkeepDue();
    expect(quote.upkeep).toBe(Math.round((after.track - before.track) * after.modifier * after.level));
    // Track already laid costs nothing more, to build or to keep.
    expect(world.trackQuote(path)).toEqual({ cost: 0, bridge: 0, tunnel: 0, upkeep: 0, track: 0, hills: 0, ground: 0, bridgeSpans: 0, tunnelTiles: 0, hillTiles: 0, newHillTiles: 0 });
  });

  it("must run straight from land to land, and carry nothing else", () => {
    const world = river();
    expect(world.checkTrack(World.trackPath(10, 5, 15, 5))).toMatch(/reach land/);
    // Along x then down y turns on the water.
    expect(world.checkTrack(World.trackPath(10, 5, 15, 8))).toMatch(/straight/);
    // A lake both ways across: a second bridge may not cross the first.
    const lake = new World(30, 12, Array.from({ length: 30 * 12 }, (_, i): Terrain => {
      const [x, y] = [i % 30, Math.floor(i / 30)];
      return x >= 14 && x <= 16 && y >= 4 && y <= 6 ? "water" : "grass";
    }));
    unwrap(lake.layTrack(World.trackPath(10, 5, 20, 5)));
    expect(lake.checkTrack(World.trackPath(15, 2, 15, 8))).toMatch(/cross or branch/);
    unwrap(world.layTrack(World.trackPath(10, 5, 20, 5)));
    expect(world.checkSignal(15, 5)).toMatch(/on land/);
    expect(world.checkStation(15, 5, "x")).toMatch(/water/);
    expect(world.checkBusiness(15, 6, "shop")).toMatch(/water/);
  });

  it("are crossed by trains like any track", () => {
    const world = river();
    world.addTown("Westby", 5, 2, [world.index(5, 2)]);
    world.addTown("Eastby", 25, 2, [world.index(25, 2)]);
    unwrap(world.layTrack(World.trackPath(2, 5, 28, 5)));
    const a = unwrap(world.placeStation(5, 5, "x"));
    const b = unwrap(world.placeStation(25, 5, "x"));
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 0, departures: [] }]));
    for (let t = 0; t < 120 && train.status !== "dwelling"; t += 0.25) world.step(0.25);
    expect(train.status).toBe("dwelling");
    expect(world.stationOf[train.path[0]!.tile]).toBe(b.id);
  });

  it("cost more to keep than track on land", () => {
    const world = river();
    unwrap(world.layTrack(World.trackPath(10, 5, 20, 5)));
    world.time = MINUTES_PER_DAY - 0.25;
    world.step(0.25);
    expect(world.ledger.yesterday.upkeep).toBe(
      Math.round((8 * UPKEEP_PER_TRACK_TILE + 3 * UPKEEP_PER_BRIDGE_TILE + 0 * UPKEEP_PER_STATION) * world.priceLevel()),
    );
  });

  it("are saved like any track", () => {
    const world = river();
    unwrap(world.layTrack(World.trackPath(10, 5, 20, 5)));
    const loaded = unwrap(deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world)))));
    expect([...loaded.track]).toEqual([...world.track]);
  });
});

describe("islands", () => {
  it("some maps put a town across the water, and the railway bridges it", () => {
    const world = createScenario(5);
    unwrap(buildReferenceNetwork(world));
    let bridgeTiles = 0;
    for (let t = 0; t < world.track.length; t++) if (world.track[t] !== 0 && world.terrain[t] === "water") bridgeTiles++;
    expect(bridgeTiles).toBeGreaterThan(0);
  });
});

/** Tiles of track on water in `world`: its bridges. */
function bridged(world: World): number {
  let tiles = 0;
  for (let t = 0; t < world.track.length; t++) if (world.track[t] !== 0 && world.terrain[t] === "water") tiles++;
  return tiles;
}

describe("island maps on request", () => {
  const islands = { ...DEFAULT_SCENARIO, islandTown: true };

  it("give a game a town across the water, which the reference network bridges and still wins", () => {
    const world = createScenario(1, islands);
    unwrap(buildReferenceNetwork(world));
    expect(bridged(world)).toBeGreaterThan(0);
    while (world.time < DEFAULT_SCENARIO.deadlineDay * MINUTES_PER_DAY) world.step(0.25);
    expect(world.goal!.status).toBe("won");
  });

  it.each([1, 2])("give showcase %i a bridge, with freight to every town including the island", (seed) => {
    const { world, unserved } = createShowcase(seed, islands, true);
    expect(unserved).toEqual([]);
    expect(bridged(world)).toBeGreaterThan(0);
  });
});
