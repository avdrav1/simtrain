import { describe, expect, it } from "vitest";
import { VETERAN_MILES, engineLabel } from "../src/sim/engines";
import { S } from "../src/sim/dir";
import { checkMilestones } from "../src/sim/milestones";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function oneTown() {
  const world = new World(30, 12);
  const town = world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  return { world, town };
}

describe("milestones", () => {
  it("begin silently, with what the map has already reached", () => {
    const { world, town } = oneTown();
    town.residents = 1_500;
    expect(world.milestones).toBeNull();
    checkMilestones(world, MINUTES_PER_DAY);
    expect(world.milestones).toEqual([{ id: `town:${town.id}:1000`, day: null, text: "Westby passes 1,000 people" }]);
    expect(world.news).toEqual([]);
  });

  it("record each size a town passes, and announce only its highest", () => {
    const { world, town } = oneTown();
    checkMilestones(world, MINUTES_PER_DAY);
    town.residents = 2_100;
    checkMilestones(world, 2 * MINUTES_PER_DAY);
    expect(world.milestones!.map((m) => [m.id, m.day])).toEqual([
      [`town:${town.id}:1000`, 2],
      [`town:${town.id}:2000`, 2],
    ]);
    expect(world.news.map((n) => n.text)).toEqual(["★ Westby passes 2,000 people"]);
    checkMilestones(world, 3 * MINUTES_PER_DAY);
    expect(world.news).toHaveLength(1);
  });

  it("call a town of 5,000 a city", () => {
    const { world, town } = oneTown();
    checkMilestones(world, MINUTES_PER_DAY);
    town.residents = 5_000;
    checkMilestones(world, 2 * MINUTES_PER_DAY);
    expect(world.news.map((n) => n.text)).toEqual(["★ Westby becomes a city: 5,000 people"]);
  });

  it("name the yard a town grew with, else its busiest station, else nothing", () => {
    const fed = oneTown();
    const yard = unwrap(fed.world.placeStation(4, 9, "x", S));
    const platform = unwrap(fed.world.placeStation(4, 3, "x"));
    checkMilestones(fed.world, MINUTES_PER_DAY);
    yard.fed.total = 12;
    const train = unwrap(fed.world.addTrain(platform.id, 1));
    train.stats.yesterday.stops[platform.id] = { on: 30, off: 0 };
    fed.town.residents = 1_200;
    checkMilestones(fed.world, 2 * MINUTES_PER_DAY);
    expect(fed.world.news.map((n) => n.text)).toEqual([`★ Westby passes 1,000 people, fed by ${yard.name}`]);

    const served = oneTown();
    const station = unwrap(served.world.placeStation(4, 3, "x"));
    checkMilestones(served.world, MINUTES_PER_DAY);
    unwrap(served.world.addTrain(station.id, 1)).stats.yesterday.stops[station.id] = { on: 30, off: 0 };
    served.town.residents = 1_200;
    checkMilestones(served.world, 2 * MINUTES_PER_DAY);
    expect(served.world.news.map((n) => n.text)).toEqual([`★ Westby passes 1,000 people, served by ${station.name}`]);
  });

  it("announce the railway paying for itself in gold, with its chime", () => {
    const { world } = oneTown();
    world.money = 1_000_000;
    unwrap(world.placeStation(4, 3, "x"));
    checkMilestones(world, MINUTES_PER_DAY);
    world.ledger.today.fares = world.lifetime().building;
    checkMilestones(world, 2 * MINUTES_PER_DAY);
    expect(world.news).toMatchObject([{ text: "★ Your railway has paid for itself", tone: "great", cue: "payoff" }]);
  });

  it("count each line's riders at midnight, and mark its thousandth", () => {
    const world = new World(40, 16);
    world.addTown("Westby", 4, 6, [world.index(4, 6), world.index(5, 6), world.index(3, 6)]);
    world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
    unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
    const a = unwrap(world.placeStation(4, 10, "x"));
    const b = unwrap(world.placeStation(34, 10, "x"));
    const train = unwrap(world.addTrain(a.id, 2));
    unwrap(world.setTimetable(train.id, [{ stationId: a.id, dwell: 0, departures: [] }, { stationId: b.id, dwell: 0, departures: [] }]));
    world.beginRecords();
    while (world.time < MINUTES_PER_DAY + 1) world.step(0.25);
    expect(train.stats.yesterday.riders).toBeGreaterThan(0);
    expect(train.carried).toBe(train.stats.yesterday.riders);
    train.carried = 1_000;
    checkMilestones(world, 2 * MINUTES_PER_DAY);
    expect(world.milestones!.map((m) => m.id)).toContain(`line:${train.id}:1000`);
    expect(world.news.map((n) => n.text)).toContain(`★ ${train.name} has carried 1,000 riders`);
  });

  it("are checked at midnight, and kept in the save, so a loaded game doesn't announce them again", () => {
    const world = new World(30, 12);
    const block: number[] = [];
    for (let y = 4; y <= 8; y++) for (let x = 6; x <= 10; x++) block.push(world.index(x, y));
    const town = world.addTown("Westby", 8, 6, block);
    // 25 four-storey blocks of homes: room for 1,500.
    for (const t of block) {
      world.buildingLevel[t] = 4;
      world.buildingUse[t] = 0;
    }
    world.beginRecords();
    while (world.time < MINUTES_PER_DAY - 1) world.step(0.25);
    // Set just before midnight, as people drift toward the town's target every hour.
    town.residents = 1_200;
    while (world.time < MINUTES_PER_DAY + 1) world.step(0.25);
    expect(world.milestones!.map((m) => m.id)).toEqual([`town:${town.id}:1000`]);
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data));
    checkMilestones(loaded, 2 * MINUTES_PER_DAY);
    expect(loaded.news).toEqual([]);
    delete data.milestones;
    expect(unwrap(deserializeWorld(data)).milestones).toBeNull();
  });

  it("mark an engine's Veteran miles once, and a new engine on the line earns its own", () => {
    const world = new World(40, 16);
    world.startYear = 1850;
    world.addTown("Westby", 4, 6, [world.index(4, 6)]);
    world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
    unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
    const a = unwrap(world.placeStation(4, 10, "x"));
    world.money = 50_000_000;
    const train = unwrap(world.addTrain(a.id, 1, "passenger", "american"));
    checkMilestones(world, MINUTES_PER_DAY);
    train.engine.miles = VETERAN_MILES;
    const label = engineLabel(train.engine);
    checkMilestones(world, 2 * MINUTES_PER_DAY);
    expect(world.news.map((n) => n.text)).toEqual([`★ ${label} is a veteran: ${VETERAN_MILES.toLocaleString("en-US")} miles`]);
    checkMilestones(world, 3 * MINUTES_PER_DAY);
    expect(world.news).toHaveLength(1);
    unwrap(world.changeModel(train.id, "ten_wheeler"));
    expect(world.news.at(-1)!.text).toMatch(/retires after [\d,]+ miles/);
    train.engine.miles = VETERAN_MILES;
    checkMilestones(world, 4 * MINUTES_PER_DAY);
    expect(world.news.at(-1)!.text).toBe(`★ ${engineLabel(train.engine)} is a veteran: ${VETERAN_MILES.toLocaleString("en-US")} miles`);
    expect(engineLabel(train.engine)).not.toBe(label);
  });

  it("never mark the railway's engines, nor any already a Veteran when records begin", () => {
    const world = new World(40, 16);
    world.addTown("Westby", 4, 6, [world.index(4, 6)]);
    world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
    unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
    const a = unwrap(world.placeStation(4, 10, "x"));
    const b = unwrap(world.placeStation(34, 10, "x"));
    world.money = 50_000_000;
    const old = unwrap(world.addTrain(a.id, 1));
    old.engine.miles = VETERAN_MILES * 2;
    const railway = unwrap(world.addTrain(b.id, 1));
    railway.railway = true;
    checkMilestones(world, MINUTES_PER_DAY);
    expect(world.news).toEqual([]);
    expect(world.milestones!.map((m) => m.id)).toEqual([`engine:${old.engine.no}:veteran`]);
    railway.engine.miles = VETERAN_MILES;
    checkMilestones(world, 2 * MINUTES_PER_DAY);
    expect(world.news).toEqual([]);
  });
});
