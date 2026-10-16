import { beforeEach, describe, expect, it } from "vitest";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { COSTS, World } from "../src/sim/world";
import { campaignProgress, levelOpen, nextLevel, recordStars } from "../src/ui/progress";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

describe("unlimited money", () => {
  it("refuses nothing for want of money, and still counts what was spent", () => {
    const world = new World(30, 12);
    world.money = 1_000;
    expect(world.layTrack(World.trackPath(2, 6, 20, 6)).ok).toBe(false);
    world.unlimitedMoney = true;
    unwrap(world.layTrack(World.trackPath(2, 6, 20, 6)));
    expect(world.money).toBeLessThan(0);
    expect(world.ledger.today.building).toBeGreaterThanOrEqual(18 * world.connectionPrice("track", world.defaultRail()));
  });

  it("never goes bankrupt, however long in the red", () => {
    const world = new World(30, 12);
    world.money = -1;
    world.unlimitedMoney = true;
    world.goal = { deadlineDay: 9, startingFunds: 0, status: "playing", connected: [], endedAt: null, bankrupt: false };
    world.time = MINUTES_PER_DAY - 1;
    run(world, 3 * MINUTES_PER_DAY);
    expect(world.goal.status).toBe("playing");
    expect(world.bankruptAt).toBeNull();
  });

  it("is kept in a save, and off in games saved before it", () => {
    const world = new World(20, 10);
    world.money = 5_000;
    world.unlimitedMoney = true;
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    expect(unwrap(deserializeWorld(data)).unlimitedMoney).toBe(true);
    delete data.unlimitedMoney;
    expect(unwrap(deserializeWorld(data)).unlimitedMoney).toBe(false);
  });
});

describe("campaign progress", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    } as Storage;
  });

  it("opens the next map after a win with unlimited money, with no stars, and keeps stars earned fairly", () => {
    expect(levelOpen(1)).toBe(false);
    recordStars(0, 0);
    expect(levelOpen(1)).toBe(true);
    expect(nextLevel()).toBe(1);
    expect(campaignProgress()).toEqual({ 0: 0 });
    recordStars(0, 2);
    recordStars(0, 0);
    expect(campaignProgress()).toEqual({ 0: 2 });
  });
});
