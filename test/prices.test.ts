import { describe, expect, it } from "vitest";
import { UPKEEP_PER_TRACK_TILE, priceLevel } from "../src/sim/economy";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { COSTS, World, trainCost } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

const YEAR = 12 * MINUTES_PER_DAY;

describe("price level", () => {
  it("starts at half of list prices, rises a tenth a year to list prices in Year 6, and stops at half as much again", () => {
    expect([1, 2, 6, 11, 30].map(priceLevel)).toEqual([0.5, 0.6, 1, 1.5, 1.5]);
  });

  it("makes track, a station and a train cost half in Year 1 what they cost in Year 6", () => {
    const spent = (year: number) => {
      const world = new World(20, 10);
      world.time = (year - 1) * YEAR;
      world.money = 10_000_000;
      unwrap(world.layTrack(World.trackPath(0, 0, 9, 0)));
      const station = unwrap(world.placeStation(5, 5, "x"));
      unwrap(world.addTrain(station.id, 2));
      return 10_000_000 - world.money!;
    };
    expect(spent(6)).toBe(9 * COSTS.track + COSTS.station + trainCost(2));
    expect(spent(1)).toBe(spent(6) / 2);
  });

  it("charges the year's last upkeep at that year's prices and the next at the new year's, and says prices went up", () => {
    const world = new World(20, 10);
    world.money = 10_000_000;
    unwrap(world.layTrack(World.trackPath(0, 0, 10, 0)));
    const tiles = [...world.track].filter((m) => m !== 0).length;
    world.time = YEAR - 0.25;
    run(world, 0.25);
    expect(world.ledger.yesterday.upkeep).toBe(Math.round(tiles * UPKEEP_PER_TRACK_TILE * 0.5));
    expect(world.news.some((n) => n.text.startsWith("Prices go up for Year 2") && n.text.includes("60%"))).toBe(true);
    run(world, MINUTES_PER_DAY);
    expect(world.ledger.yesterday.upkeep).toBe(Math.round(tiles * UPKEEP_PER_TRACK_TILE * 0.6));
  });
});
