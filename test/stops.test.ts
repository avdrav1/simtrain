import { describe, expect, it } from "vitest";
import { N } from "../src/sim/dir";
import { departuresEvery, formatClock } from "../src/sim/time";
import { World } from "../src/sim/world";
import { everyOf, stopMarker, suggestStop } from "../src/ui/stops";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/**
 * One line along row 6: passenger stations at x 5 (a), 15 (d) and 26 (b), a freight station by a
 * quarry at x 20 with its yard north; and a passenger station at x 9 on row 10, nearest a but on no
 * track that reaches it.
 */
function line() {
  const world = new World(32, 14);
  world.money = 5_000_000;
  world.addFactory("quarry", "Hill Quarry", 19, 2);
  unwrap(world.layTrack(World.trackPath(1, 6, 30, 6)));
  const a = unwrap(world.placeStation(5, 6, "x"));
  const d = unwrap(world.placeStation(13, 6, "x"));
  const pit = unwrap(world.placeStation(20, 6, "x", N));
  const b = unwrap(world.placeStation(26, 6, "x"));
  const lone = unwrap(world.placeStation(9, 10, "x"));
  return { world, a, b, d, pit, lone };
}

describe("a new train's timetable", () => {
  it("starts at the station it was put on, standing idle and costing nothing until it has somewhere to go", () => {
    const { world, a } = line();
    const train = unwrap(world.addTrain(a.id, 1));
    expect(train.stops).toEqual([{ stationId: a.id, dwell: 1, departures: [], freight: "none" }]);
    expect(train.status).toBe("idle");
    run(world, 120);
    expect(train.status).toBe("idle");
    expect(world.ledger.today.running).toBe(0);
    // Still where it was put, so buying it can be undone in full.
    expect(unwrap(world.undo()).refund).toBe(world.trainPrice(1));
    expect(world.trains).toEqual([]);
  });

  it("sets off once a second stop is added, from its first stop", () => {
    const { world, a, b } = line();
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [...train.stops, { stationId: b.id, dwell: 1, departures: [] }]));
    run(world, 60);
    expect(train.stats.today.departures).toBeGreaterThan(0);
  });

  it("guesses Load for a freight train put at a factory's yard", () => {
    const { world, pit } = line();
    const train = unwrap(world.addTrain(pit.id, 1, "freight"));
    expect(train.stops).toEqual([{ stationId: pit.id, dwell: 1, departures: [], freight: "load" }]);
  });
});

describe("+ Add stop", () => {
  const passenger = (world: World) => [...world.stations.values()].filter((s) => s.kind === "passenger");

  it("suggests the nearest station of the train's kind it can reach, not one already on the route", () => {
    const { world, a, b, d } = line();
    const train = unwrap(world.addTrain(a.id, 1));
    // The lone station is nearer, but no track reaches it.
    expect(suggestStop(world, train, [a.id], passenger(world))?.id).toBe(d.id);
    expect(suggestStop(world, train, [a.id, d.id], passenger(world))?.id).toBe(b.id);
    // With nothing left to reach, it falls back to the first station but the last stop.
    expect(suggestStop(world, train, [a.id, d.id, b.id], passenger(world))?.id).toBe(a.id);
  });

  it("starts from where the train stands when its timetable is empty", () => {
    const { world, b, d } = line();
    const train = unwrap(world.addTrain(b.id, 1));
    expect(suggestStop(world, train, [], passenger(world))?.id).toBe(d.id);
  });

  it("has nothing to suggest with no stations", () => {
    const { world, a } = line();
    const train = unwrap(world.addTrain(a.id, 1));
    expect(suggestStop(world, train, [a.id], [])).toBeNull();
  });
});

describe("stop markers and departures", () => {
  it("mark passenger and freight stations apart", () => {
    const { world, a, pit } = line();
    expect(stopMarker(world, a)).not.toBe(stopMarker(world, pit));
  });

  it("know which 'every …' choice a stop's times are", () => {
    expect(everyOf("")).toBe(0);
    expect(everyOf(departuresEvery(6 * 60, 30, 23 * 60).map(formatClock).join(", "))).toBe(30);
    expect(everyOf("07:15, 09:00")).toBeNull();
    expect(everyOf("nonsense")).toBeNull();
  });
});
