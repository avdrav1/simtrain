import { describe, expect, it } from "vitest";
import { E, bit } from "../src/sim/dir";
import { createScenario } from "../src/sim/scenario";
import type { Terrain } from "../src/sim/terrain";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** A 30×14 map of grass with `paint` choosing other ground. */
function map(paint: (x: number, y: number) => Terrain = () => "grass"): World {
  const world = new World(30, 14, Array.from({ length: 30 * 14 }, (_, i) => paint(i % 30, Math.floor(i / 30))));
  world.money = 10_000_000;
  return world;
}

function plan(world: World, ax: number, ay: number, bx: number, by: number): Array<[number, number]> {
  const path = world.planTrack(ax, ay, bx, by);
  if (!path) throw new Error("no route");
  expect(path[0]).toEqual([ax, ay]);
  expect(path.at(-1)).toEqual([bx, by]);
  expect(world.checkTrack(path)).toBeNull();
  return path;
}

describe("the Track tool's route", () => {
  it("goes round houses in the way", () => {
    const world = map();
    world.addTown("Midby", 15, 6, [world.index(15, 6)]);
    const path = plan(world, 5, 6, 25, 6);
    expect(path).not.toContainEqual([15, 6]);
    expect(world.trackCost(path)).toBe(22 * world.connectionPrice("track", world.defaultRail()));
  });

  it("joins a platform end when the drag stops beside it", () => {
    const world = map();
    unwrap(world.placeStation(11, 6, "x"));
    expect(world.platformEndNear(12, 7)).toEqual({ x: 12, y: 6 });
    expect(world.platformEndNear(13, 6)).toEqual({ x: 12, y: 6 });
    expect(world.platformEndNear(12, 8)).toBeNull();
    expect(world.platformEndNear(11, 6)).toBeNull();
    const e = world.platformEndNear(12, 7)!;
    unwrap(world.layTrack(world.planTrack(20, 9, e.x, e.y)!));
    expect(world.track[world.index(12, 6)]! & bit(E)).toBeTruthy();
  });

  it("goes round a pond when that is cheaper than bridging it, and bridges a river it can't go round", () => {
    const pond = map((x, y) => (x === 15 && y >= 5 && y <= 7 ? "water" : "grass"));
    expect(plan(pond, 5, 6, 25, 6).some(([x, y]) => pond.terrain[pond.index(x, y)] === "water")).toBe(false);
    const river = map((x) => (x === 15 ? "water" : "grass"));
    const path = plan(river, 5, 6, 25, 6);
    expect(path).toContainEqual([15, 6]);
    expect(path).toHaveLength(21);
  });

  it("clears a wood in the way rather than going round it", () => {
    const world = map((x, y) => (x === 15 && y === 6 ? "forest" : "grass"));
    expect(plan(world, 5, 6, 25, 6)).toHaveLength(21);
  });

  it("crosses other track square on but joins it only where the drag ends", () => {
    const world = map();
    unwrap(world.layTrack(World.trackPath(15, 1, 15, 12)));
    const across = plan(world, 5, 6, 25, 6);
    unwrap(world.layTrack(across));
    expect(world.track[world.index(15, 6)]).toBe(0b1111);
    // A corner of track can't be crossed, so the route goes round it.
    const corner = map();
    unwrap(corner.layTrack(World.trackPath(10, 6, 15, 1)));
    const round = plan(corner, 5, 6, 25, 6);
    expect(round).not.toContainEqual([15, 6]);
    for (const [x, y] of round.slice(1, -1)) {
      const mask = corner.track[corner.index(x, y)]!;
      expect([0, 0b0101, 0b1010, 0b1111]).toContain(mask);
    }
    // Dragged onto that line, it joins it there.
    unwrap(corner.layTrack(plan(corner, 12, 4, 15, 3)));
  });

  it("finds nothing when an end is on a house", () => {
    const world = map();
    world.addTown("Midby", 15, 6, [world.index(15, 6)]);
    expect(world.planTrack(5, 6, 15, 6)).toBeNull();
  });

  it("on a generated map, lays what it plans and never costs more than track along x then y", () => {
    const world = createScenario(3);
    world.unlimitedMoney = true;
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    let planned = 0;
    for (let i = 0; i < 150; i++) {
      const [ax, ay] = [rand(world.width), rand(world.height)];
      const [bx, by] = [Math.min(world.width - 1, ax + rand(30)), Math.min(world.height - 1, ay + rand(30))];
      const path = world.planTrack(ax, ay, bx, by);
      const straight = World.trackPath(ax, ay, bx, by);
      if (!path) continue;
      planned++;
      expect(world.checkTrack(path)).toBeNull();
      if (world.checkTrack(straight) === null) expect(world.trackCost(path)).toBeLessThanOrEqual(world.trackCost(straight));
    }
    expect(planned).toBeGreaterThan(50);
  });
});
