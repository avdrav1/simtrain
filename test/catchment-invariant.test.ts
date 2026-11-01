import { describe, expect, it } from "vitest";
import { CATCHMENT, STATION_LENGTH } from "../src/sim/world";
import { growAll, grownMaps, platformsByFactoriesAndDepots } from "./catchment-maps";

describe("grown squares keep clear", () => {
  it.each(grownMaps())("of every factory, depot and other town on %s grown full", (_name, make) => {
    const world = make();
    growAll(world);
    for (const tiles of platformsByFactoriesAndDepots(world)) expect(world.townNear(tiles)).toBeUndefined();
    for (const a of world.towns) {
      for (const b of world.towns) {
        if (a === b) continue;
        // Two tiles apart, so no platform reaches into both; only two towns at the floor may come closer.
        const [ra, rb] = [world.catchment(a), world.catchment(b)];
        if (ra > CATCHMENT || rb > CATCHMENT) expect(ra + rb).toBeLessThanOrEqual(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) - STATION_LENGTH);
        else expect(ra + rb).toBeLessThan(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)));
      }
    }
  }, 60_000);
});
