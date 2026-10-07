import { describe, expect, it } from "vitest";
import { runningCost } from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY, YEAR_DAYS } from "../src/sim/time";
import { BREAKDOWN_MAX, OVERHAUL_SHARE, WEAR_COST_MAX, ageYears, breakdownChance, reliability, roll, wearFactor } from "../src/sim/wear";
import { World, trainCost } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

const YEAR = YEAR_DAYS * MINUTES_PER_DAY;

function railway() {
  const world = new World(40, 16);
  world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  world.money = 50_000_000;
  const train = unwrap(world.addTrain(a.id, 2));
  unwrap(world.setTimetable(train.id, [{ stationId: a.id, dwell: 0, departures: [] }, { stationId: b.id, dwell: 0, departures: [] }]));
  return { world, train };
}

describe("wear", () => {
  it("raises running costs and breakdowns with age, up to a limit", () => {
    expect(wearFactor(0)).toBe(1);
    expect(wearFactor(2)).toBeGreaterThan(wearFactor(1));
    expect(wearFactor(100)).toBe(1 + WEAR_COST_MAX);
    expect(breakdownChance(0)).toBe(0);
    expect(breakdownChance(100)).toBe(BREAKDOWN_MAX);
    expect(reliability(0)).toBe(1);
    expect(reliability(100)).toBe(0.5);
    expect(ageYears(0, 1.5 * YEAR)).toBeCloseTo(1.5);
  });

  it("rolls the same every time, spread over [0, 1)", () => {
    const rolls = Array.from({ length: 2000 }, (_, h) => roll(3, h));
    expect(rolls.every((r) => r >= 0 && r < 1)).toBe(true);
    expect(roll(3, 7)).toBe(roll(3, 7));
    const mean = rolls.reduce((a, b) => a + b, 0) / rolls.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });

  it("charges an old train more to run than a new one", () => {
    const { world, train } = railway();
    const hour = () => {
      const before = train.stats.today.running;
      const at = world.time;
      while (world.time < at + 60) world.step(0.25);
      return train.stats.today.running - before;
    };
    world.step(0.25);
    const fresh = hour();
    expect(fresh).toBe(world.runningPrice(train.cars, train.model));
    train.builtAt = world.time - 3 * YEAR;
    train.brokenUntil = null;
    const old = hour();
    // Older, so dearer at the same price level (any repair bill only adds to it).
    expect(old).toBeGreaterThanOrEqual(Math.round(runningCost(train.cars, train.model) * wearFactor(3) * world.priceLevel()));
    expect(old).toBeGreaterThan(fresh);
  });

  it("breaks an old train down now and then: it stands still until repaired", () => {
    const { world, train } = railway();
    train.builtAt = world.time - 10 * YEAR;
    let broke = 0;
    let stoodStill = true;
    for (let t = 0; t < 3 * MINUTES_PER_DAY; t += 0.25) {
      const was = train.brokenUntil;
      const head = train.path[0]!.tile;
      const progress = train.progress;
      world.step(0.25);
      if (was === null && train.brokenUntil !== null) broke++;
      if (was !== null && world.time < was && (train.path[0]!.tile !== head || train.progress !== progress)) stoodStill = false;
    }
    expect(broke).toBeGreaterThan(0);
    expect(stoodStill).toBe(true);
  });

  it("never breaks a new train down", () => {
    const { world, train } = railway();
    for (let t = 0; t < MINUTES_PER_DAY; t += 0.25) {
      world.step(0.25);
      expect(train.brokenUntil).toBeNull();
    }
  });

  it("overhauls a train to good as new, for a share of its price", () => {
    const { world, train } = railway();
    train.builtAt = world.time - 4 * YEAR;
    train.brokenUntil = world.time + 30;
    const money = world.money!;
    const cost = unwrap(world.overhaulTrain(train.id));
    expect(cost).toBe(Math.round(world.trainPrice(train.cars, train.model) * OVERHAUL_SHARE));
    expect(world.money).toBe(money - cost);
    expect(train.builtAt).toBe(world.time);
    expect(train.brokenUntil).toBeNull();
    world.money = 0;
    expect(world.overhaulTrain(train.id).ok).toBe(false);
  });

  it("saves wear, and trains in older saves count as new", () => {
    const { world, train } = railway();
    train.builtAt = 5;
    train.brokenUntil = world.time + 40;
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data)).trains[0]!;
    expect([loaded.builtAt, loaded.brokenUntil]).toEqual([5, train.brokenUntil]);
    for (const t of data.trains) {
      delete t.builtAt;
      delete t.brokenUntil;
    }
    const old = unwrap(deserializeWorld(data)).trains[0]!;
    expect([old.builtAt, old.brokenUntil]).toEqual([world.time, null]);
  });
});
