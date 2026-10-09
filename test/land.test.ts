import { describe, expect, it } from "vitest";
import { LAND_PRICE, landValue } from "../src/sim/business";
import { UPKEEP_PER_PLOT, serviceOf } from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/**
 * Two towns on row 6, 30 tiles apart, each with a passenger station on a line along row 10
 * (x 3–5 and x 33–35). Open land lies between the towns and the line.
 */
function twoTowns(money: number | null = 5_000_000) {
  const world = new World(40, 16);
  const west = world.addTown("Westby", 4, 6, [world.index(4, 6), world.index(5, 6), world.index(3, 6)]);
  const east = world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  world.money = money;
  return { world, west, east, a, b };
}

describe("buying land", () => {
  it("goes on open land near one of your passenger stations in a town, costs the land price, and blocks your own building", () => {
    const { world } = twoTowns();
    expect(world.checkPlot(20, 2)).toMatch(/within 4 tiles/);
    expect(world.checkPlot(4, 6)).toMatch(/houses/);
    expect(world.checkPlot(6, 10)).toMatch(/Track/);
    const before = world.money!;
    unwrap(world.buyPlot(4, 8));
    expect(before - world.money!).toBe(world.price(LAND_PRICE));
    expect(world.checkPlot(4, 8)).toMatch(/yours already/);
    expect(world.checkBusiness(4, 8, "shop")).toMatch(/your land/);
    expect(world.checkTrack([[4, 8], [5, 8]])).toMatch(/your land/);
    const path = world.planTrack(2, 8, 6, 8);
    expect(path).not.toBeNull();
    expect(path!.some(([x, y]) => x === 4 && y === 8)).toBe(false);
    world.money = 1_000;
    expect(world.checkPlot(5, 8)).toMatch(/Not enough money/);
  });

  it("is worth more as its town grows", () => {
    const { world, west } = twoTowns();
    const plot = unwrap(world.buyPlot(4, 8));
    west.residents = west.residents * 2;
    const value = world.plotValue(plot);
    expect(value).toBe(world.price(landValue(LAND_PRICE, west.residents, plot.boughtPopulation, serviceOf(west.rating))));
    expect(value).toBeGreaterThan(plot.paid);
  });
});

describe("a town building on your land", () => {
  it("buys the plot from you at what it is worth, and builds there", () => {
    const { world, west } = twoTowns();
    const tile = world.index(4, 7);
    const plot = unwrap(world.buyPlot(4, 7));
    const money = world.money!;
    const expected = world.plotValue(plot);
    for (let i = 0; i < 200 && world.buildingOf[tile] !== west.id; i++) world.developTown(west, 1);
    expect(world.buildingOf[tile]).toBe(west.id);
    expect(world.plots).toEqual([]);
    expect(world.plotOf[tile]).toBe(-1);
    expect(world.money! - money).toBe(expected);
    expect(world.moments).toContainEqual(expect.objectContaining({ kind: "land", tile, amount: expected }));
  });
});

describe("selling land", () => {
  it("sells for its value and frees the tile", () => {
    const { world } = twoTowns();
    const plot = unwrap(world.buyPlot(4, 8));
    const value = world.plotValue(plot);
    const before = world.money!;
    expect(unwrap(world.sellPlot(plot.id))).toBe(value);
    expect(world.money! - before).toBe(value);
    expect(world.plotOf[world.index(4, 8)]).toBe(-1);
    expect(world.checkPlot(4, 8)).toBeNull();
  });

  it("can be undone straight after buying, for all it cost", () => {
    const { world } = twoTowns();
    const before = world.money!;
    const plot = unwrap(world.buyPlot(4, 8));
    expect(unwrap(world.undo()).refund).toBe(plot.paid);
    expect(world.money).toBe(before);
    expect(world.plots).toEqual([]);
    expect(world.plotOf[plot.tile]).toBe(-1);
  });

  it("is what bulldozing it does", () => {
    const { world, west } = twoTowns();
    const plot = unwrap(world.buyPlot(4, 8));
    west.residents *= 2;
    const value = world.plotValue(plot);
    const before = world.money!;
    expect(unwrap(world.bulldoze(4, 8))).toBe("plot");
    expect(world.money! - before).toBe(value);
    expect(world.plots).toEqual([]);
  });
});

describe("holding land", () => {
  it("costs its upkeep at midnight", () => {
    const held = twoTowns();
    const bare = twoTowns();
    unwrap(held.world.buyPlot(4, 8));
    unwrap(held.world.buyPlot(5, 8));
    for (const { world } of [held, bare]) {
      world.time = MINUTES_PER_DAY - 0.25;
      world.step(0.25);
    }
    const extra = held.world.ledger.yesterday.upkeep - bare.world.ledger.yesterday.upkeep;
    expect(extra).toBe(2 * UPKEEP_PER_PLOT * held.world.priceLevel());
    expect(extra).toBe(200);
  });

  it("counts in net worth at what it would sell for", () => {
    const { world, west } = twoTowns();
    const before = world.netWorth()!;
    const plot = unwrap(world.buyPlot(4, 8));
    expect(world.netWorth()).toBe(before);
    west.residents *= 2;
    expect(world.netWorth()! - before).toBe(world.plotValue(plot) - plot.paid);
  });

  it("is kept in a saved game, and older saves load with none", () => {
    const { world } = twoTowns();
    const plot = unwrap(world.buyPlot(4, 8));
    unwrap(world.buyPlot(5, 8));
    const saved = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(saved));
    expect(loaded.plots).toEqual(world.plots);
    expect(loaded.plotOf[plot.tile]).toBe(plot.id);
    expect(loaded.nextPlotId).toBe(world.nextPlotId);
    delete saved.plots;
    delete saved.nextPlotId;
    const old = unwrap(deserializeWorld(saved));
    expect(old.plots).toEqual([]);
    expect(old.plotOf.every((id) => id === -1)).toBe(true);
  });
});
