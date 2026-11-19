import { describe, expect, it } from "vitest";
import { pointBehindHead } from "../src/sim/train";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/**
 * A single line along row 5 from a station at x 2–4 to one at x 46–48, with an unsignalled passing
 * loop between x 22 and x 31 dropping to row 6, and a 2-car train at each end heading for the other.
 */
function loopLine() {
  const world = new World(52, 10);
  unwrap(world.layTrack(World.trackPath(1, 5, 49, 5)));
  unwrap(world.layTrack([[22, 5], [22, 6], ...World.trackPath(23, 6, 31, 6), [31, 5]]));
  const west = unwrap(world.placeStation(3, 5, "x"));
  const east = unwrap(world.placeStation(47, 5, "x"));
  const a = unwrap(world.addTrain(west.id, 2));
  const b = unwrap(world.addTrain(east.id, 2));
  unwrap(world.setTimetable(a.id, [{ stationId: east.id, dwell: 0, departures: [] }, { stationId: west.id, dwell: 0, departures: [] }]));
  unwrap(world.setTimetable(b.id, [{ stationId: west.id, dwell: 0, departures: [] }, { stationId: east.id, dwell: 0, departures: [] }]));
  return { world, a, b, west, east };
}

/**
 * A line along row 5 with no loop: a through station at x 6–8 with a siding running on to a buffer
 * stop at x 1, and a terminus at x 33–35 where the track ends. A 2-car train at each, heading for the other.
 */
function plainLine() {
  const world = new World(40, 10);
  unwrap(world.layTrack(World.trackPath(1, 5, 35, 5)));
  const west = unwrap(world.placeStation(7, 5, "x"));
  const east = unwrap(world.placeStation(34, 5, "x"));
  const a = unwrap(world.addTrain(west.id, 2));
  const b = unwrap(world.addTrain(east.id, 2));
  unwrap(world.setTimetable(a.id, [{ stationId: east.id, dwell: 0, departures: [] }, { stationId: west.id, dwell: 0, departures: [] }]));
  unwrap(world.setTimetable(b.id, [{ stationId: west.id, dwell: 0, departures: [] }, { stationId: east.id, dwell: 0, departures: [] }]));
  return { world, a, b, west, east };
}

describe("single-track working", () => {
  it("lets two trains pass at a loop with no signals, never both on one stretch of single track going opposite ways", () => {
    const { world, a, b } = loopLine();
    const { of } = world.sections();
    const single = [of[world.index(12, 5)]!, of[world.index(40, 5)]!];
    let met = false;
    let longest = 0;
    const since = new Map<number, number>();
    let trips = 0;
    for (let t = 0; t < 24 * 60; t += 0.25) {
      world.step(0.25);
      for (const section of single) {
        const on = [a, b].filter((train) => train.path.some((s) => of[s.tile] === section));
        if (on.length === 2) met = true;
      }
      for (const train of [a, b]) {
        if (train.status !== "blocked") since.delete(train.id);
        else since.set(train.id, since.get(train.id) ?? world.time);
        longest = Math.max(longest, world.time - (since.get(train.id) ?? world.time));
      }
      trips = a.stats.today.trips + b.stats.today.trips;
    }
    expect(met).toBe(false);
    // A wait at the loop is at most about one trip along a single-track stretch.
    expect(longest).toBeLessThan(60);
    expect(trips).toBeGreaterThan(4);
    expect(world.noPassingWith(a)).toBeUndefined();
  });

  it("with nowhere to pass, keeps both trains at their platforms rather than nose to nose on the line", () => {
    const { world, a, b } = plainLine();
    for (let t = 0; t < 120; t += 0.25) world.step(0.25);
    for (const train of [a, b]) expect(world.stationOf[train.path[0]!.tile]).not.toBe(-1);
    expect(world.noPassingWith(a)).toBe(b);
    expect(world.noPassingWith(b)).toBe(a);
  });

  it("lets one train at a time onto a platform two lines run into from its two ends, so neither gets stuck", () => {
    // A middle station at x 19–21 on a line along row 5, with an end station on each side: each
    // train shuttles between its end and the middle, so the two share only the middle platform.
    const world = new World(40, 10);
    unwrap(world.layTrack(World.trackPath(1, 5, 38, 5)));
    const west = unwrap(world.placeStation(3, 5, "x"));
    const middle = unwrap(world.placeStation(20, 5, "x"));
    const east = unwrap(world.placeStation(36, 5, "x"));
    const a = unwrap(world.addTrain(west.id, 2));
    const b = unwrap(world.addTrain(east.id, 2));
    unwrap(world.setTimetable(a.id, [{ stationId: middle.id, dwell: 5, departures: [] }, { stationId: west.id, dwell: 5, departures: [] }]));
    unwrap(world.setTimetable(b.id, [{ stationId: middle.id, dwell: 5, departures: [] }, { stationId: east.id, dwell: 5, departures: [] }]));
    const onMiddle = (train: typeof a) => train.path.some((s) => world.stationOf[s.tile] === middle.id);
    let both = false;
    for (let t = 0; t < 12 * 60; t += 0.25) {
      world.step(0.25);
      if (onMiddle(a) && onMiddle(b)) both = true;
      expect(world.jam(a)).toBeUndefined();
    }
    expect(both).toBe(false);
    expect(a.stats.today.trips).toBeGreaterThan(4);
    expect(b.stats.today.trips).toBeGreaterThan(4);
  });
});

describe("copying a train", () => {
  it("never puts the copy on a platform another train is on its way to", () => {
    const { world, a, b, west, east } = loopLine();
    unwrap(world.removeTrain(b.id));
    for (let t = 0; t < 20; t += 0.25) world.step(0.25);
    expect(a.stops[a.stopIndex]!.stationId).toBe(east.id);
    // East is free, but a is heading there: the copy starts from the west instead.
    const copy = unwrap(world.copyTrain(a.id));
    expect(world.stationOf[copy.path[0]!.tile]).toBe(west.id);
  });
});

describe("backing up", () => {
  it("turns a stuck train round so the other gets by, and is refused with no track behind it", () => {
    const { world, a, b, west } = plainLine();
    for (let t = 0; t < 30 && !world.jam(a); t += 0.25) world.step(0.25);
    expect(world.jam(a)?.ring).toEqual([a, b]);
    expect(world.jam(b)?.ring).toEqual([b, a]);
    // The terminus is the end of the track: nowhere to go.
    const refused = world.backUp(b.id);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.reason).toMatch(/nowhere to back up/);
    // The through station has a siding behind it.
    const tail = pointBehindHead(world.width, a, a.cars);
    unwrap(world.backUp(a.id));
    expect(a.status).toBe("running");
    // Turned round where it stood: its head is where its tail was, on no track it had left.
    const head = pointBehindHead(world.width, a, 0);
    expect(head.x).toBeCloseTo(tail.x);
    expect(head.y).toBeCloseTo(tail.y);
    expect(a.path).toHaveLength(Math.ceil(a.cars - a.progress) + 1);
    let reached = false;
    for (let t = 0; t < 120 && !reached; t += 0.25) {
      world.step(0.25);
      reached = b.status === "dwelling" && world.stationOf[b.path[0]!.tile] === west.id;
    }
    expect(reached).toBe(true);
  });

  it("only works on a stuck train", () => {
    const { world, a } = loopLine();
    const refused = world.backUp(a.id);
    expect(refused.ok).toBe(false);
  });
});
