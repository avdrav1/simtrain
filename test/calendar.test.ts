import { describe, expect, it } from "vitest";
import { ironRailPrice, priceLevel, steelRailPrice } from "../src/sim/history";
import { MINUTES_PER_DAY, dayName } from "../src/sim/time";
import { World } from "../src/sim/world";

describe("the historical record", () => {
  it("sets the price level from the wholesale price index", () => {
    expect([priceLevel(1835), priceLevel(1865), priceLevel(1890)]).toEqual([0.5, 0.93, 0.41]);
  });

  it("prices rails a ton at the market, iron before steel and iron after 1866 by the price index", () => {
    expect([steelRailPrice(1867), steelRailPrice(1898), steelRailPrice(1850), steelRailPrice(1930)]).toEqual([166, 17.6, 166, 28]);
    expect([ironRailPrice(1850), ironRailPrice(1840)]).toEqual([47.88, 69.38]);
    expect(ironRailPrice(1880)).toBe(Math.round(((86.75 * 100.2) / 173.8) * 100) / 100);
  });

  it("sells iron rails until 1884 and steel from 1867", () => {
    const onSale = (startYear: number) => {
      const world = new World(4, 4);
      world.startYear = startYear;
      return world.railsOnSale();
    };
    expect([onSale(1866), onSale(1870), onSale(1884)]).toEqual([["iron"], ["iron", "steel"], ["steel"]]);
  });

  it("names days by month and calendar year", () => {
    expect(dayName(1, 1875)).toBe("January 1875");
    expect(dayName(1, 1875, true)).toBe("Jan 1875");
  });

  it("reaches a month on its first day", () => {
    const world = new World(4, 4);
    world.startYear = 1875;
    world.time = MINUTES_PER_DAY + 23 * 60;
    expect(world.reached([1875, 3])).toBe(false);
    world.time = 2 * MINUTES_PER_DAY;
    expect(world.reached([1875, 3])).toBe(true);
    expect(world.reached([1874, 12])).toBe(true);
  });
});
