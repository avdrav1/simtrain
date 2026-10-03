import { describe, expect, it } from "vitest";
import { COSTS, World } from "../src/sim/world";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { createShowcase } from "../src/sim/scenario";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/**
 * A single line along row 5 from a station at x 2–4 to one at x 46–48, with a passing loop
 * between x 22 and x 31 dropping to row 6, and a 2-car train at each end heading for the other.
 * `signalled` puts signals at both ends of each side of the loop, six tiles apart: room for a
 * whole train between them.
 */
function loopLine(signalled: boolean) {
  const world = new World(52, 10);
  unwrap(world.layTrack(World.trackPath(1, 5, 49, 5)));
  unwrap(world.layTrack([[22, 5], [22, 6], ...World.trackPath(23, 6, 31, 6), [31, 5]]));
  const west = unwrap(world.placeStation(3, 5, "x"));
  const east = unwrap(world.placeStation(47, 5, "x"));
  if (signalled) for (const [x, y] of [[23, 5], [30, 5], [23, 6], [30, 6]] as const) unwrap(world.placeSignal(x, y));
  const a = unwrap(world.addTrain(west.id, 2));
  const b = unwrap(world.addTrain(east.id, 2));
  unwrap(world.setTimetable(a.id, [{ stationId: east.id, dwell: 0, departures: [] }, { stationId: west.id, dwell: 0, departures: [] }]));
  unwrap(world.setTimetable(b.id, [{ stationId: west.id, dwell: 0, departures: [] }, { stationId: east.id, dwell: 0, departures: [] }]));
  return { world, a, b, west, east };
}

/** Steps until both trains have reached their first stop, or the time runs out; the minutes it took, or null. */
function passed(world: World, a: { stopIndex: number }, b: { stopIndex: number }, limit = 300): number | null {
  for (let t = 0; t < limit; t += 0.25) {
    world.step(0.25);
    if (a.stopIndex === 1 && b.stopIndex === 1) return t;
  }
  return null;
}

describe("signals", () => {
  it("go on straight pieces of your own track only, cost money, and come off with the bulldozer", () => {
    const { world } = loopLine(false);
    world.money = 100_000;
    expect(world.checkSignal(22, 5)).toBe("Signals go on a straight piece of track");
    expect(world.checkSignal(3, 5)).toMatch(/platform end/);
    expect(world.checkSignal(10, 8)).toBe("Signals go on a straight piece of track");
    unwrap(world.placeSignal(10, 5));
    expect(world.money).toBe(100_000 - COSTS.signal);
    expect(world.checkSignal(10, 5)).toBe("There is a signal here already");
    expect(world.checkTrack(World.trackPath(10, 3, 10, 5))).toMatch(/signal/);
    expect(unwrap(world.bulldoze(10, 5))).toBe("signal");
    expect(world.signals.has(world.index(10, 5))).toBe(false);
    expect(world.track[world.index(10, 5)]).not.toBe(0);
  });

  it("without them, two trains meeting head-on on single track still stop for good", () => {
    const { world, a, b } = loopLine(false);
    // Both take the straight side of the loop and meet on it.
    expect(passed(world, a, b)).toBeNull();
    expect(a.status).toBe("blocked");
    expect(b.status).toBe("blocked");
  });

  it("with them, the trains wait at the loop, pass on its two sides and both get through", () => {
    const { world, a, b } = loopLine(true);
    const { of } = world.blocks();
    const single = new Set([of[world.index(12, 5)]!, of[world.index(40, 5)]!]);
    let bothInOneSingleBlock = false;
    for (let t = 0; t < 300 && !(a.stopIndex === 1 && b.stopIndex === 1); t += 0.25) {
      world.step(0.25);
      for (const block of single) {
        const inIt = (train: typeof a) => train.path.some((s) => of[s.tile] === block);
        if (inIt(a) && inIt(b)) bothInOneSingleBlock = true;
      }
    }
    expect(a.stopIndex).toBe(1);
    expect(b.stopIndex).toBe(1);
    expect(bothInOneSingleBlock).toBe(false);
  });

  it("keep running, round and round, with no train stuck", () => {
    const { world, a, b } = loopLine(true);
    let longest = 0;
    let since = new Map<number, number>();
    for (let t = 0; t < 24 * 60; t += 0.25) {
      world.step(0.25);
      for (const train of [a, b]) {
        if (train.status !== "blocked") since.delete(train.id);
        else since.set(train.id, since.get(train.id) ?? world.time);
        longest = Math.max(longest, world.time - (since.get(train.id) ?? world.time));
      }
    }
    // A wait at the loop is at most about one trip along a single-track stretch.
    expect(longest).toBeLessThan(60);
  });

  it("are saved and loaded", () => {
    const { world } = loopLine(true);
    const loaded = unwrap(deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world)))));
    expect([...loaded.signals].sort()).toEqual([...world.signals].sort());
  });
});

describe("showcase passing loops", () => {
  it.each([1, 2, 5])("seed %i runs two passenger trains through a signalled loop, neither ever stuck", (seed) => {
    const { world } = createShowcase(seed);
    const passenger = world.trains.filter((t) => !t.railway && t.kind === "passenger");
    expect(passenger).toHaveLength(2);
    expect(world.signals.size).toBe(4);
    const since = new Map<number, number>();
    for (let i = 0; i < 3 * 24 * 60 * 4; i++) {
      world.step(0.25);
      for (const t of passenger) {
        if (t.status !== "blocked") since.delete(t.id);
        else since.set(t.id, since.get(t.id) ?? world.time);
        expect(world.time - (since.get(t.id) ?? world.time)).toBeLessThan(4 * 60);
      }
    }
    for (const t of passenger) expect(t.stats.yesterday.riders).toBeGreaterThan(0);
  });
});

