import { describe, expect, it } from "vitest";
import { TARGET_GROWTH, TARGET_MIN_GAIN } from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { createShowcase } from "../src/sim/scenario";
import { MINUTES_PER_DAY, YEAR_DAYS } from "../src/sim/time";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function runTo(world: World, until: number): void {
  while (world.time <= until) world.step(0.25);
}

/** Two towns joined by a running line, with a goal to connect them and money. */
function railway() {
  const world = new World(40, 16);
  world.addTown("Westby", 4, 6, [world.index(4, 6), world.index(5, 6), world.index(3, 6)]);
  world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  world.money = 5_000_000;
  world.goal = { deadlineDay: 9, startingFunds: 5_000_000, status: "playing", connected: [], endedAt: null, bankrupt: false };
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  const train = unwrap(world.addTrain(a.id, 2));
  unwrap(world.setTimetable(train.id, [{ stationId: a.id, dwell: 0, departures: [] }, { stationId: b.id, dwell: 0, departures: [] }]));
  return { world, train };
}

describe("yearly targets", () => {
  it("are set once the goal is won, for what is left of the year", () => {
    const { world } = railway();
    expect(world.yearTargets).toBeNull();
    for (let t = 0; t < 600 && world.goal!.status === "playing"; t += 0.25) world.step(0.25);
    expect(world.goal!.status).toBe("won");
    const targets = world.yearTargets!;
    expect(targets.year).toBe(1);
    // A quarter more (at least TARGET_MIN_GAIN), less over the part year that is left.
    const worth = world.netWorth()!;
    expect(targets.netWorth).toBeGreaterThan(worth);
    expect(targets.netWorth - worth).toBeLessThanOrEqual(Math.max(TARGET_MIN_GAIN, worth * TARGET_GROWTH) + 10_000);
    expect(world.targetProgress()).toHaveLength(3);
  });

  it("are judged at the year's close, then set afresh for the next year", () => {
    const { world } = railway();
    for (let t = 0; t < 600 && world.goal!.status === "playing"; t += 0.25) world.step(0.25);
    world.yearTargets = { year: 1, netWorth: 1, riders: 1 };
    runTo(world, YEAR_DAYS * MINUTES_PER_DAY);
    const report = world.years[0]!;
    expect(report.targets.map((t) => t.met)).toEqual([true, report.targets[1]!.met, true]);
    expect(world.yearTargets!.year).toBe(2);
    // A full year after a full year: more riders than last year.
    expect(world.yearTargets!.riders).toBeGreaterThan(report.riders);
  });

  it("are missed when not reached", () => {
    const { world } = railway();
    for (let t = 0; t < 600 && world.goal!.status === "playing"; t += 0.25) world.step(0.25);
    world.yearTargets = { year: 1, netWorth: 1e12, riders: 1e9 };
    runTo(world, YEAR_DAYS * MINUTES_PER_DAY);
    const met = world.years[0]!.targets.map((t) => t.met);
    expect([met[0], met[2]]).toEqual([false, false]);
  });

  it("start from year 1 in a showcase with money, and not where building is free", () => {
    expect(createShowcase(1).world.yearTargets?.year).toBe(1);
    expect(createShowcase(1, undefined, false, null).world.yearTargets).toBeNull();
  });

  it("are saved", () => {
    const { world } = railway();
    world.yearTargets = { year: 1, netWorth: 2_000_000, riders: 500 };
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    expect(unwrap(deserializeWorld(data)).yearTargets).toEqual(world.yearTargets);
    delete data.yearTargets;
    expect(unwrap(deserializeWorld(data)).yearTargets).toBeNull();
  });
});
