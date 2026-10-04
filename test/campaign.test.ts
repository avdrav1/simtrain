import { describe, expect, it } from "vitest";
import { CAMPAIGN, STAR_FUNDS_SHARE, campaignStars, createCampaignLevel } from "../src/sim/campaign";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { buildReferenceNetwork, createScenario } from "../src/sim/scenario";
import { MINUTES_PER_DAY } from "../src/sim/time";
import type { World } from "../src/sim/world";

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

describe("the campaign", () => {
  it.each(CAMPAIGN.map((level, i) => [i + 1, level.name, i] as const))("map %i, %s, can be won by the reference network", (_n, _name, i) => {
    const level = CAMPAIGN[i]!;
    const world = createCampaignLevel(i);
    expect(world.campaign).toEqual({ level: i });
    expect(world.towns).toHaveLength(level.config.towns);
    expect(world.goal!.deadlineDay).toBe(level.config.deadlineDay);
    if (level.config.islandTown) expect(hasIslandTown(world)).toBe(true);
    // Fixed seeds: the same map every time.
    expect(createScenario(level.seed, level.config).towns.map((t) => t.name)).toEqual(world.towns.map((t) => t.name));
    unwrap(buildReferenceNetwork(world));
    const end = level.config.deadlineDay * MINUTES_PER_DAY;
    while (world.goal!.status === "playing" && world.time < end) world.step(0.25);
    expect(world.goal!.status).toBe("won");
    expect(world.money!).toBeGreaterThanOrEqual(0);
    expect(campaignStars(world)).toBeGreaterThanOrEqual(1);
  });

  it("gets harder: more towns, less slack, or water to cross", () => {
    expect(CAMPAIGN[0]!.config.towns).toBeLessThan(CAMPAIGN[1]!.config.towns);
    expect(CAMPAIGN.at(-1)!.config.islandTown).toBe(true);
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
});
