import { describe, expect, it } from "vitest";
import { UPKEEP_PER_TRACK_TILE } from "../src/sim/economy";
import { priceLevel } from "../src/sim/history";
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
  it("follows the wholesale price index at half of list prices for its 1910–14 base", () => {
    expect([1835, 1865, 1890].map(priceLevel)).toEqual([0.5, 0.93, 0.41]);
  });

  it("holds the first and last years of the index beyond them", () => {
    expect(priceLevel(1820)).toBe(priceLevel(1830));
    expect(priceLevel(1950)).toBe(priceLevel(1914));
  });

  it("prices a station and a train at the start year's share of list", () => {
    const spent = (startYear: number) => {
      const world = new World(20, 10);
      world.startYear = startYear;
      world.money = 10_000_000;
      const station = unwrap(world.placeStation(5, 5, "x"));
      unwrap(world.addTrain(station.id, 2));
      return 10_000_000 - world.money!;
    };
    expect(spent(1865)).toBe(Math.round(COSTS.station * 0.93) + Math.round(trainCost(2) * 0.93));
    expect(spent(1890)).toBe(Math.round(COSTS.station * 0.41) + Math.round(trainCost(2) * 0.41));
  });

  it("charges the year's last upkeep at that year's prices and the next at the new year's, and says prices moved", () => {
    const world = new World(20, 10);
    world.money = 10_000_000;
    unwrap(world.layTrack(World.trackPath(0, 0, 10, 0)));
    const tiles = [...world.track].filter((m) => m !== 0).length;
    world.time = YEAR - 0.25;
    run(world, 0.25);
    expect(world.ledger.yesterday.upkeep).toBe(Math.round(tiles * UPKEEP_PER_TRACK_TILE * priceLevel(1875)));
    expect(world.news.some((n) => n.text.startsWith("Prices fall for 1876") && n.text.includes(`${Math.round(priceLevel(1876) * 100)}%`))).toBe(true);
    run(world, MINUTES_PER_DAY);
    expect(world.ledger.yesterday.upkeep).toBe(Math.round(tiles * UPKEEP_PER_TRACK_TILE * priceLevel(1876)));
  });
});
