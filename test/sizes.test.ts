import { describe, expect, it } from "vitest";
import { MAP_SIZES, MAP_SIZE_NAMES, buildReferenceNetwork, createScenario } from "../src/sim/scenario";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { parseSize, scenarioQuery } from "../src/ui/scenario";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

describe("map sizes", () => {
  it("go up in size, towns and time", () => {
    const configs = MAP_SIZE_NAMES.map((n) => MAP_SIZES[n]);
    for (let i = 1; i < configs.length; i++) {
      expect(configs[i]!.size).toBeGreaterThan(configs[i - 1]!.size);
      expect(configs[i]!.towns).toBeGreaterThan(configs[i - 1]!.towns);
      expect(configs[i]!.deadlineDay).toBeGreaterThanOrEqual(configs[i - 1]!.deadlineDay);
    }
  });

  it.each(MAP_SIZE_NAMES.filter((n) => n !== "normal").flatMap((n) => [1, 2, 42].map((seed) => [n, seed] as const)))(
    "%s map %i can be won by the reference network, in the red never",
    (name, seed) => {
      const config = MAP_SIZES[name];
      const world = createScenario(seed, config);
      expect(world.width).toBe(config.size);
      expect(world.towns).toHaveLength(config.towns);
      expect(new Set(world.towns.map((t) => t.name)).size).toBe(config.towns);
      unwrap(buildReferenceNetwork(world));
      while (world.time < config.deadlineDay * MINUTES_PER_DAY) world.step(0.25);
      expect(world.goal!.status).toBe("won");
      expect(world.money!).toBeGreaterThanOrEqual(0);
    },
  );

  it("go in the link, and come back out of it", () => {
    expect(scenarioQuery({ mode: "game", seed: 7, money: "free", size: "huge" }, () => 0)).toBe("?seed=7&size=huge");
    expect(scenarioQuery({ mode: "game", seed: 7, money: "free", size: "normal", islands: true }, () => 0)).toBe("?seed=7&islands");
    expect(parseSize("large")).toBe("large");
    expect(parseSize(null)).toBe("normal");
    expect(parseSize("gigantic")).toBe("normal");
  });
});
