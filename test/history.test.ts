import { describe, expect, it } from "vitest";
import { HISTORY_DAYS, POPULATION_HOURS, operatingProfit } from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** Steps the world to just after game time `until`. */
function runTo(world: World, until: number): void {
  while (world.time <= until) world.step(0.25);
}

/** Two towns with a passenger station each on one line, and a train running between them. */
function railway(money: number | null = 5_000_000) {
  const world = new World(40, 16);
  const west = world.addTown("Westby", 4, 6, [world.index(4, 6), world.index(5, 6), world.index(3, 6)]);
  world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  world.money = money;
  const train = unwrap(world.addTrain(a.id, 2));
  unwrap(world.setTimetable(train.id, [{ stationId: a.id, dwell: 0, departures: [] }, { stationId: b.id, dwell: 0, departures: [] }]));
  return { world, west, train };
}

describe("daily history", () => {
  it("keeps each day's numbers at midnight, matching the day's books", () => {
    const { world, west, train } = railway();
    expect(world.history).toEqual([]);
    for (let day = 1; day <= 3; day++) {
      runTo(world, day * MINUTES_PER_DAY);
      expect(world.history).toHaveLength(day);
      const snap = world.history.at(-1)!;
      expect(snap.day).toBe(day);
      expect(snap.profit).toBe(operatingProfit(world.ledger.yesterday));
      expect(snap.riders).toBe(world.trains[0]!.stats.yesterday.riders);
      expect(snap.lines[train.id]).toBe(train.stats.yesterday.earned - train.stats.yesterday.running);
      expect(snap.population[west.id]).toBe(world.population(west));
      expect(snap.netWorth).not.toBeNull();
    }
    expect(world.history.some((d) => d.riders > 0)).toBe(true);
  });

  it("keeps no money figures where building is free", () => {
    const { world } = railway(null);
    runTo(world, MINUTES_PER_DAY);
    expect(world.history[0]!.money).toBeNull();
    expect(world.history[0]!.netWorth).toBeNull();
  });

  it("keeps only the last ten years", () => {
    const { world } = railway();
    runTo(world, (HISTORY_DAYS + 3) * MINUTES_PER_DAY);
    expect(world.history).toHaveLength(HISTORY_DAYS);
    expect(world.history[0]!.day).toBe(4);
  });

  it("saves the history, and older saves start with none", () => {
    const { world } = railway();
    runTo(world, 3 * MINUTES_PER_DAY);
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    expect(unwrap(deserializeWorld(data)).history).toEqual(world.history);
    delete data.history;
    expect(unwrap(deserializeWorld(data)).history).toEqual([]);
  });
});

describe("hourly population", () => {
  it("keeps each town's people at the top of every hour, midnight's moves included, for the last two days", () => {
    const { world } = railway();
    runTo(world, 3 * MINUTES_PER_DAY);
    const hours = world.populationHours;
    expect(hours).toHaveLength(POPULATION_HOURS);
    expect(hours.map((h) => h.hour)).toEqual(Array.from({ length: POPULATION_HOURS }, (_, i) => 3 * 24 - POPULATION_HOURS + 1 + i));
    expect(hours.at(-1)!.population).toEqual(Object.fromEntries(world.towns.map((t) => [t.id, t.residents])));
    // The midnight figure is the one the day's history keeps, taken after people moved.
    expect(hours.find((h) => h.hour === 2 * 24)!.population).toEqual(world.history.find((d) => d.day === 2)!.population);
  });

  it("saves the hours, and older saves start with none", () => {
    const { world } = railway();
    runTo(world, MINUTES_PER_DAY / 2);
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    expect(unwrap(deserializeWorld(data)).populationHours).toEqual(world.populationHours);
    delete data.populationHours;
    expect(unwrap(deserializeWorld(data)).populationHours).toEqual([]);
  });
});
