import { describe, expect, it } from "vitest";
import { deserializeWorld } from "../src/sim/save";
import type { Train } from "../src/sim/train";
import type { World } from "../src/sim/world";
import report4 from "./jams/report-4.json";
import report5 from "./jams/report-5.json";

/**
 * Two playtest saves (problem reports 4 and 5, 2026-10-20) whose networks jammed for good: in 4,
 * seven trains share single track round Cedar Hill, where freight trains turn back on one platform
 * the passenger line runs through; in 5, a passenger line runs through a freight platform where
 * freight trains turn back, with a passing loop beside the steel works.
 */
const SAVES = { 4: report4, 5: report5 };

function load(id: keyof typeof SAVES): World {
  const result = deserializeWorld(structuredClone(SAVES[id]));
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** The same network with every one of the player's trains bought afresh at a stop of its own timetable: how it runs from a clean start. */
function fresh(id: keyof typeof SAVES): World {
  const world = load(id);
  world.money = null;
  const old = world.trains.filter((t) => !t.railway).map((t) => ({ ...t, stops: [...t.stops] }));
  for (const t of old) world.removeTrain(t.id);
  for (const t of old) {
    const free = (id: number) => !world.trains.some((o) => o.path.some((s) => world.stationOf[s.tile] === id));
    const at = t.stops.findIndex((s) => world.checkTrain(s.stationId, t.cars, t.kind, t.model) === null && free(s.stationId));
    const added = world.addTrain(t.stops[at]!.stationId, t.cars, t.kind, t.model);
    if (!added.ok) throw new Error(added.reason);
    const timetable = world.setTimetable(added.value.id, [...t.stops.slice(at), ...t.stops.slice(0, at)]);
    if (!timetable.ok) throw new Error(timetable.reason);
  }
  return world;
}

/**
 * Runs `days` game days, backing a train up whenever some are jammed. Returns how many times that
 * took, how many stops each train made, and whether two trains ever stood on one platform.
 */
function run(world: World, days: number): { backUps: number; stops: Map<number, number>; shared: boolean } {
  const stops = new Map(world.trains.map((t) => [t.id, 0]));
  const dwelling = new Set<number>();
  let backUps = 0;
  let shared = false;
  const end = world.time + days * 24 * 60;
  while (world.time < end) {
    world.step(0.25);
    for (const t of world.trains) {
      if (t.status === "dwelling" && !dwelling.has(t.id)) stops.set(t.id, stops.get(t.id)! + 1);
      if (t.status === "dwelling") dwelling.add(t.id);
      else dwelling.delete(t.id);
    }
    const on = (t: Train) => new Set(t.path.map((s) => world.stationOf[s.tile]!).filter((s) => s >= 0));
    const platforms = world.trains.filter((t) => t.status !== "away").flatMap((t) => [...on(t)]);
    if (new Set(platforms).size < platforms.length) shared = true;
    const ring = world.trains.map((t) => world.jam(t)).find((jam) => jam && !jam.queued)?.ring;
    if (ring) {
      expect(ring.some((t) => world.backUp(t.id).ok)).toBe(true);
      backUps++;
    }
  }
  return { backUps, stops, shared };
}

describe("jams on the playtest networks", () => {
  it.each([4, 5] as const)("report %i's network runs ten days from a clean start with no jam, every train calling at its stops, one at a time on each platform", (id) => {
    const world = fresh(id);
    const { backUps, stops, shared } = run(world, 10);
    expect(backUps).toBe(0);
    expect(shared).toBe(false);
    for (const [, n] of stops) expect(n).toBeGreaterThan(20);
  });

  it.each([4, 5] as const)("report %i's jammed save gets going again with a Back up or two, and stays going", (id) => {
    const world = load(id);
    const first = run(world, 1);
    expect(first.backUps).toBeGreaterThan(0);
    expect(first.backUps).toBeLessThanOrEqual(3);
    const after = run(world, 9);
    expect(after.backUps).toBe(0);
    for (const [, n] of after.stops) expect(n).toBeGreaterThan(20);
  });

  it("sees a queue behind a jam, and points Back up at the trains in it", () => {
    const world = load(4);
    for (let t = 0; t < 10; t += 0.25) world.step(0.25);
    const train = (id: number) => world.trains.find((t) => t.id === id)!;
    // Trains 6 and 7 are nose to nose on the freight platform; 3 is queued behind 6, 4 behind 7.
    expect(world.jam(train(6))).toEqual({ ring: [train(6), train(7)], queued: false });
    expect(world.jam(train(3))).toEqual({ ring: [train(6), train(7)], queued: true });
    const refused = world.backUp(3);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.reason).toBe("Train 3 is waiting behind Train 6 and Train 7: back one of those up");
    // Train 6 backs up with 3, queued behind it, making room.
    expect(world.backUp(6).ok).toBe(true);
    expect(train(3).status).toBe("running");
  });
});
