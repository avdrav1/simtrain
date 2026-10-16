import { describe, expect, it } from "vitest";
import { UPKEEP_MARSH_EXTRA, UPKEEP_PER_STATION, UPKEEP_PER_TRACK_TILE, UPKEEP_PER_TUNNEL_TILE } from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { DEFAULT_SCENARIO, MAP_SIZES, createScenario } from "../src/sim/scenario";
import { type Terrain, generateTerrain } from "../src/sim/terrain";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { COSTS, ROUGH_GROUND, World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** A 30×12 map with a ridge of mountain three tiles wide down columns 14–16, and `extra` ground elsewhere. */
function ridge(extra: Record<number, Terrain> = {}): World {
  const terrain: Terrain[] = Array.from({ length: 30 * 12 }, (_, i) => extra[i] ?? ((i % 30) >= 14 && (i % 30) <= 16 ? "mountain" : "grass"));
  const world = new World(30, 12, terrain);
  world.money = 5_000_000;
  return world;
}

describe("tunnels", () => {
  it("carry track straight through a mountain, at a tunnel's price for each length", () => {
    const world = ridge();
    const path = World.trackPath(10, 5, 20, 5);
    // 10 connections: 4 into or through the mountain, 6 on open ground.
    expect(world.trackCost(path)).toBe(4 * world.price(COSTS.tunnel) + 6 * world.connectionPrice("track", world.defaultRail()));
    unwrap(world.layTrack(path));
    expect(world.track[world.index(15, 5)]).not.toBe(0);
  });

  it("must run straight from open land to open land, with nothing else in them", () => {
    const world = ridge();
    expect(world.checkTrack(World.trackPath(10, 5, 15, 5))).toMatch(/open land/);
    expect(world.checkTrack(World.trackPath(10, 5, 15, 8))).toMatch(/straight/);
    expect(world.checkStation(15, 5, "x")).toMatch(/mountain/);
    unwrap(world.layTrack(World.trackPath(10, 5, 20, 5)));
    expect(world.checkSignal(15, 5)).toMatch(/tunnel/);
  });

  it("let trains through, and cost more to keep than track", () => {
    const world = ridge();
    unwrap(world.layTrack(World.trackPath(5, 5, 25, 5)));
    const a = unwrap(world.placeStation(7, 5, "x"));
    const b = unwrap(world.placeStation(23, 5, "x"));
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [{ stationId: a.id, dwell: 0, departures: [] }, { stationId: b.id, dwell: 0, departures: [] }]));
    let through = false;
    while (world.time < MINUTES_PER_DAY) {
      world.step(0.5);
      if (train.path.some((s) => world.terrain[s.tile] === "mountain")) through = true;
    }
    expect(through).toBe(true);
    expect(train.stats.yesterday.trips).toBeGreaterThan(0);
    // 21 tiles of track, 3 of them in the tunnel, and two stations.
    expect(world.ledger.yesterday.upkeep).toBe(
      Math.round((18 * UPKEEP_PER_TRACK_TILE + 3 * UPKEEP_PER_TUNNEL_TILE + 2 * UPKEEP_PER_STATION) * world.priceLevel()),
    );
  });
});

describe("rough ground", () => {
  it("costs extra to lay track over, once a tile, and marsh costs more to keep", () => {
    const row = (x: number) => 2 * 30 + x;
    const world = ridge({ [row(2)]: "hill", [row(3)]: "rock", [row(4)]: "marsh" });
    const path = World.trackPath(1, 2, 6, 2);
    expect(world.trackCost(path)).toBe(
      5 * world.connectionPrice("track", world.defaultRail()) + world.price(ROUGH_GROUND.hill!) + world.price(ROUGH_GROUND.rock!) + world.price(ROUGH_GROUND.marsh!),
    );
    unwrap(world.layTrack(path));
    world.time = MINUTES_PER_DAY - 0.5;
    world.step(0.5);
    expect(world.ledger.yesterday.upkeep).toBe(Math.round((6 * UPKEEP_PER_TRACK_TILE + UPKEEP_MARSH_EXTRA) * world.priceLevel()));
  });

  it("takes no houses or businesses on mountain or marsh", () => {
    const world = ridge({ [2 * 30 + 4]: "marsh" });
    expect(world.isOpenLand(2 * 30 + 4)).toBe(false);
    expect(world.isOpenLand(5 * 30 + 15)).toBe(false);
    expect(world.isOpenLand(2 * 30 + 2)).toBe(true);
  });
});

describe("generated land", () => {
  it("has mountains, hills, rock, marsh and water, the same every time for a seed", () => {
    const a = generateTerrain(80, 80, 7);
    expect(generateTerrain(80, 80, 7)).toEqual(a);
    for (const kind of ["mountain", "hill", "rock", "marsh", "water", "forest", "grass"] as const) expect(a.includes(kind)).toBe(true);
  });

  it("keeps towns and factories off mountains and marsh", () => {
    for (const seed of [1, 2, 3]) {
      const world = createScenario(seed, DEFAULT_SCENARIO);
      for (const town of world.towns) for (const t of town.buildings) expect(world.buildable(t)).toBe(true);
      for (const f of world.factories) for (const t of f.tiles) expect(world.buildable(t)).toBe(true);
    }
  });

  it("is saved and loaded, and older saves of grass, water and forest still load", () => {
    const world = createScenario(2, MAP_SIZES.small);
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    expect(unwrap(deserializeWorld(data)).terrain).toEqual(world.terrain);
    data.terrain = data.terrain.replace(/[hmrs]/g, "g");
    expect(unwrap(deserializeWorld(data)).terrain.every((t) => t === "grass" || t === "water" || t === "forest")).toBe(true);
  });
});
