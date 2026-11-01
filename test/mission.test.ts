import { describe, expect, it } from "vitest";
import { createMission, offers } from "../src/sim/campaign";
import { N } from "../src/sim/dir";
import { STOCKPILE_CAPACITY, emptyStock, factoryCargo } from "../src/sim/industry";
import { MISSIONS, MISSION_KEEP_SHARE, missionStars } from "../src/sim/mission";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { createScenario } from "../src/sim/scenario";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";
import { lessonFor } from "../src/ui/lesson";
import { adoptionsOf } from "./catchment-maps";
import { playSteel } from "./steel-play";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/** A steel works with its yard at x 10–12 on a line on row 6, in 1884, and a goal of making `target` t of steel by the end of day 3 on $1,000,000. */
function steelGoal(target: number) {
  const world = new World(50, 16);
  world.startYear = 1884;
  const works = world.addFactory("steelWorks", "Braddock Steel Works", 10, 2);
  unwrap(world.layTrack(World.trackPath(1, 6, 30, 6)));
  const yard = unwrap(world.placeStation(11, 6, "x", N));
  world.money = 1_000_000;
  world.goal = { deadlineDay: 3, startingFunds: 1_000_000, status: "playing", connected: [], endedAt: null, bankrupt: false, steel: { target, made: 0 } };
  return { world, works, yard };
}

describe("the steel mission", () => {
  const mission = MISSIONS.steel;

  it("is a fixed map with a steel works, a coal mine and an iron mine, its budget and its goal", () => {
    const world = createMission("steel");
    expect(world.mission).toBe("steel");
    expect(world.campaign).toBeNull();
    expect(world.startYear).toBe(mission.config.startYear);
    expect(world.money).toBe(mission.funds);
    expect(world.goal).toMatchObject({ deadlineDay: mission.config.deadlineDay, startingFunds: mission.funds, status: "playing", steel: { target: mission.steel, made: 0 } });
    expect(world.factories.map((f) => factoryCargo(f, world))).toEqual(expect.arrayContaining(["steel", "coal", "ore"]));
    // The same map every time.
    expect(createMission("steel").factories.map((f) => [f.kind, f.x, f.y])).toEqual(world.factories.map((f) => [f.kind, f.x, f.y]));
  });

  it("can be won within its budget, with a month to spare, by a plain freight network", () => {
    const world = createMission("steel");
    const adopted = adoptionsOf(world);
    playSteel(world);
    const built = mission.funds - world.money!;
    let lowest = world.money!;
    const end = mission.config.deadlineDay * MINUTES_PER_DAY;
    while (world.goal!.status === "playing" && world.time < end) {
      world.step(0.25);
      lowest = Math.min(lowest, world.money!);
    }
    expect(world.goal!.status).toBe("won");
    expect(world.era.beats).toEqual([]);
    expect(lowest).toBeGreaterThan(0);
    // A thoughtful first try is slower and dearer than this: leave it a good margin of both.
    expect(world.goal!.endedAt!).toBeLessThanOrEqual((mission.config.deadlineDay - 2) * MINUTES_PER_DAY);
    expect(built).toBeLessThan(mission.funds * 0.8);
    expect(missionStars(world)).toEqual({ count: 3, early: true, kept: true });
    // No yard or interchange of the play's comes to serve a town as the towns grow.
    expect(adopted).toEqual([]);
  });

  it("can't be won by making steel without selling it: the works' yard fills first", () => {
    const world = createMission("steel");
    const { market } = playSteel(world);
    const seller = world.trains.find((t) => t.stops.some((s) => s.stationId === market.id))!;
    unwrap(world.removeTrain(seller.id));
    run(world, mission.config.deadlineDay * MINUTES_PER_DAY - world.time);
    expect(world.goal!.status).toBe("lost");
    expect(world.goal!.steel!.made).toBe(STOCKPILE_CAPACITY);
  });

  it("offers only the tools it teaches, and no borrowing, while a game outside the campaign offers everything", () => {
    const world = createMission("steel");
    for (const tool of ["select", "track", "station", "bulldoze", "train", "freight"] as const) expect(offers(world, tool)).toBe(true);
    for (const kept of ["signal", "business", "land", "loan"] as const) expect(offers(world, kept)).toBe(false);
    const plain = createScenario(1);
    for (const feature of ["signal", "business", "land", "loan", "train", "freight"] as const) expect(offers(plain, feature)).toBe(true);
  });

  it("saves which mission it is and how much steel is made; older saves are neither", () => {
    const world = createMission("steel");
    world.goal!.steel!.made = 120;
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data));
    expect(loaded.mission).toBe("steel");
    expect(loaded.goal!.steel).toEqual({ target: mission.steel, made: 120 });
    delete data.mission;
    delete data.goal.steel;
    const older = unwrap(deserializeWorld(data));
    expect(older.mission).toBeNull();
    expect(older.goal!.steel).toBeUndefined();
  });
});

