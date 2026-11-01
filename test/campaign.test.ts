import { describe, expect, it } from "vitest";
import { CAMPAIGN, type Feature, STAR_FUNDS_SHARE, campaignStars, createCampaignLevel, offers } from "../src/sim/campaign";
import { STOCKPILE_CAPACITY } from "../src/sim/industry";
import { MISSIONS } from "../src/sim/mission";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { buildFirstLine, buildReferenceNetwork, createMap, createScenario } from "../src/sim/scenario";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { MAX_CARS } from "../src/sim/train";
import type { World } from "../src/sim/world";
import { lessonFor } from "../src/ui/lesson";
import { adoptionsOf } from "./catchment-maps";
import { lineThroughEveryTown, passengerLine, passengerTrain, playAcrossTheWater, playBuildingMaterials, playEveryHalfHour, playSharingTheLine, ringLine, ringTrains } from "./campaign-play";
import { feedWorks } from "./steel-play";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** An island town: one no land path reaches from the first town. */
function hasIslandTown(world: World): boolean {
  const seen = new Uint8Array(world.width * world.height);
  const start = world.towns[0]!;
  const queue = [world.index(start.x, start.y)];
  seen[queue[0]!] = 1;
  while (queue.length > 0) {
    const t = queue.pop()!;
    const x = t % world.width;
    const y = Math.floor(t / world.width);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
      if (nx < 0 || ny < 0 || nx >= world.width || ny >= world.height) continue;
      const n = world.index(nx, ny);
      if (seen[n] || world.terrain[n] === "water") continue;
      seen[n] = 1;
      queue.push(n);
    }
  }
  return world.towns.some((town) => !seen[world.index(town.x, town.y)]);
}

/** Runs the map until its goal is won or lost, or the deadline passes; the least money it had on the way. */
function playOut(world: World): number {
  let lowest = world.money!;
  const end = world.goal!.deadlineDay * MINUTES_PER_DAY;
  while (world.goal!.status === "playing" && world.time < end) {
    world.step(0.25);
    lowest = Math.min(lowest, world.money!);
  }
  return lowest;
}

const PASSENGER_TOOLS: Feature[] = ["station", "track", "train"];

/** Each map's reference play, built with the player's tools, and what of the map's offer it uses. */
const PLAYS: Array<{ play: (world: World) => void; uses: Feature[] }> = [
  { play: (world) => unwrap(buildReferenceNetwork(world)), uses: PASSENGER_TOOLS },
  { play: (world) => lineThroughEveryTown(world, 3), uses: PASSENGER_TOOLS },
  { play: playAcrossTheWater, uses: [...PASSENGER_TOOLS, "loan"] },
  { play: playBuildingMaterials, uses: [...PASSENGER_TOOLS, "freight"] },
  { play: playSharingTheLine, uses: PASSENGER_TOOLS },
  { play: feedWorks, uses: [...PASSENGER_TOOLS, "freight"] },
  { play: playEveryHalfHour, uses: [...PASSENGER_TOOLS, "signal"] },
];

