import { describe, expect, it } from "vitest";
import { E } from "../src/sim/dir";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { pointBehindHead, reversed, type Train } from "../src/sim/train";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** A straight east–west line from x=1 to x=18 on row 5, a station at each end, and a train shuttling between them. */
function shuttle(cars: number): { world: World; train: Train } {
  const world = new World(20, 10);
  unwrap(world.layTrack(World.trackPath(1, 5, 18, 5)));
  const west = unwrap(world.placeStation(2, 5, "x"));
  const east = unwrap(world.placeStation(17, 5, "x"));
  const train = unwrap(world.addTrain(west.id, cars));
  unwrap(
    world.setTimetable(train.id, [
      { stationId: east.id, dwell: 1, departures: [] },
      { stationId: west.id, dwell: 1, departures: [] },
    ]),
  );
  return { world, train };
}

/**
 * Runs the sim, checking at every step that the train never holds a tile twice, never steps back, and
 * sets off from where its tail stood each time it turns round. Returns how many times it turned.
 */
function watchTurns(world: World, train: Train, minutes: number): number {
  let turns = 0;
  const dirOf = () => (train.path[0]!.exit === E ? 1 : -1);
  let dir = dirOf();
  let head = pointBehindHead(world.width, train, 0).x;
  for (let t = 0; t < minutes; t += 0.25) {
    const tailStood = pointBehindHead(world.width, train, train.cars).x;
    world.step(0.25);
    // Never two segments of the same tile under the train: it would be running a tile twice.
    const tiles = train.path.map((s) => s.tile);
    expect(new Set(tiles).size, `path ${tiles.join(",")} at ${t}`).toBe(tiles.length);
    const now = pointBehindHead(world.width, train, 0).x;
    if (dirOf() !== dir) {
      // Just turned: the head sets off from where the tail stood, not from a tile behind it.
      turns++;
      dir = dirOf();
      expect(dir * (now - tailStood), `head ${now} set off behind where its tail stood ${tailStood} at ${t}`).toBeGreaterThanOrEqual(-1e-6);
    } else {
      // Running on: the head only ever moves forward, never back.
      expect(dir * (now - head), `head went back from ${head} to ${now} at ${t}`).toBeGreaterThanOrEqual(-1e-6);
    }
    head = now;
  }
  return turns;
}

describe("turning round at a platform end", () => {
  for (const cars of [1, 2, 3]) {
    it(`a ${cars}-car train sets off from where its tail stood and never steps back`, () => {
      const { world, train } = shuttle(cars);
      expect(watchTurns(world, train, 120)).toBeGreaterThanOrEqual(3);
    });
  }

  it("a train saved standing at a platform end turns round right once loaded", () => {
    const { world, train } = shuttle(3);
    for (let t = 0; t < 60 && train.status !== "dwelling"; t += 0.25) world.step(0.25);
    expect(train.status).toBe("dwelling");
    // Saved as any game is: still holding the tile its tail has just left.
    expect(train.path).toHaveLength(train.cars + 1);
    const loaded = unwrap(deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world)))));
    const again = loaded.trains.find((t) => t.id === train.id)!;
    expect(again.path).toEqual(train.path);
    expect(watchTurns(loaded, again, 60)).toBeGreaterThanOrEqual(2);
  });

  it("turned round where it stands, a train keeps only the track under it", () => {
    const { world, train } = shuttle(3);
    for (let t = 0; t < 60 && train.status !== "dwelling"; t += 0.25) world.step(0.25);
    expect(train.status).toBe("dwelling");
    expect(train.progress).toBe(1);
    const tail = pointBehindHead(world.width, train, train.cars);
    const turned = reversed(train);
    // The new head is exactly where the tail stood, at the end of the tile it is on.
    expect(turned.path).toHaveLength(train.cars);
    expect(turned.progress).toBeCloseTo(1);
    const head = pointBehindHead(world.width, { ...train, ...turned }, 0);
    expect(head.x).toBeCloseTo(tail.x);
    expect(head.y).toBeCloseTo(tail.y);
  });
});
