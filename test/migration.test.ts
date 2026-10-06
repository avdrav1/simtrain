import { describe, expect, it } from "vitest";
import { OCCUPANCY_FLOOR } from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { type Town, World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/**
 * Three towns of three 4-storey buildings on row 6, 15 tiles apart, each with a passenger station on
 * one line along row 10. A train runs between Aby and Bby only; Cby's station has none. Aby is poorly
 * served and Bby well; each starts at 80% of its homes.
 */
function threeTowns() {
  const world = new World(40, 16);
  const town = (name: string, x: number) => world.addTown(name, x, 6, [world.index(x, 6), world.index(x + 1, 6), world.index(x - 1, 6)]);
  const a = town("Aby", 4);
  const b = town("Bby", 19);
  const c = town("Cby", 34);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const sa = unwrap(world.placeStation(4, 10, "x"));
  const sb = unwrap(world.placeStation(19, 10, "x"));
  unwrap(world.placeStation(34, 10, "x"));
  const train = unwrap(world.addTrain(sa.id, 2));
  unwrap(world.setTimetable(train.id, [{ stationId: sa.id, dwell: 0, departures: [] }, { stationId: sb.id, dwell: 0, departures: [] }]));
  for (const t of [a, b, c]) {
    // All homes, so no town has work to draw commuters and the three are alike but for service.
    for (const tile of t.buildings) {
      world.buildingLevel[tile] = 4;
      world.buildingUse[tile] = 0;
    }
    t.residents = Math.round(0.8 * world.capacity(t));
  }
  a.rating = 0.1;
  b.rating = 1;
  c.rating = 0.5;
  return { world, a, b, c };
}

/** Puts each town at its own target, so the hour's drift leaves it be and only migration moves people. */
function settle(world: World, towns: Town[]): void {
  for (const t of towns) t.residents = Math.round(world.occupancyGoal(t) * world.capacity(t));
}

/** Steps over the next midnight from just before it, with no riders in the hour to move ratings. */
function midnight(world: World): void {
  world.time = (Math.floor(world.time / MINUTES_PER_DAY) + 1) * MINUTES_PER_DAY - 0.25;
  world.step(0.25);
}

describe("migration", () => {
  it("moves people at midnight from a town to a better-served one it is linked to, and no further", () => {
    const { world, a, b, c } = threeTowns();
    settle(world, [a, b, c]);
    const [ra, rb, rc] = [a.residents, b.residents, c.residents];
    midnight(world);
    expect(a.residents).toBeLessThan(ra);
    expect(b.residents - rb).toBe(ra - a.residents);
    expect(c.residents).toBe(rc);
    expect([a.movedOut, b.movedIn]).toEqual([ra - a.residents, ra - a.residents]);
    expect([a.movedIn, b.movedOut, c.movedIn, c.movedOut]).toEqual([0, 0, 0, 0]);
  });

  it("fills a town no further than its homes", () => {
    const roomy = threeTowns();
    settle(roomy.world, [roomy.a]);
    midnight(roomy.world);
    const { world, a, b } = threeTowns();
    settle(world, [a]);
    b.residents = world.capacity(b);
    const ra = a.residents;
    midnight(world);
    expect(b.residents).toBe(world.capacity(b));
    expect(b.movedIn).toBeLessThan(roomy.b.movedIn);
    expect(ra - a.residents).toBe(b.movedIn);
  });

  it("moves nobody between towns equally well served", () => {
    const { world, a, b } = threeTowns();
    a.rating = 0.6;
    b.rating = 0.6;
    settle(world, [a, b]);
    const [ra, rb] = [a.residents, b.residents];
    midnight(world);
    expect([a.residents, b.residents]).toEqual([ra, rb]);
    expect(a.movedOut + b.movedOut).toBe(0);
  });

  it("never empties a town below its floor", () => {
    const { world, a, b } = threeTowns();
    const floor = () => Math.round(OCCUPANCY_FLOOR * world.capacity(a));
    b.residents = Math.round(0.5 * world.capacity(b));
    // Just above the floor, the night's move stops at it.
    a.rating = 0;
    a.residents = floor() + 2;
    midnight(world);
    expect(a.movedOut).toBeGreaterThan(0);
    expect(a.residents).toBe(floor());
    // And it holds night after night, however poor the service.
    for (let day = 0; day < 10; day++) {
      for (let h = 0; h < 24; h++) {
        a.rating = 0;
        b.rating = 1;
        run(world, 60);
        expect(a.residents).toBeGreaterThanOrEqual(floor());
      }
    }
    expect(a.movedOut).toBeGreaterThan(0);
  });

  it("keeps last night's moves in saves, and older saves load with none", () => {
    const { world, a, b, c } = threeTowns();
    settle(world, [a, b, c]);
    midnight(world);
    expect(a.movedOut).toBeGreaterThan(0);
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data));
    expect(loaded.towns.map((t) => [t.movedIn, t.movedOut])).toEqual(world.towns.map((t) => [t.movedIn, t.movedOut]));
    for (const t of data.towns) {
      delete t.movedIn;
      delete t.movedOut;
    }
    const old = unwrap(deserializeWorld(data));
    expect(old.towns.map((t) => t.movedIn + t.movedOut)).toEqual([0, 0, 0]);
  });
});
