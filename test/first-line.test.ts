import { describe, expect, it } from "vitest";
import { buildFirstLine, cheapestLink, createScenario, suggestedStationTile } from "../src/sim/scenario";
import type { Terrain } from "../src/sim/terrain";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { type MapMoment, World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

const playerTrains = (world: World) => world.trains.filter((t) => !t.railway);
const trackTiles = (world: World) => world.track.reduce((n, mask) => n + (mask !== 0 ? 1 : 0), 0);

describe("Build my first line for me", () => {
  it("builds two stations in two towns, the track between and a train there and back, at the usual price", () => {
    const world = createScenario(5);
    const before = world.money!;
    const { trainId, stationIds, cost } = unwrap(buildFirstLine(world));
    const [a, b] = stationIds.map((id) => world.stations.get(id)!);
    expect(a!.townId).not.toBeNull();
    expect(b!.townId).not.toBeNull();
    expect(a!.townId).not.toBe(b!.townId);
    expect(playerTrains(world).map((t) => t.id)).toEqual([trainId]);
    expect(playerTrains(world)[0]!.stops.map((s) => s.stationId)).toEqual(stationIds);
    expect(cost).toBeGreaterThan(0);
    expect(world.money).toBe(before - cost);
  });

  it("earns the game's first takings within two days, marked first once, and the map hears of every fare", () => {
    const world = createScenario(5);
    unwrap(buildFirstLine(world));
    const end = world.time + 2 * MINUTES_PER_DAY;
    while (world.takings() === 0 && world.time < end) world.step(0.25);
    expect(world.takings()).toBeGreaterThan(0);
    const earned = () => world.moments.filter((m): m is Extract<MapMoment, { kind: "earned" }> => m.kind === "earned");
    expect(earned()[0]!.first).toBe(true);
    // A little longer, for more takings to come in after the first.
    for (let i = 0; i < 240; i++) world.step(0.25);
    expect(earned().reduce((sum, m) => sum + m.amount, 0)).toBe(world.takings());
    expect(earned().filter((m) => m.first)).toHaveLength(1);
  });

  it("builds nothing when it can't all be paid for, and says what it would cost", () => {
    const world = createScenario(5);
    world.money = 1;
    const stations = world.stations.size;
    const trains = world.trains.length;
    const track = trackTiles(world);
    const result = buildFirstLine(world);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/^Not enough money: a first line from .+ costs \$[\d,]+, you have \$1$/);
    expect(world.stations.size).toBe(stations);
    expect(world.trains.length).toBe(trains);
    expect(trackTiles(world)).toBe(track);
    expect(world.money).toBe(1);
  });

  it("works on the campaign's second map", () => {
    const world = createScenario(23);
    unwrap(buildFirstLine(world));
    expect(playerTrains(world)).toHaveLength(1);
  });
});

describe("the checklist's pointer", () => {
  it("points at the cheapest link, not the nearest town", () => {
    // Mountains down x 10–11 cut Ashby off from Brook, 11 tiles east; Crest, 13 tiles south, is over open ground.
    const terrain: Terrain[] = Array.from({ length: 30 * 30 }, (_, i) => (i % 30 === 10 || i % 30 === 11 ? "mountain" : "grass"));
    const world = new World(30, 30, terrain);
    world.money = 10_000_000;
    const a = world.addTown("Ashby", 5, 5, [world.index(5, 5)]);
    world.addTown("Brook", 16, 5, [world.index(16, 5)]);
    const c = world.addTown("Crest", 5, 18, [world.index(5, 18)]);
    expect(cheapestLink(world, null, new Set())!.map((t) => t.id).sort()).toEqual([a.id, c.id].sort());
    const s = unwrap(world.placeStation(6, 8, "x"));
    expect(s.townId).toBe(a.id);
    expect(cheapestLink(world, s, new Set([a.id]))![1].id).toBe(c.id);
  });

  it("rings a spot a station can be built on, serving the town, not the town's buildings", () => {
    for (const seed of [5, 23]) {
      const world = createScenario(seed);
      for (const town of world.towns) {
        for (const axis of ["x", "y"] as const) {
          const tile = suggestedStationTile(world, town, town, axis);
          expect(tile, `${town.name} on map ${seed}`).not.toBeNull();
          const [x, y] = [tile! % world.width, Math.floor(tile! / world.width)];
          // A click there builds a platform centred on it: the tool's way round, or else the other (the suggestion's fallback).
          const turn = [axis, axis === "x" ? "y" : "x"].find((a) => world.checkStation(x, y, a as "x" | "y") === null) as "x" | "y" | undefined;
          expect(turn, `${town.name} on map ${seed}, ${axis}`).toBeDefined();
          expect(world.townNear(world.stationTiles(x, y, turn!)!)?.id).toBe(town.id);
        }
      }
    }
  });
});
