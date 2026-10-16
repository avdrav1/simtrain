import { describe, expect, it } from "vitest";
import { CORPORATE_TAX, addLedger, emptyLedger, operatingProfit } from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY, YEAR_DAYS, dayName, formatDateTime } from "../src/sim/time";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** Steps the world to just after game time `until`. */
function runTo(world: World, until: number): void {
  while (world.time <= until) world.step(0.25);
}

/** Two towns 30 tiles apart with a passenger station each on one line, and a train running between them. */
function railway(money: number | null = 5_000_000) {
  const world = new World(40, 16);
  const west = world.addTown("Westby", 4, 6, [world.index(4, 6), world.index(5, 6), world.index(3, 6)]);
  const east = world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  world.money = money;
  const train = unwrap(world.addTrain(a.id, 2));
  unwrap(world.setTimetable(train.id, [{ stationId: a.id, dwell: 0, departures: [] }, { stationId: b.id, dwell: 0, departures: [] }]));
  return { world, west, east, a, b, train };
}

describe("the calendar", () => {
  it("counts each day as a month, twelve to a year", () => {
    expect(formatDateTime(0, 1875)).toBe("Jan 1875 00:00");
    expect(formatDateTime(2 * MINUTES_PER_DAY + 8 * 60, 1875)).toBe("Mar 1875 08:00");
    expect(formatDateTime(YEAR_DAYS * MINUTES_PER_DAY, 1875)).toBe("Jan 1876 00:00");
    expect(dayName(9, 1875)).toBe("September 1875");
    expect(dayName(13, 1875)).toBe("January 1876");
  });
});

describe("closing the year", () => {
  it("adds up the year's days, charges tax on a profit, and starts the next year afresh", () => {
    const { world } = railway();
    const sum = emptyLedger();
    for (let day = 1; day <= YEAR_DAYS; day++) {
      runTo(world, day * MINUTES_PER_DAY);
      if (day < YEAR_DAYS) expect(world.years).toHaveLength(0);
      addLedger(sum, world.ledger.yesterday);
    }
    expect(world.years).toHaveLength(1);
    const report = world.years[0]!;
    expect(report.year).toBe(1);
    // The year's books are the days' books together.
    expect(report.ledger).toEqual(sum);
    expect(report.operatingProfit).toBe(operatingProfit(sum));
    const expected = report.operatingProfit > 0 ? Math.round(report.operatingProfit * CORPORATE_TAX) : 0;
    expect(report.tax).toBe(expected);
    expect(world.ledger.today.tax).toBe(expected);
    expect(world.yearLedger).toEqual(emptyLedger());
  });

  it("charges no tax on a loss, and none at all where building is free", () => {
    const { world, train } = railway();
    world.removeTrain(train.id);
    runTo(world, YEAR_DAYS * MINUTES_PER_DAY);
    expect(world.years[0]!.operatingProfit).toBeLessThan(0);
    expect(world.years[0]!.tax).toBe(0);

    const free = railway(null);
    runTo(free.world, YEAR_DAYS * MINUTES_PER_DAY);
    expect(free.world.years[0]!.tax).toBe(0);
    expect(free.world.years[0]!.netWorth).toBeNull();
    expect(free.world.years[0]!.riders).toBeGreaterThan(0);
  });

  it("values the company: cash, plus businesses and trains at sale value, less the loan", () => {
    const { world, train } = railway();
    unwrap(world.placeBusiness(4, 8, "shop"));
    unwrap(world.takeLoan());
    runTo(world, YEAR_DAYS * MINUTES_PER_DAY);
    const report = world.years[0]!;
    const businesses = world.businesses.reduce((s, b) => s + world.businessValue(b), 0);
    expect(report.businessValue).toBe(businesses);
    expect(report.netWorth).toBe(world.money! + businesses + world.trainResale(train.cars, train.model) - world.loan);
  });

  it("names the best and weakest lines and the town that grew most", () => {
    const { world, west, a, b, train } = railway();
    const other = unwrap(world.addTrain(b.id, 1));
    unwrap(world.setTimetable(other.id, [{ stationId: b.id, dwell: 0, departures: [] }, { stationId: a.id, dwell: 0, departures: [] }]));
    runTo(world, YEAR_DAYS * MINUTES_PER_DAY - 30);
    // Westby has grown over the year by the time it closes.
    for (const t of west.buildings) world.buildingLevel[t] = 4;
    west.residents = world.capacity(west);
    runTo(world, YEAR_DAYS * MINUTES_PER_DAY);
    const report = world.years[0]!;
    expect([report.best!.trainId, report.worst!.trainId].sort()).toEqual([train.id, other.id].sort());
    expect(report.best!.profit).toBeGreaterThanOrEqual(report.worst!.profit);
    expect(report.grew!.name).toBe("Westby");
    expect(report.grew!.to).toBeGreaterThan(report.grew!.from);
  });

  it("keeps each business's takings for the year, adding up to the books", () => {
    const { world } = railway();
    unwrap(world.placeBusiness(4, 8, "shop"));
    unwrap(world.placeBusiness(34, 8, "hotel"));
    runTo(world, 3 * MINUTES_PER_DAY);
    const sum = { ...world.yearLedger };
    addLedger(sum, world.ledger.today);
    expect(world.businesses.reduce((s, b) => s + b.earnedYear, 0)).toBe(sum.business);
  });

  it("saves the year so far and past years, and older saves start the year where they are", () => {
    const { world } = railway();
    runTo(world, (YEAR_DAYS + 2) * MINUTES_PER_DAY);
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data));
    expect(loaded.years).toEqual(world.years);
    expect(loaded.yearLedger).toEqual(world.yearLedger);
    expect(loaded.trains[0]!.year).toEqual(world.trains[0]!.year);
    expect(loaded.yearStartPopulation).toEqual(world.yearStartPopulation);
    delete data.years;
    delete data.yearLedger;
    delete data.yearStartPopulation;
    for (const t of data.trains) delete t.year;
    for (const l of [data.ledger.today, data.ledger.yesterday]) delete l.tax;
    const old = unwrap(deserializeWorld(data));
    expect(old.years).toEqual([]);
    expect(old.yearLedger).toEqual(emptyLedger());
    expect(old.ledger.today.tax).toBe(0);
  });
});
