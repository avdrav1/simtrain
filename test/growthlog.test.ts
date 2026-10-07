import { describe, expect, it } from "vitest";
import { HISTORY_DAYS } from "../src/sim/economy";
import { applyChanges } from "../src/sim/growthlog";
import { createRng } from "../src/sim/rng";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";
import { Replay } from "../src/ui/replay";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** Arrays like the world's, and a run of changes made to them at random, each from where its tile stood. */
function changedMap(size: number, count: number) {
  const rng = createRng(17);
  const map = { buildingOf: new Int32Array(size).fill(-1), buildingLevel: new Uint8Array(size), buildingUse: new Uint8Array(size) };
  const changes: number[] = [];
  for (let i = 0; i < count; i++) {
    const tile = Math.floor(rng() * size);
    const to = Math.floor(rng() * 5);
    const use = Math.floor(rng() * 3);
    changes.push(tile, map.buildingLevel[tile]!, to, use);
    map.buildingLevel[tile] = to;
    map.buildingUse[tile] = use;
    map.buildingOf[tile] = to === 0 ? -1 : 2;
  }
  return { map, changes };
}

describe("the growth log", () => {
  it("rewinds changes and plays them again to where they ended", () => {
    const { map, changes } = changedMap(50, 300);
    const level = map.buildingLevel.slice();
    const use = map.buildingUse.slice();
    applyChanges(map, changes, false);
    expect([...map.buildingLevel].every((l) => l === 0)).toBe(true);
    expect([...map.buildingOf].every((o) => o === -1)).toBe(true);
    applyChanges(map, changes, true);
    expect(map.buildingLevel).toEqual(level);
    expect(map.buildingUse).toEqual(use);
    expect([...map.buildingOf].map((o) => o >= 0)).toEqual([...level].map((l) => l > 0));
  });

  it("files a day's changes at its midnight, keeps them in the save, and drops them after HISTORY_DAYS days", () => {
    const world = new World(30, 12);
    world.growthToday.push(5, 0, 1, 0);
    while (world.time < MINUTES_PER_DAY + 1) world.step(0.25);
    expect(world.growth).toEqual([{ day: 1, changes: [5, 0, 1, 0] }]);
    expect(world.growthToday).toEqual([]);
    world.growthToday.push(6, 0, 2, 1);
    expect(unwrap(deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world))))).growth).toEqual(world.growth);

    world.growth.push({ day: 2, changes: [7, 0, 1, 0] });
    world.time = (HISTORY_DAYS + 1) * MINUTES_PER_DAY - 1;
    while (world.time < (HISTORY_DAYS + 1) * MINUTES_PER_DAY + 1) world.step(0.25);
    expect(world.growth.map((g) => g.day)).toEqual([2, HISTORY_DAYS + 1]);
  });
});

describe("the replay", () => {
  it("shows the map as it stood, builds it up again, and leaves it exactly as it was", () => {
    const world = new World(20, 10);
    const { changes } = changedMap(world.width * world.height, 120);
    // Two days of changes, and some today (the third day): the map as they leave it.
    world.time = 2 * MINUTES_PER_DAY + 600;
    world.growth = [
      { day: 1, changes: changes.slice(0, 160) },
      { day: 2, changes: changes.slice(160, 400) },
    ];
    world.growthToday = changes.slice(400);
    applyChanges(world, changes, true);
    const before = { of: world.buildingOf.slice(), level: world.buildingLevel.slice(), use: world.buildingUse.slice() };

    const replay = new Replay(world, 1, 2);
    const atDayOne = { buildingOf: before.of.slice(), buildingLevel: before.level.slice(), buildingUse: before.use.slice() };
    applyChanges(atDayOne, changes.slice(160), false);
    expect(world.buildingLevel).toEqual(atDayOne.buildingLevel);
    expect(replay.day).toBe(2);
    expect(replay.tick(0)).toBe(true);
    expect(replay.tick(10_000)).toBe(false);
    applyChanges(atDayOne, changes.slice(160, 400), true);
    expect(world.buildingLevel).toEqual(atDayOne.buildingLevel);

    replay.restore();
    expect(world.buildingOf).toEqual(before.of);
    expect(world.buildingLevel).toEqual(before.level);
    expect(world.buildingUse).toEqual(before.use);
  });
});
