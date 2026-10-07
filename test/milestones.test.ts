import { describe, expect, it } from "vitest";
import { checkMilestones } from "../src/sim/milestones";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function oneTown() {
  const world = new World(30, 12);
  const town = world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  return { world, town };
}

describe("milestones", () => {
  it("begin silently, with what the map has already reached", () => {
    const { world, town } = oneTown();
    town.residents = 1_500;
    expect(world.milestones).toBeNull();
    checkMilestones(world, MINUTES_PER_DAY);
    expect(world.milestones).toEqual([{ id: `town:${town.id}:1000`, day: null, text: "Westby passes 1,000 people" }]);
    expect(world.news).toEqual([]);
  });

  it("record each size a town passes, and announce only its highest", () => {
    const { world, town } = oneTown();
    checkMilestones(world, MINUTES_PER_DAY);
    town.residents = 2_100;
    checkMilestones(world, 2 * MINUTES_PER_DAY);
    expect(world.milestones!.map((m) => [m.id, m.day])).toEqual([
      [`town:${town.id}:1000`, 2],
      [`town:${town.id}:2000`, 2],
    ]);
    expect(world.news.map((n) => n.text)).toEqual(["★ Westby passes 2,000 people"]);
    checkMilestones(world, 3 * MINUTES_PER_DAY);
    expect(world.news).toHaveLength(1);
  });

  it("call a town of 5,000 a city", () => {
    const { world, town } = oneTown();
    checkMilestones(world, MINUTES_PER_DAY);
    town.residents = 5_000;
    checkMilestones(world, 2 * MINUTES_PER_DAY);
    expect(world.news.map((n) => n.text)).toEqual(["★ Westby becomes a city: 5,000 people"]);
  });

  it("are checked at midnight, and kept in the save, so a loaded game doesn't announce them again", () => {
    const world = new World(30, 12);
    const block: number[] = [];
    for (let y = 4; y <= 8; y++) for (let x = 6; x <= 10; x++) block.push(world.index(x, y));
    const town = world.addTown("Westby", 8, 6, block);
    // 25 four-storey blocks of homes: room for 1,500.
    for (const t of block) {
      world.buildingLevel[t] = 4;
      world.buildingUse[t] = 0;
    }
    world.beginRecords();
    while (world.time < MINUTES_PER_DAY - 1) world.step(0.25);
    // Set just before midnight, as people drift toward the town's target every hour.
    town.residents = 1_200;
    while (world.time < MINUTES_PER_DAY + 1) world.step(0.25);
    expect(world.milestones!.map((m) => m.id)).toEqual([`town:${town.id}:1000`]);
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data));
    checkMilestones(loaded, 2 * MINUTES_PER_DAY);
    expect(loaded.news).toEqual([]);
    delete data.milestones;
    expect(unwrap(deserializeWorld(data)).milestones).toBeNull();
  });
});
