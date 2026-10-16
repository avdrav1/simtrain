import { describe, expect, it } from "vitest";
import { BUSINESSES } from "../src/sim/business";
import { COMMUTE_BACK, COMMUTE_OUT, FACTORY_JOBS, commuteRiders } from "../src/sim/economy";
import { USES, landUse, townReach } from "../src/sim/growth";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/**
 * Homeby, five 4-storey homes, and Workby, a one-storey home at its centre between two 4-storey
 * workplaces, 30 tiles apart on row 6, each with a passenger station on a line along row 10; with
 * `linked`, a train runs between them. Both towns are full.
 */
function homeAndWork(linked = true) {
  const world = new World(40, 16);
  const home = world.addTown("Homeby", 4, 6, [2, 3, 4, 5, 6].map((x) => world.index(x, 6)));
  const work = world.addTown("Workby", 34, 6, [world.index(34, 6), world.index(33, 6), world.index(35, 6)]);
  for (const t of home.buildings) {
    world.buildingLevel[t] = 4;
    world.buildingUse[t] = 0;
  }
  for (const t of work.buildings.slice(1)) {
    world.buildingLevel[t] = 4;
    world.buildingUse[t] = USES.indexOf("work");
  }
  world.buildingUse[work.buildings[0]!] = 0;
  for (const t of [home, work]) t.residents = world.capacity(t);
  unwrap(world.layTrack(World.trackPath(1, 10, 38, 10)));
  const h = unwrap(world.placeStation(4, 10, "x"));
  const w = unwrap(world.placeStation(34, 10, "x"));
  if (linked) {
    const train = unwrap(world.addTrain(h.id, 2));
    unwrap(world.setTimetable(train.id, [{ stationId: h.id, dwell: 0, departures: [] }, { stationId: w.id, dwell: 0, departures: [] }]));
  }
  world.money = 10_000_000;
  return { world, home, work, h, w };
}

/** Riders who set out from `station` bound for `town`: still waiting, or already aboard a train. */
function boundFor(world: World, station: { id: number; waiting: Array<{ to: number | null; count: number }> }, town: number): number {
  const waiting = station.waiting.reduce((sum, g) => sum + (g.to === town ? g.count : 0), 0);
  const aboard = world.trains.reduce((sum, t) => sum + t.passengers.reduce((s, g) => s + (g.from === station.id && g.to === town ? g.count : 0), 0), 0);
  return waiting + aboard;
}

describe("jobs", () => {
  it("come from shops and workplaces, the player's businesses, and open factories nearby", () => {
    const { world, work } = homeAndWork();
    const before = world.jobs(work);
    expect(before).toBeGreaterThan(0);
    unwrap(world.placeBusiness(32, 7, "office"));
    expect(world.jobs(work)).toBe(before + BUSINESSES.office.jobs);
    const factory = world.addFactory("quarry", "Workby Quarry", 36, 12);
    expect(world.jobs(work)).toBe(before + BUSINESSES.office.jobs + FACTORY_JOBS);
    factory.closed = true;
    expect(world.jobs(work)).toBe(before + BUSINESSES.office.jobs);
  });
});

describe("commuters", () => {
  it("ride from a town short of work to a linked one with jobs, no more than it has open", () => {
    const { world, home, work } = homeAndWork();
    const flows = world.commutes();
    expect(flows.map((c) => [c.from, c.to])).toEqual([[home.id, work.id]]);
    const open = world.jobs(work) - Math.min(world.workers(work), world.jobs(work));
    expect(world.workers(home)).toBeGreaterThan(open);
    expect(flows[0]!.count).toBe(open);
  });

  it("don't commute between towns no train links", () => {
    const { world } = homeAndWork(false);
    expect(world.commutes()).toEqual([]);
  });

  it("give a town short of work more of its people in work, once linked", () => {
    const linked = homeAndWork();
    const alone = homeAndWork(false);
    expect(alone.world.employment(alone.home, alone.world.commutes())).toBe(0);
    expect(linked.world.employment(linked.home, linked.world.commutes())).toBeGreaterThan(0);
    expect(linked.world.occupancyGoal(linked.home)).toBeGreaterThan(alone.world.occupancyGoal(alone.home));
  });

  it("fill the platforms out to work in the morning rush and home in the evening", () => {
    const morning = homeAndWork();
    const flow = morning.world.commutes()[0]!;
    morning.world.time = 8 * 60 - 0.25;
    run(morning.world, 0.25);
    const out = boundFor(morning.world, morning.h, morning.work.id);
    expect(out).toBeGreaterThanOrEqual(commuteRiders(flow.count, 7, COMMUTE_OUT));
    expect(boundFor(morning.world, morning.w, morning.home.id)).toBeLessThan(commuteRiders(flow.count, 7, COMMUTE_OUT));

    const noon = homeAndWork();
    noon.world.time = 12 * 60 - 0.25;
    run(noon.world, 0.25);
    expect(boundFor(noon.world, noon.h, noon.work.id)).toBeLessThan(out);

    const evening = homeAndWork();
    evening.world.time = 18 * 60 - 0.25;
    run(evening.world, 0.25);
    expect(boundFor(evening.world, evening.w, evening.home.id)).toBeGreaterThanOrEqual(commuteRiders(flow.count, 17, COMMUTE_BACK));
    expect(boundFor(evening.world, evening.h, evening.work.id)).toBeLessThan(commuteRiders(flow.count, 17, COMMUTE_BACK));
  });
});

describe("land use", () => {
  it("makes every town's centre a home and gives each tile the same use every time", () => {
    const town = { id: 3, x: 20, y: 20 };
    const centre = 20 * 64 + 20;
    expect(landUse(town, centre, centre, 0)).toBe("home");
    const uses = new Set<string>();
    for (let t = 0; t < 400; t++) {
      const use = landUse(town, t, centre, 0.1);
      expect(landUse(town, t, centre, 0.1)).toBe(use);
      uses.add(use);
    }
    // The middle of town mixes all three; its edge is all homes and shops.
    expect([...uses].sort()).toEqual(["home", "shop", "work"]);
    for (let t = 0; t < 400; t++) expect(landUse(town, t, centre, 0.9)).not.toBe("work");
  });

  it("is saved, and older saves work it out from the land, housing nobody without a home", () => {
    const { world, home, work } = homeAndWork();
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data));
    expect([...loaded.buildingUse]).toEqual([...world.buildingUse]);
    for (const t of data.towns) delete t.uses;
    const old = unwrap(deserializeWorld(data));
    for (const town of [home, work]) {
      const centre = world.index(town.x, town.y);
      for (const t of town.buildings) {
        const reach = townReach(town, t % world.width, Math.floor(t / world.width));
        expect(old.buildingUse[t]).toBe(USES.indexOf(landUse(town, t, centre, reach)));
      }
      const loadedTown = old.towns.find((o) => o.id === town.id)!;
      expect(loadedTown.residents).toBeLessThanOrEqual(old.capacity(loadedTown));
    }
  });
});
