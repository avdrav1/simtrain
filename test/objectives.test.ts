import { describe, expect, it } from "vitest";
import { createScenario } from "../src/sim/scenario";
import { World } from "../src/sim/world";
import { objectives } from "../src/ui/objectives";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

function goalWorld(): World {
  const world = new World(60, 20);
  world.addTown("Ashford", 8, 6, [world.index(8, 6)]);
  world.addTown("Brookvale", 30, 6, [world.index(30, 6)]);
  world.addTown("Cedar Hill", 52, 6, [world.index(52, 6)]);
  world.money = 10_000_000;
  world.goal = { deadlineDay: 2, startingFunds: 10_000_000, status: "playing", connected: [], endedAt: null, bankrupt: false };
  return world;
}

/** Ids of the steps not yet done, in order. */
function todo(world: World): string[] {
  return objectives(world).steps.filter((s) => !s.done).map((s) => s.id);
}

describe("the goal checklist", () => {
  it("ticks off each step of a first line as it is built", () => {
    const world = goalWorld();
    expect(todo(world)).toEqual(["station", "second", "track", "train", "timetable", "run", "all"]);
    const a = unwrap(world.placeStation(8, 10, "x"));
    expect(todo(world)[0]).toBe("second");
    // A station outside any town does not count.
    unwrap(world.placeStation(19, 14, "x"));
    expect(todo(world)[0]).toBe("second");
    const b = unwrap(world.placeStation(30, 10, "x"));
    expect(todo(world)[0]).toBe("track");
    unwrap(world.layTrack(World.trackPath(2, 10, 20, 10)));
    expect(todo(world)[0]).toBe("track");
    unwrap(world.layTrack(World.trackPath(20, 10, 36, 10)));
    expect(todo(world)[0]).toBe("train");
    const train = unwrap(world.addTrain(a.id, 1));
    expect(todo(world)[0]).toBe("timetable");
    unwrap(world.setTimetable(train.id, [{ stationId: a.id, dwell: 0, departures: [] }]));
    expect(todo(world)[0]).toBe("timetable");
    unwrap(world.setTimetable(train.id, [
      { stationId: a.id, dwell: 0, departures: [] },
      { stationId: b.id, dwell: 0, departures: [] },
    ]));
    const step = objectives(world).steps.find((s) => s.id === "run")!;
    expect(step.trainId).toBe(train.id);
    run(world, 60);
    expect(todo(world)).toEqual(["all"]);
    expect(objectives(world).steps.at(-1)!.title).toBe("Connect every town (2/3)");
  });

  it("keeps the walkthrough ticked once two towns are connected, even if the line is taken up", () => {
    const world = goalWorld();
    world.goal!.connected = [1, 2];
    expect(todo(world)).toEqual(["all"]);
  });

  it("does not count the railway's depot as the player's station", () => {
    const world = createScenario(1);
    expect(todo(world)[0]).toBe("station");
    expect(objectives(world).bonus!.done).toBe(false);
  });

  it("ticks the bonus when a freight train unloads at a town's freight station", () => {
    const world = goalWorld();
    const yard = unwrap(world.placeStation(8, 10, "x", 2));
    const train = unwrap(world.addTrain(yard.id, 1, "freight"));
    unwrap(world.setTimetable(train.id, [{ stationId: yard.id, dwell: 1, departures: [], freight: "load" }]));
    expect(objectives(world).bonus!.done).toBe(false);
    unwrap(world.setTimetable(train.id, [{ stationId: yard.id, dwell: 1, departures: [], freight: "unload" }]));
    expect(objectives(world).bonus!.done).toBe(true);
  });
  it("waits for track a train can run on, not track that only meets by way of the main line", () => {
    const world = goalWorld();
    // The railway's main line runs north to south between the towns.
    const main = World.trackPath(20, 1, 20, 18);
    unwrap(world.layTrack(main));
    for (const [x, y] of main) world.mainLine.add(world.index(x, y));
    const a = unwrap(world.placeStation(8, 10, "x"));
    const b = unwrap(world.placeStation(30, 4, "x"));
    // Each station's line crosses the main line and stops: they touch only through the railway's track.
    unwrap(world.layTrack(World.trackPath(2, 10, 24, 10)));
    unwrap(world.layTrack(World.trackPath(16, 4, 36, 4)));
    expect(todo(world)[0]).toBe("track");
    // Joining the two lines on the player's own side of the main line is what connects them.
    unwrap(world.layTrack(World.trackPath(24, 10, 24, 4)));
    expect(todo(world)[0]).toBe("train");
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [
      { stationId: a.id, dwell: 0, departures: [] },
      { stationId: b.id, dwell: 0, departures: [] },
    ]));
    run(world, 60);
    expect(train.status).not.toBe("noRoute");
    expect(todo(world)).toEqual(["all"]);
  });
});
