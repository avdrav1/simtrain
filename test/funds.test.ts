import { describe, expect, it } from "vitest";
import { FundsWatch, LOW_FUNDS_DAYS, LOW_FUNDS_REARM_DAYS, dayBills } from "../src/sim/funds";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/** Two towns 30 tiles apart, each with a passenger station on a line along row 10, and a goal in play. */
function twoTowns(money: number) {
  const world = new World(40, 16);
  world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  unwrap(world.placeStation(4, 10, "x"));
  unwrap(world.placeStation(34, 10, "x"));
  world.money = money;
  world.goal = { deadlineDay: 9, startingFunds: money, status: "playing", connected: [], endedAt: null, bankrupt: false };
  return world;
}

/** Runs the clock over the next midnight. */
function overMidnight(world: World): void {
  world.time = (Math.floor(world.time / MINUTES_PER_DAY) + 1) * MINUTES_PER_DAY - 1;
  run(world, 2);
}

describe("funds warnings", () => {
  it("count tonight's upkeep as the midnight charges it, biggest bill first", () => {
    const world = twoTowns(1_000_000);
    unwrap(world.takeLoan());
    const bills = dayBills(world);
    expect(bills.bills.map((b) => b.label)).toEqual(["loan interest", "station upkeep", "track upkeep"]);
    overMidnight(world);
    const upkeep = bills.bills.filter((b) => b.label.endsWith("upkeep")).reduce((s, b) => s + b.amount, 0);
    expect(upkeep).toBe(world.ledger.yesterday.upkeep);
    expect(bills.total).toBe(world.ledger.yesterday.upkeep + world.ledger.yesterday.interest);
  });

  it("warn once as cash falls below two days of bills, and again only after it climbs well back", () => {
    const world = twoTowns(1_000_000);
    const watch = new FundsWatch(world);
    const total = dayBills(world).total;
    expect(watch.check(world)).toBeNull();
    world.money = LOW_FUNDS_DAYS * total - 1;
    expect(watch.check(world)?.kind).toBe("low");
    expect(watch.check(world)).toBeNull();
    // Hovering about the line warns no more.
    world.money = LOW_FUNDS_DAYS * total + 1;
    expect(watch.check(world)).toBeNull();
    world.money = LOW_FUNDS_DAYS * total - 1;
    expect(watch.check(world)).toBeNull();
    // Back above four days' bills, the next fall warns again.
    world.money = LOW_FUNDS_REARM_DAYS * total;
    expect(watch.check(world)).toBeNull();
    world.money = 0;
    expect(watch.check(world)?.kind).toBe("low");
  });

  it("warn when a midnight leaves the company in the red, one midnight short of bankruptcy", () => {
    const world = twoTowns(1_000);
    const watch = new FundsWatch(world);
    // Already low when the game was opened: not warned again.
    expect(watch.check(world)).toBeNull();
    overMidnight(world);
    expect(world.redMidnights).toBe(1);
    const warning = watch.check(world);
    expect(warning?.kind).toBe("red");
    expect(warning?.bills.bills[0]?.label).toBe("station upkeep");
    expect(watch.check(world)).toBeNull();
    overMidnight(world);
    expect(world.goal!.bankrupt).toBe(true);
    expect(watch.check(world)).toBeNull();
  });

  it("stay quiet where the company can't go bankrupt", () => {
    const world = twoTowns(1_000_000);
    world.unlimitedMoney = true;
    const watch = new FundsWatch(world);
    world.money = -1;
    overMidnight(world);
    expect(watch.check(world)).toBeNull();
    expect(watch.low(world)).toBe(false);
  });
});
