import { describe, expect, it } from "vitest";
import { N } from "../src/sim/dir";
import { depotNote } from "../src/sim/status";
import type { Terrain } from "../src/sim/terrain";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

const MAIN_LINE = "The main line belongs to the railway: your track can only cross it, straight across. Its depot supplies freight stations within 6 tiles";

/** A 30×14 map of grass with `paint` choosing other ground. */
function map(paint: (x: number, y: number) => Terrain = () => "grass"): World {
  const world = new World(30, 14, Array.from({ length: 30 * 14 }, (_, i) => paint(i % 30, Math.floor(i / 30))));
  world.money = 10_000_000;
  return world;
}

/** Marks `path` as the railway's main line, laid as track. */
function mainLine(world: World, path: Array<[number, number]>): void {
  unwrap(world.layTrack(path));
  for (const [x, y] of path) world.mainLine.add(world.index(x, y));
}

/** A main line straight along y 6, with the depot on it at x 18 to 21. */
function straightLine(): World {
  const world = map();
  mainLine(world, World.trackPath(0, 6, 29, 6));
  unwrap(world.placeStation(20, 6, "x", N, true));
  return world;
}

/** The reason a Track drag has no route, or the route's first problem, as the player would be told. */
function refusal(world: World, ax: number, ay: number, bx: number, by: number): string | null {
  const plan = world.trackPlan(ax, ay, bx, by);
  return "reason" in plan ? plan.reason : world.checkTrack(plan.path);
}

describe("why a Track drag is refused", () => {
  it("lays a route square across the main line", () => {
    const world = straightLine();
    const plan = world.trackPlan(10, 2, 10, 10);
    expect("path" in plan).toBe(true);
    expect(refusal(world, 10, 2, 10, 10)).toBeNull();
  });

  it("names what is on an end that can't take track", () => {
    const world = map((x) => (x >= 20 && x <= 22 ? "water" : "grass"));
    world.addTown("Midby", 15, 6, [world.index(15, 6)]);
    expect(refusal(world, 5, 6, 15, 6)).toBe("Cannot build over houses in Midby");
    expect(refusal(world, 5, 6, 21, 6)).toBe("A bridge must reach land at both ends");
    expect(refusal(world, 5, 6, 35, 6)).toBe("Track must stay on the map");
  });

  it("says an end on the main line can't join it, and what the main line is for", () => {
    const world = straightLine();
    expect(refusal(world, 10, 2, 10, 6)).toBe(MAIN_LINE);
    expect(refusal(world, 20, 6, 20, 10)).toBe(MAIN_LINE);
  });

  it("says so when the only way through would join the main line", () => {
    // A main line in steps from the top left corner to the bottom edge: every piece of it turns, so nothing can cross it.
    const world = map();
    const steps: Array<[number, number]> = [];
    for (let i = 0; i < 14; i++) steps.push([i, i], [i + 1, i]);
    mainLine(world, steps);
    expect(world.planTrack(20, 2, 4, 10)).toBeNull();
    expect(refusal(world, 20, 2, 4, 10)).toBe(MAIN_LINE);
  });

  it("names what else is in the way, not the main line the straight drag runs along", () => {
    // A main line along y 6 that turns down at x 20; the far end is walled in by houses.
    const world = map();
    mainLine(world, [...World.trackPath(0, 6, 20, 6), ...World.trackPath(20, 7, 20, 13)]);
    const ring = [[19, 1], [20, 1], [21, 1], [19, 2], [21, 2], [19, 3], [20, 3], [21, 3]].map(([x, y]) => world.index(x!, y!));
    world.addTown("Midby", 20, 0, ring);
    expect(refusal(world, 16, 10, 20, 2)).toBe("Cannot build over houses in Midby");
    // Track along x then y would turn onto the main line first; that used to be the reason given.
    expect(world.checkTrack(World.trackPath(16, 10, 20, 2))).toBe(MAIN_LINE);
  });

  it("says there is no way nearby when nothing on the straight drag is in the way", () => {
    // Houses wall in the far end on three sides, and on the fourth your track turns a corner: the route only runs
    // straight over other track, so it can't get in, though track laid straight down would only join yours.
    const world = map();
    world.addTown("Midby", 20, 12, [world.index(19, 10), world.index(21, 10), world.index(20, 11)]);
    unwrap(world.layTrack([...World.trackPath(10, 9, 20, 9), ...World.trackPath(20, 8, 20, 5)]));
    expect(world.checkTrack(World.trackPath(20, 2, 20, 10))).toBeNull();
    expect(refusal(world, 20, 2, 20, 10)).toBe("No way for track within 4 tiles of this drag: go round in shorter drags");
  });

  it("says when there isn't the money, once there is a route", () => {
    const world = straightLine();
    world.money = 1_000;
    expect(refusal(world, 10, 2, 10, 10)).toMatch(/^Not enough money: that costs/);
  });
});

describe("the depot's marker", () => {
  it("says what the depot is for, and where its materials go once there is an interchange", () => {
    const world = straightLine();
    const depot = world.depots()[0]!;
    expect(depotNote(world, depot)).toBe("Railway depot: the railway's trains bring materials here.\nBuild a freight station within 6 tiles and they go to your yard.");
    unwrap(world.layTrack(World.trackPath(14, 9, 26, 9)));
    const yard = unwrap(world.placeStation(20, 9, "x", N));
    expect(depotNote(world, depot)).toBe(`Railway depot: the railway's trains bring materials here.\nThey go on to ${yard.name}.`);
  });
});
