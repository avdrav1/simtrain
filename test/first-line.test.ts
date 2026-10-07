import { describe, expect, it } from "vitest";
import { buildFirstLine, createScenario } from "../src/sim/scenario";
import { MINUTES_PER_DAY } from "../src/sim/time";
import type { MapMoment, World } from "../src/sim/world";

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
