import { describe, expect, it } from "vitest";
import { MAP_SIZES, createShowcase } from "../src/sim/scenario";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { scenarioQuery } from "../src/ui/scenario";

describe("showcases on big maps", () => {
  it.each([
    ["large", 2],
    ["huge", 7],
  ] as const)("a developed %s map %i runs separate lines with two trains each, joined by changes in shared towns, and keeps them Fair", (size, seed) => {
    const { world, unserved } = createShowcase(seed, MAP_SIZES[size], true, 1_000_000);
    expect(unserved).toEqual([]);
    expect(world.towns).toHaveLength(MAP_SIZES[size].towns);
    const passenger = world.trains.filter((t) => t.kind === "passenger");
    // Lines of about four towns, each with a passing loop and two trains.
    expect(passenger.length).toBeGreaterThanOrEqual(2 * Math.round(MAP_SIZES[size].towns / 4));
    // No two lines share a station.
    const lineOf = new Map<number, string>();
    for (const train of passenger) {
      const key = [...new Set(train.stops.map((s) => s.stationId))].sort().join(",");
      for (const s of train.stops) {
        const seen = lineOf.get(s.stationId);
        expect(seen === undefined || seen === key).toBe(true);
        lineOf.set(s.stationId, key);
      }
    }
    // Lines meet in towns, each at its own station there, so riders can change between them.
    const changes = [...world.routes().values()].flatMap((m) => [...m.values()]).filter((via) => via !== null);
    expect(changes.length).toBeGreaterThan(0);
    for (let t = 0; t < 4 * MINUTES_PER_DAY; t += 0.5) world.step(0.5);
    // Running freely: nobody stuck head-on.
    expect(world.trains.some((t) => t.status === "blocked" && world.trains.find((o) => o.id === t.blockedBy)?.blockedBy === t.id)).toBe(false);
    const avg = world.towns.reduce((s, t) => s + (t.rating ?? 0), 0) / world.towns.length;
    expect(avg).toBeGreaterThan(0.4);
    // Four days of a Huge map: several seconds of work, more on a slow machine.
  }, 20_000);

  it("keep the size in the link", () => {
    expect(scenarioQuery({ mode: "developed", seed: 3, money: 1_000_000, size: "huge" }, () => 0)).toBe("?showcase=developed&seed=3&money=1000000&size=huge");
  });
});
