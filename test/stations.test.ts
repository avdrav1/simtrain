import { describe, expect, it } from "vitest";
import { S } from "../src/sim/dir";
import { STATION_UPGRADES } from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** A town with a passenger station and a freight station, and money to spend. */
function town() {
  const world = new World(30, 16);
  world.addTown("Westby", 6, 6, [world.index(6, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 9, 20, 9)));
  const platform = unwrap(world.placeStation(6, 9, "x"));
  unwrap(world.layTrack(World.trackPath(2, 12, 20, 12)));
  const goods = unwrap(world.placeStation(6, 12, "x", S));
  world.money = 1_000_000;
  return { world, platform, goods };
}

describe("station upgrades", () => {
  it("are bought in order, each at its price, and there are only so many", () => {
    const { world, platform, goods } = town();
    expect(unwrap(world.upgradeStation(platform.id))).toBe(1);
    const [first, second] = STATION_UPGRADES.map((u) => world.price(u.cost));
    expect(world.money).toBe(1_000_000 - first!);
    expect(unwrap(world.upgradeStation(platform.id))).toBe(2);
    expect(world.money).toBe(1_000_000 - first! - second!);
    expect(world.upgradeStation(platform.id).ok).toBe(false);
    expect(world.upgradeStation(goods.id).ok).toBe(false);
    expect(platform.level).toBe(STATION_UPGRADES.length);
  });

  it("aren't built without the money for them", () => {
    const { world, platform } = town();
    world.money = world.price(STATION_UPGRADES[0].cost) - 1;
    expect(world.upgradeStation(platform.id).ok).toBe(false);
    expect(platform.level).toBe(0);
    expect(world.money).toBe(world.price(STATION_UPGRADES[0].cost) - 1);
  });

  it("let riders wait longer before giving up", () => {
    for (const level of [0, 1]) {
      const { world, platform } = town();
      platform.level = level;
      platform.waiting.push({ count: 10, since: world.time - 350, to: null, via: null });
      world.step(0.25);
      expect(platform.waiting.some((g) => g.count === 10)).toBe(level === 1);
    }
  });

  it("make room for more riders", () => {
    const { world, platform } = town();
    expect(world.waitingRoom(platform)).toBe(300);
    platform.level = 1;
    expect(world.waitingRoom(platform)).toBe(STATION_UPGRADES[0].room);
  });

  it("cost upkeep of their own every midnight", () => {
    const plain = town();
    const upgraded = town();
    upgraded.platform.level = 1;
    for (const { world } of [plain, upgraded]) while (world.time < MINUTES_PER_DAY + 1) world.step(0.25);
    expect(upgraded.world.ledger.yesterday.upkeep - plain.world.ledger.yesterday.upkeep).toBe(Math.round(STATION_UPGRADES[0].upkeep * plain.world.priceLevel()));
  });

  it("are saved, and stations saved before them have none", () => {
    const { world, platform } = town();
    unwrap(world.upgradeStation(platform.id));
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    expect(unwrap(deserializeWorld(data)).stations.get(platform.id)!.level).toBe(1);
    for (const s of data.stations) delete s.level;
    expect(unwrap(deserializeWorld(data)).stations.get(platform.id)!.level).toBe(0);
  });
});
