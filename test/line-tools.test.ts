import { describe, expect, it } from "vitest";
import { departuresEvery } from "../src/sim/time";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** Three towns on one line along row 10, a station in each, and a train out and back. */
function line() {
  const world = new World(40, 16);
  world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  world.addTown("Midby", 19, 6, [world.index(19, 6)]);
  world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const w = unwrap(world.placeStation(4, 10, "x"));
  const m = unwrap(world.placeStation(19, 10, "x"));
  const e = unwrap(world.placeStation(34, 10, "x"));
  world.money = 5_000_000;
  const train = unwrap(world.addTrain(w.id, 2, "passenger", "american"));
  unwrap(
    world.setTimetable(train.id, [
      { stationId: w.id, dwell: 2, departures: [6 * 60], freight: "none" },
      { stationId: m.id, dwell: 1, departures: [], freight: "none" },
      { stationId: e.id, dwell: 3, departures: [], freight: "none" },
      { stationId: m.id, dwell: 1, departures: [], freight: "none" },
    ]),
  );
  return { world, w, m, e, train };
}

describe("line tools", () => {
  it("reverse a loop, keeping each stop's settings; an out-and-back timetable stays the same", () => {
    const { world, w, m, e, train } = line();
    unwrap(world.reverseTimetable(train.id));
    expect(train.stops.map((s) => s.stationId)).toEqual([w.id, m.id, e.id, m.id]);
    unwrap(world.setTimetable(train.id, [w, m, e].map((s, i) => ({ stationId: s.id, dwell: i + 1, departures: i === 0 ? [420] : [] }))));
    unwrap(world.reverseTimetable(train.id));
    expect(train.stops.map((s) => [s.stationId, s.dwell, s.departures])).toEqual([
      [w.id, 1, [420]],
      [e.id, 3, []],
      [m.id, 2, []],
    ]);
  });

  it("copy a train onto its line, at its price, from the first free platform; and Undo takes the copy back", () => {
    const { world, w, m, train } = line();
    const before = world.money!;
    const copy = unwrap(world.copyTrain(train.id));
    expect(before - world.money!).toBe(world.trainPrice(2, "american"));
    expect([copy.cars, copy.model]).toEqual([2, "american"]);
    // The first stop's platform has the original in it, so the copy starts from the next.
    expect(world.stationOf[copy.path[0]!.tile]).toBe(m.id);
    expect(copy.stops.map((s) => s.stationId)).toEqual([m.id, train.stops[2]!.stationId, m.id, w.id]);
    unwrap(world.undo());
    expect(world.trains).toHaveLength(1);
    expect(world.money).toBe(before);
  });

  it("copy the other way round from the far end, so the two trains meet along the line", () => {
    const { world, e, train } = line();
    const copy = unwrap(world.copyTrain(train.id, true));
    expect(world.stationOf[copy.path[0]!.tile]).toBe(e.id);
    // Heading back west from the far end, while the original heads east.
    expect(copy.stops.map((s) => s.stationId)).toEqual([train.stops[2], train.stops[1], train.stops[0], train.stops[3]].map((s) => s!.stationId));
    for (let t = 0; t < 30; t += 0.25) world.step(0.25);
    expect(copy.status).not.toBe("noRoute");
  });

  it("refuse when no platform on the timetable is free, or there's nothing to copy", () => {
    const { world, train } = line();
    unwrap(world.copyTrain(train.id));
    unwrap(world.copyTrain(train.id));
    expect(world.copyTrain(train.id).ok).toBe(false);
    const other = line();
    const empty = unwrap(other.world.addTrain(other.m.id, 1));
    const result = other.world.copyTrain(empty.id);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/no timetable/);
  });

  it("fill departures through the day", () => {
    expect(departuresEvery(6 * 60, 60, 9 * 60)).toEqual([360, 420, 480, 540]);
    expect(departuresEvery(6 * 60, 0, 9 * 60)).toEqual([]);
  });
});
