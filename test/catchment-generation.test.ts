import { describe, expect, it } from "vitest";
import { dailySeed } from "../src/leaderboard/shared";
import { CAMPAIGN, createCampaignLevel, createMission } from "../src/sim/campaign";
import { createRun } from "../src/sim/run";
import { MAP_SIZES, MAP_SIZE_NAMES, createScenario } from "../src/sim/scenario";
import { CATCHMENT } from "../src/sim/world";
import { catchmentMaps, mapHash, stationTowns } from "./catchment-maps";
import hashes from "./fixtures/catchment-hashes.json";

// A town's square only says what a station serves: maps come out as they did before squares grew.
describe("generated maps", () => {
  it.each(MAP_SIZE_NAMES)("start every town of a %s map on seeds 1-20 with the square they always had, with room for it", (size) => {
    for (let seed = 1; seed <= 20; seed++) {
      const world = createScenario(seed, MAP_SIZES[size]);
      for (const town of world.towns) {
        expect(world.catchment(town)).toBe(CATCHMENT);
        // The floor never has to override the cap, so a generated map's invariants hold however its towns grow.
        expect(world.catchmentCap(town)).toBeGreaterThanOrEqual(CATCHMENT);
      }
    }
  }, 60_000);

  it("start campaign maps, the steel mission and the daily run the same way", () => {
    const worlds = [...CAMPAIGN.map((_, i) => createCampaignLevel(i)), createMission("steel"), createRun(dailySeed("2026-10-07"), { daily: "2026-10-07" })];
    for (const world of worlds) {
      for (const town of world.towns) {
        expect(world.catchment(town)).toBe(CATCHMENT);
        expect(world.catchmentCap(town)).toBeGreaterThanOrEqual(CATCHMENT);
      }
    }
  });

  const fixture: Record<string, { hash: string; stations?: unknown }> = hashes;
  it.each(catchmentMaps().map((m) => [m.name, m] as const))("make %s exactly as before squares grew", async (_name, map) => {
    const world = map.make();
    const before = fixture[map.name]!;
    expect(await mapHash(world, map.developed)).toBe(before.hash);
    // A developed showcase's grown squares could take in a spare station; none is spare there.
    if (map.developed) expect(stationTowns(world)).toEqual(before.stations);
  }, 60_000);
});

