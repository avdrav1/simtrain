import { describe, expect, it } from "vitest";
import { growAll, grownMaps, platformsByFactoriesAndDepots } from "./catchment-maps";

describe("grown squares keep clear", () => {
  it.each(grownMaps())("of every factory, depot and other town on %s grown full", (_name, make) => {
    const world = make();
    growAll(world);
    for (const tiles of platformsByFactoriesAndDepots(world)) expect(world.townNear(tiles)).toBeUndefined();
    for (const a of world.towns) {
      for (const b of world.towns) {
        if (a !== b) expect(world.catchment(a) + world.catchment(b)).toBeLessThan(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)));
      }
    }
  }, 60_000);
});
