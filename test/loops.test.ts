import { describe, expect, it } from "vitest";
import { LOOP_MIN_SPAN, World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** A line along row 5 with no loop: a through station at x 6–8 with a siding on to x 1, and a terminus at x 33–35. A 2-car train at each, heading for the other. */
function plainLine() {
  const world = new World(40, 10);
  unwrap(world.layTrack(World.trackPath(1, 5, 35, 5)));
  const west = unwrap(world.placeStation(7, 5, "x"));
  const east = unwrap(world.placeStation(34, 5, "x"));
  const a = unwrap(world.addTrain(west.id, 2));
  const b = unwrap(world.addTrain(east.id, 2));
  unwrap(world.setTimetable(a.id, [{ stationId: east.id, dwell: 0, departures: [] }, { stationId: west.id, dwell: 0, departures: [] }]));
  unwrap(world.setTimetable(b.id, [{ stationId: west.id, dwell: 0, departures: [] }, { stationId: east.id, dwell: 0, departures: [] }]));
  return { world, a, b };
}

describe("passing loops", () => {
  it("lays a second track beside a straight stretch, joined at both ends", () => {
    const { world } = plainLine();
    const plan = world.planLoop(12, 5, 20, 5);
    if ("reason" in plan) throw new Error(plan.reason);
    expect(plan.path[0]).toEqual([12, 5]);
    expect(plan.path.at(-1)).toEqual([20, 5]);
    // One tile to the side all the way along.
    expect(plan.path.slice(1, -1).every(([, y]) => y === 4 || y === 6)).toBe(true);
    expect(plan.path).toHaveLength(9 + 2);
    world.money = 1_000_000;
    const cost = unwrap(world.layLoop(12, 5, 20, 5));
    expect(cost).toBeGreaterThan(0);
    expect(world.money).toBe(1_000_000 - cost);
    // Both ends are junctions now.
    for (const x of [12, 20]) expect(world.track[world.index(x, 5)]!.toString(2).replace(/0/g, "")).toHaveLength(3);
  });

  it("is refused where it can't go", () => {
    const { world } = plainLine();
    const reason = (ax: number, ay: number, bx: number, by: number) => {
      const plan = world.planLoop(ax, ay, bx, by);
      return "reason" in plan ? plan.reason : null;
    };
    expect(reason(12, 5, 12 + LOOP_MIN_SPAN - 1, 5)).toMatch(/at least/);
    expect(reason(12, 2, 20, 2)).toMatch(/your own track/);
    // An end on a platform.
    expect(reason(7, 5, 15, 5)).toMatch(/plain straight track/);
    // Past the end of the track.
    expect(reason(30, 5, 38, 5)).toMatch(/your own track/);
  });

  it("is suggested for two stuck trains, and once built and backed up into, they pass there", () => {
    const { world, a, b } = plainLine();
    for (let t = 0; t < 30 && !world.jam(a); t += 0.25) world.step(0.25);
    expect(world.jam(a)?.ring).toEqual([a, b]);
    const suggestion = world.suggestLoop(a.id);
    expect(suggestion).not.toBeNull();
    unwrap(world.layLoop(suggestion!.from.x, suggestion!.from.y, suggestion!.to.x, suggestion!.to.y));
    expect([a, b].some((t) => world.backUp(t.id).ok)).toBe(true);
    for (let t = 0; t < 2 * 24 * 60; t += 0.25) {
      world.step(0.25);
      expect(world.jam(a)).toBeUndefined();
    }
    expect(a.stats.yesterday.trips).toBeGreaterThan(4);
    expect(b.stats.yesterday.trips).toBeGreaterThan(4);
  });
});