describe("the campaign", () => {
  it("has a reference play for every map", () => {
    expect(PLAYS).toHaveLength(CAMPAIGN.length);
  });

  it.each(CAMPAIGN.map((level, i) => [i + 1, level.name, i] as const))("map %i, %s, is won by its reference play with a month to spare", (_n, _name, i) => {
    const level = CAMPAIGN[i]!;
    const world = createCampaignLevel(i);
    expect(world.campaign).toEqual({ level: i });
    expect(world.startYear).toBe(level.config.startYear);
    expect(world.towns).toHaveLength(level.config.towns);
    expect(world.goal!.deadlineDay).toBe(level.config.deadlineDay);
    if (level.config.islandTown) expect(hasIslandTown(world)).toBe(true);
    // Fixed seeds: the same map every time.
    const again = level.goal.kind === "connect" ? createScenario(level.seed, level.config) : createMap(level.seed, level.config);
    expect(again.towns.map((t) => [t.name, t.x, t.y])).toEqual(world.towns.map((t) => [t.name, t.x, t.y]));
    const { play, uses } = PLAYS[i]!;
    for (const feature of uses) expect(offers(world, feature)).toBe(true);
    const adopted = adoptionsOf(world);
    play(world);
    const lowest = playOut(world);
    expect(world.goal!.status).toBe("won");
    // Towns grow through the play, and their squares with them, but no station of the play's is left spare for one to take in.
    expect(adopted).toEqual([]);
    // History waits until the goal is behind the company.
    expect(world.era.beats).toEqual([]);
    // Playing it the way the map teaches ticks off every one of its tips, so none is left standing.
    expect((lessonFor(world)?.tips ?? []).filter((t) => !t.done).map((t) => t.id)).toEqual([]);
    expect(lowest).toBeGreaterThanOrEqual(0);
    expect(world.goal!.endedAt!).toBeLessThanOrEqual((level.config.deadlineDay - 1) * MINUTES_PER_DAY);
    // Winning and a month to spare; only a map that has to borrow misses the third star.
    expect(campaignStars(world)).toBeGreaterThanOrEqual(2);
  });

  it("starts each counted map on its money, with nothing counted yet", () => {
    CAMPAIGN.forEach((level, i) => {
      if (level.goal.kind === "connect") return;
      const goal = createCampaignLevel(i).goal!;
      expect(goal.startingFunds).toBe(level.goal.funds);
      if (level.goal.kind === "steel") expect(goal.steel).toEqual({ target: level.goal.target, made: 0 });
      else expect(goal.quota).toEqual({ kind: level.goal.kind, target: level.goal.target, done: 0 });
    });
  });

  it("map 2 isn't won by a first line: one 1-car train between two towns carries too few", () => {
    const world = createCampaignLevel(1);
    unwrap(buildFirstLine(world));
    playOut(world);
    expect(world.goal!.status).toBe("lost");
    expect(world.goal!.quota!.done).toBeLessThan(world.goal!.quota!.target * 0.5);
  });

  it("map 3 can't be built on the money in hand: the line needs a loan", () => {
    expect(() => lineThroughEveryTown(createCampaignLevel(2), 1)).toThrow(/money/i);
    expect(buildReferenceNetwork(createCampaignLevel(2)).ok).toBe(false);
  });

  it("map 5 isn't won by one train, however long, nor by two with no loop to pass at", () => {
    const one = createCampaignLevel(4);
    passengerTrain(one, passengerLine(one, one.towns).stations, MAX_CARS);
    playOut(one);
    expect(one.goal!.status).toBe("lost");
    const two = createCampaignLevel(4);
    const { stations } = passengerLine(two, two.towns);
    passengerTrain(two, stations, 1);
    passengerTrain(two, [...stations].reverse(), 1);
    playOut(two);
    expect(two.goal!.status).toBe("lost");
  });

  it("map 7 isn't won without signals: the ring holds two trains, and a third gets them stuck", () => {
    const two = createCampaignLevel(6);
    ringTrains(two, ringLine(two).stations, 2, 1);
    playOut(two);
    expect(two.goal!.status).toBe("lost");
    expect(two.goal!.quota!.done).toBeLessThan(two.goal!.quota!.target * 0.75);
    const three = createCampaignLevel(6);
    const trains = ringTrains(three, ringLine(three).stations, 3, 1);
    // Up the ring's hills they hold each other up a good part of the day rather than lock solid at the end.
    let steps = 0;
    let held = 0;
    const end = three.goal!.deadlineDay * MINUTES_PER_DAY;
    while (three.goal!.status === "playing" && three.time < end) {
      three.step(0.25);
      steps++;
      if (trains.some((t) => t.status === "blocked")) held++;
    }
    expect(three.goal!.status).toBe("lost");
    expect(held / steps).toBeGreaterThan(0.25);
  });

  it("map 6 asks for less steel than the works' yard holds, so feeding the works is enough", () => {
    const goal = CAMPAIGN[5]!.goal;
    expect(goal.kind).toBe("steel");
    expect(goal.kind === "steel" && goal.target).toBeLessThan(STOCKPILE_CAPACITY);
  });

  it("runs forward in time, up to the steel mission", () => {
    const years = CAMPAIGN.map((level) => level.config.startYear);
    years.forEach((year, i) => i > 0 && expect(year).toBeGreaterThan(years[i - 1]!));
    expect(years.at(-1)!).toBeLessThan(MISSIONS.steel.config.startYear);
  });

  it("offers more map by map: borrowing from map 3, freight from map 4, signals from map 7, and never business or land", () => {
    CAMPAIGN.forEach((level, i) => {
      if (i > 0) expect(level.features).toEqual(expect.arrayContaining([...CAMPAIGN[i - 1]!.features]));
      for (const never of ["business", "land"] as const) expect(level.features).not.toContain(never);
    });
    const first = (feature: Feature) => CAMPAIGN.findIndex((level) => level.features.includes(feature));
    expect([first("loan"), first("freight"), first("signal")]).toEqual([2, 3, 6]);
  });

  it("gives a star for winning, one for a month to spare, and one for keeping a quarter of the money", () => {
    const world = createCampaignLevel(0);
    const goal = world.goal!;
    expect(campaignStars(world)).toBe(0);
    goal.status = "won";
    goal.endedAt = (goal.deadlineDay - 2) * MINUTES_PER_DAY;
    world.money = goal.startingFunds;
    expect(campaignStars(world)).toBe(3);
    world.loan = 500_000;
    expect(campaignStars(world)).toBe(2);
    world.loan = 0;
    world.money = Math.floor(goal.startingFunds * STAR_FUNDS_SHARE) - 1;
    expect(campaignStars(world)).toBe(2);
    goal.endedAt = goal.deadlineDay * MINUTES_PER_DAY - 60;
    expect(campaignStars(world)).toBe(1);
    goal.status = "lost";
    expect(campaignStars(world)).toBe(0);
  });

  it("saves which map it is, and older saves aren't campaign maps", () => {
    const world = createCampaignLevel(2);
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    expect(unwrap(deserializeWorld(data)).campaign).toEqual({ level: 2 });
    delete data.campaign;
    expect(unwrap(deserializeWorld(data)).campaign).toBeNull();
  });

  it("saves a counted goal's count, and older saves load with none", () => {
    const world = createCampaignLevel(1);
    world.goal!.quota!.done = 123;
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    expect(unwrap(deserializeWorld(data)).goal!.quota).toEqual({ kind: "riders", target: world.goal!.quota!.target, done: 123 });
    delete data.goal.quota;
    expect(unwrap(deserializeWorld(data)).goal!.quota).toBeUndefined();
  });
});
