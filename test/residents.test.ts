import { describe, expect, it } from "vitest";
import { emptyStock } from "../src/sim/industry";
import { OCCUPANCY_UNSERVED_BASE, SHRINK_AFTER, occupancyTarget, residentStep, serviceOf } from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/**
 * Two towns on row 6, 30 tiles apart, each with a passenger station on a line along row 10
 * (x 3–5 and x 33–35). The clock starts at 06:00.
 */
function twoTowns() {
  const world = new World(40, 16);
  const west = world.addTown("Westby", 4, 6, [world.index(4, 6), world.index(5, 6), world.index(3, 6)]);
  const east = world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  world.money = 1_000_000;
  return { world, west, east, a, b };
}

describe("occupancy target", () => {
  it("is fixed by work for a town with no station, and rises with service, links and work, never past full", () => {
    expect(occupancyTarget(null, 0, 0)).toBe(OCCUPANCY_UNSERVED_BASE);
    expect(occupancyTarget(null, 5, 0)).toBe(OCCUPANCY_UNSERVED_BASE);
    expect(occupancyTarget(null, 0, 1)).toBeGreaterThan(occupancyTarget(null, 0, 0.5));
    expect(occupancyTarget(0.8, 0, 0)).toBeGreaterThan(occupancyTarget(0.2, 0, 0));
    expect(occupancyTarget(0.5, 2, 0)).toBeGreaterThan(occupancyTarget(0.5, 1, 0));
    expect(occupancyTarget(0.5, 1, 1)).toBeGreaterThan(occupancyTarget(0.5, 1, 0.2));
    expect(occupancyTarget(1, 10, 1)).toBe(1);
  });
});

describe("resident step", () => {
  it("moves at least one person toward the goal, never past it, and stays put there", () => {
    expect(residentStep(10, 100, 0.8)).toBe(11);
    expect(residentStep(100, 100, 0.8)).toBe(99);
    expect(residentStep(79, 100, 0.8)).toBe(80);
    expect(residentStep(80, 100, 0.8)).toBe(80);
    // A big gap closes faster, but never overshoots.
    const big = residentStep(0, 10_000, 1);
    expect(big).toBeGreaterThan(1);
    expect(big).toBeLessThan(10_000);
    for (let r = 0; r <= 100; r++) {
      const next = residentStep(r, 100, 0.55);
      expect(Math.abs(55 - next)).toBeLessThanOrEqual(Math.abs(55 - r));
      expect(Math.sign(55 - next) * Math.sign(55 - r)).not.toBe(-1);
    }
  });
});

describe("residents", () => {
  it("of a town with no passenger station settle at its unserved share of homes", () => {
    const world = new World(20, 20);
    const town = world.addTown("Quietby", 10, 10, [world.index(10, 10), world.index(11, 10), world.index(9, 10)]);
    // All homes and no work: no job in reach.
    for (const t of town.buildings) {
      world.buildingLevel[t] = 2;
      world.buildingUse[t] = 0;
    }
    town.residents = world.capacity(town);
    const settled = Math.round(world.capacity(town) * OCCUPANCY_UNSERVED_BASE);
    run(world, 3 * MINUTES_PER_DAY);
    expect(town.residents).toBe(settled);
    run(world, MINUTES_PER_DAY);
    expect(town.residents).toBe(settled);
  });

  it("never outnumber the homes left as a town shrinks", () => {
    const { world, west, a } = twoTowns();
    unwrap(world.layTrack(World.trackPath(8, 2, 8, 9)));
    const goods = unwrap(world.placeStation(8, 4, "y", 1));
    expect(a.townId).toBe(west.id);
    goods.stock = { ...emptyStock(), timber: 200, stone: 200 };
    run(world, 30 * 60);
    expect(serviceOf(west.rating)).toBe("poor");
    const grown = world.storeys(west);
    expect(grown).toBeGreaterThan(west.minStoreys);
    // Kept full each hour, so every storey lost leaves more people than homes unless they leave too.
    for (let h = 0; h < (SHRINK_AFTER + 2 * MINUTES_PER_DAY) / 60; h++) {
      west.residents = world.capacity(west);
      run(world, 60);
      expect(west.residents).toBeLessThanOrEqual(world.capacity(west));
    }
    expect(world.storeys(west)).toBeLessThan(grown);
  });

  it("are saved, and a save with more people than homes is refused", () => {
    const { world, west } = twoTowns();
    run(world, 5 * 60);
    west.residents = world.capacity(west) - 1;
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data));
    expect(loaded.towns.map((t) => t.residents)).toEqual(world.towns.map((t) => t.residents));
    data.towns[0].residents = world.capacity(west) + 1;
    const refused = deserializeWorld(data);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.reason).toContain("has more people than homes");
  });
});
