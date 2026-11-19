import { describe, expect, it } from "vitest";
import { CAMPAIGN } from "../src/sim/campaign";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";
import { goalSentence, moneyStarText, spareText, tallyTile } from "../src/ui/goal";
import { bonusTitle, objectives } from "../src/ui/objectives";
import { CAMPAIGN_MAPS, mapNumber, starsWon } from "../src/ui/progress";

function goalWorld(): World {
  const world = new World(60, 20);
  world.addTown("Ashford", 8, 6, [world.index(8, 6)]);
  world.addTown("Brookvale", 30, 6, [world.index(30, 6)]);
  world.addTown("Cedar Hill", 52, 6, [world.index(52, 6)]);
  world.money = 760_000;
  world.goal = { deadlineDay: 2, startingFunds: 760_000, status: "playing", connected: [], endedAt: null, bankrupt: false };
  return world;
}

describe("campaign progress in words", () => {
  it("numbers a map out of the whole campaign, the steel mission last", () => {
    expect(CAMPAIGN_MAPS).toBe(CAMPAIGN.length + 1);
    expect(mapNumber(2)).toBe(`Map 3 of ${CAMPAIGN.length + 1}`);
    expect(mapNumber(CAMPAIGN.length)).toBe(`Map ${CAMPAIGN.length + 1} of ${CAMPAIGN.length + 1}`);
  });

  it("adds up the stars won across the maps", () => {
    expect(starsWon({})).toEqual({ won: 0, max: CAMPAIGN.length * 3 });
    expect(starsWon({ 0: 3, 1: 2, 2: 0 })).toEqual({ won: 5, max: CAMPAIGN.length * 3 });
  });
});

describe("goal wording", () => {
  it("says in the goal's sentence that a town counts once a train runs to it", () => {
    const world = goalWorld();
    const sentence = goalSentence(world);
    expect(sentence).toContain("Ashford, Brookvale and Cedar Hill");
    expect(sentence).toContain("a town counts once one of your trains runs between it and another town");
    const all = objectives(world).steps.at(-1)!;
    expect(all.detail).toContain("track alone isn't enough");
  });

  it("states the money star as a target", () => {
    expect(moneyStarText(goalWorld())).toBe("Finish with no loan and $190,000 or more in hand");
  });

  it("names the bonus steps as bonuses away from their heading", () => {
    const { service } = objectives(goalWorld());
    expect(service.title).toBe("Good service");
    expect(bonusTitle(service)).toBe("Bonus: good service");
  });

  it("gives the time to spare in months and hours", () => {
    expect(spareText(MINUTES_PER_DAY + 5 * 60 + 10)).toBe("1 month, 5 h");
    expect(spareText(2 * MINUTES_PER_DAY)).toBe("2 months");
    expect(spareText(12 * 60)).toBe("12 h");
    expect(spareText(20)).toBe("none");
    expect(spareText(-5)).toBe("none");
  });

  it("makes a tile of a counted goal's tally, and none for linking towns", () => {
    const world = goalWorld();
    expect(tallyTile(world)).toBeNull();
    world.goal!.quota = { kind: "riders", target: 2_200, done: 2_213 };
    expect(tallyTile(world)).toEqual({ label: "Riders", value: "2,213", sub: "of 2,200" });
    world.goal!.quota = { kind: "materials", target: 2_400, done: 2_450 };
    expect(tallyTile(world)).toEqual({ label: "Timber and stone", value: "2,450 t", sub: "of 2,400 t" });
    delete world.goal!.quota;
    world.goal!.steel = { target: 150, made: 152 };
    expect(tallyTile(world)).toEqual({ label: "Steel", value: "152 t", sub: "of 150 t" });
  });
});