describe("a goal of making steel", () => {
  it("counts the steel the works make into their yard, and is won once there is enough", () => {
    const { world, works, yard } = steelGoal(12);
    works.level = 2;
    yard.stock = { ...emptyStock(), ore: 40, coal: 40 };
    run(world, 60);
    // Hard driving: 7 t an hour a level, from 2 t of ore and 2 of coal a tonne.
    expect(world.goal!.steel!.made).toBe(14);
    expect(world.goal!.status).toBe("won");
    expect(world.goal!.endedAt).toBe(7 * 60);
    run(world, 60);
    expect(world.goal!.steel!.made).toBe(14);
  });

  it("doesn't count what a full yard wastes", () => {
    const { world, yard } = steelGoal(500);
    yard.stock = { ...emptyStock(), ore: 40, coal: 40, steel: STOCKPILE_CAPACITY - 3 };
    run(world, 60);
    expect(world.goal!.steel!.made).toBe(3);
    expect(yard.stock.steel).toBe(STOCKPILE_CAPACITY);
  });

  it("is lost when time runs out short of the steel, and the game carries on", () => {
    const { world, yard } = steelGoal(500);
    yard.stock = { ...emptyStock(), ore: 40, coal: 40 };
    run(world, 3 * MINUTES_PER_DAY);
    expect(world.goal!.status).toBe("lost");
    expect(world.goal!.bankrupt).toBe(false);
    expect(world.goal!.steel!.made).toBe(20);
    const at = world.time;
    run(world, 60);
    expect(world.time).toBe(at + 60);
  });

  it("is lost by going bankrupt", () => {
    const { world } = steelGoal(500);
    world.money = -1;
    run(world, 2 * MINUTES_PER_DAY);
    expect(world.goal!.status).toBe("lost");
    expect(world.goal!.bankrupt).toBe(true);
  });

  it("isn't won by connecting the towns", () => {
    const { world } = steelGoal(500);
    unwrap(world.layTrack(World.trackPath(2, 12, 40, 12)));
    world.addTown("Ashford", 4, 14, [world.index(4, 14)]);
    world.addTown("Bexley", 38, 14, [world.index(38, 14)]);
    const a = unwrap(world.placeStation(4, 12, "x"));
    const b = unwrap(world.placeStation(38, 12, "x"));
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [a, b].map((s) => ({ stationId: s.id, dwell: 0, departures: [] }))));
    run(world, 180);
    expect(train.lastTownId).not.toBeNull();
    expect(world.goal!.connected).toEqual([]);
    expect(world.goal!.status).toBe("playing");
  });

  it("earns a star for the steel, one for a month to spare and one for half the money still in hand", () => {
    const { world } = steelGoal(10);
    const goal = world.goal!;
    expect(missionStars(world).count).toBe(0);
    goal.status = "won";
    goal.endedAt = (goal.deadlineDay - 1) * MINUTES_PER_DAY;
    world.money = goal.startingFunds * MISSION_KEEP_SHARE;
    expect(missionStars(world)).toEqual({ count: 3, early: true, kept: true });
    world.money -= 1;
    goal.endedAt += 1;
    expect(missionStars(world)).toEqual({ count: 1, early: false, kept: false });
    goal.status = "lost";
    expect(missionStars(world).count).toBe(0);
  });
});

describe("the steel mission's lesson", () => {
  it("asks for stations, then a train to the works, then, once steel is made, a train to sell it", () => {
    const world = createMission("steel");
    const lesson = () => Object.fromEntries(lessonFor(world)!.tips.map((t) => [t.id, [t.relevant, t.done]]));
    expect(lesson()).toEqual({ stations: [true, false], train: [false, false], sell: [false, false] });
    const { works, coal, market } = playSteel(world);
    expect(lesson()).toEqual({ stations: [true, true], train: [true, true], sell: [false, true] });
    // Without the selling train, the last tip waits for steel and then asks for one.
    const seller = world.trains.find((t) => t.stops.some((s) => s.stationId === market.id))!;
    unwrap(world.removeTrain(seller.id));
    expect(lesson().sell).toEqual([false, false]);
    while (world.goal!.steel!.made === 0) world.step(0.25);
    expect(lesson().sell).toEqual([true, false]);
    // Unloading steel at a mine sells nothing.
    const wrong = unwrap(world.addTrain(market.id, 1, "freight"));
    unwrap(world.setTimetable(wrong.id, [works, coal].map((s, i) => ({ stationId: s.id, dwell: 5, departures: [], freight: i === 0 ? ("load" as const) : ("unload" as const) }))));
    expect(lesson().sell).toEqual([true, false]);
  });
});
