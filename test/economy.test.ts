import { describe, expect, it } from "vitest";
import { emptyStock } from "../src/sim/industry";
import { N, S } from "../src/sim/dir";
import {
  LOAN_LIMIT,
  LOAN_STEP,
  PATIENCE,
  PEOPLE_PER_STOREY,
  RIDERS_PER_PERSON_HOUR,
  SEATS_PER_CAR,
  SHRINK_AFTER,
  UPKEEP_PER_STATION,
  UPKEEP_PER_TRACK_TILE,
  fare,
  freightPay,
  runningCost,
  serviceOf,
} from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/**
 * Two towns on row 6, 30 tiles apart, each with a passenger station on a line along row 10
 * (x 3–5 and x 33–35). The clock starts at 06:00.
 */
function twoTowns(money: number | null = 1_000_000) {
  const world = new World(40, 16);
  const west = world.addTown("Westby", 4, 6, [world.index(4, 6), world.index(5, 6), world.index(3, 6)]);
  const east = world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  world.money = money;
  return { world, west, east, a, b };
}

describe("riders", () => {
  it("come to a town's passenger station every hour in proportion to its people", () => {
    const { world, west, a } = twoTowns();
    for (const t of west.buildings) world.buildingUse[t] = 0;
    expect(world.capacity(west)).toBe(3 * PEOPLE_PER_STOREY);
    expect(world.population(west)).toBe(west.residents);
    run(world, 60);
    // Their share of the town's people, rounded up.
    const first = world.waitingAt(a);
    expect(first).toBe(Math.ceil(world.population(west) * RIDERS_PER_PERSON_HOUR));
    // Bigger towns send more: their share, rounded up.
    world.buildingLevel[world.index(4, 6)] = 4;
    west.residents = world.capacity(west);
    run(world, 60);
    expect(world.waitingAt(a)).toBe(first + Math.ceil(world.population(west) * RIDERS_PER_PERSON_HOUR));
  });

  it("give up after waiting too long, and count against the town", () => {
    const { world, west, a } = twoTowns();
    a.waiting.push({ count: 12, since: world.time, to: null, via: null });
    run(world, PATIENCE);
    expect(a.waiting[0]!.count).toBe(12);
    run(world, 1);
    expect(a.waiting.some((g) => g.count === 12)).toBe(false);
    expect(west.lostToday).toBe(12);
  });

  it("that give up are shown on the map at their station, as many as gave up", () => {
    const { world, a } = twoTowns();
    a.waiting.push({ count: 7, since: world.time - PATIENCE - 1, to: null, via: null });
    world.step(0.25);
    expect(world.moments.filter((m) => m.kind === "lost")).toEqual([expect.objectContaining({ stationId: a.id, riders: 7 })]);
  });

  it("board oldest first as far as seats allow, and pay a fare by distance when they reach another town", () => {
    const { world, west, a, b } = twoTowns();
    a.waiting.push({ count: 30, since: world.time - 50, to: null, via: null }, { count: 30, since: world.time - 10, to: null, via: null });
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: a.id, dwell: 1, departures: [] },
        { stationId: b.id, dwell: 1, departures: [] },
      ]),
    );
    run(world, 0.5);
    expect(world.ridersAboard(train)).toBe(SEATS_PER_CAR);
    expect(a.waiting).toEqual([{ count: 20, since: world.time - 10.5, to: null, via: null }]);
    expect(west.servedToday).toBe(SEATS_PER_CAR);
    const before = world.money!;
    for (let t = 0; t < 120 && world.ridersAboard(train) > 0; t += 0.25) world.step(0.25);
    expect(world.ridersAboard(train)).toBe(0);
    expect(world.ledger.today.fares).toBe(SEATS_PER_CAR * fare(30));
    expect(world.money!).toBeGreaterThan(before);
  });

  it("only board a train that goes on to another town", () => {
    const { world, a } = twoTowns();
    a.waiting.push({ count: 10, since: world.time, to: null, via: null });
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [{ stationId: a.id, dwell: 30, departures: [] }]));
    run(world, 5);
    expect(world.ridersAboard(train)).toBe(0);
    expect(world.waitingAt(a)).toBe(10);
  });
});

describe("money", () => {
  it("charges each running train by the hour, but not one standing idle", () => {
    const { world, a, b } = twoTowns();
    const idle = unwrap(world.addTrain(a.id, 1));
    const busy = unwrap(world.addTrain(b.id, 2));
    unwrap(world.setTimetable(busy.id, [{ stationId: a.id, dwell: 0, departures: [] }]));
    expect(idle.status).toBe("idle");
    run(world, 60);
    expect(world.ledger.today.running).toBe(world.runningPrice(2));
    expect(world.runningPrice(2)).toBe(Math.round(runningCost(2) * world.priceLevel()));
  });

  it("closes the day at midnight: upkeep, interest, and yesterday's books", () => {
    const { world } = twoTowns();
    unwrap(world.takeLoan());
    const tiles = [...world.track].filter((m) => m !== 0).length;
    world.time = MINUTES_PER_DAY - 0.25;
    run(world, 0.25);
    // Upkeep is charged at the year's price level; interest is not.
    expect(world.ledger.yesterday.upkeep).toBe(Math.round((tiles * UPKEEP_PER_TRACK_TILE + 2 * UPKEEP_PER_STATION) * world.priceLevel()));
    expect(world.ledger.yesterday.interest).toBe(LOAN_STEP / 100);
    expect(world.ledger.today.upkeep).toBe(0);
  });

  it("lends in steps up to the limit, and takes repayments out of cash", () => {
    const { world } = twoTowns(0);
    for (let i = 0; i < LOAN_LIMIT / LOAN_STEP; i++) unwrap(world.takeLoan());
    expect(world.takeLoan().ok).toBe(false);
    expect(world.money).toBe(LOAN_LIMIT);
    unwrap(world.repayLoan());
    expect([world.loan, world.money]).toEqual([LOAN_LIMIT - LOAN_STEP, LOAN_LIMIT - LOAN_STEP]);
    world.money = 0;
    expect(world.repayLoan().ok).toBe(false);
  });

  it("goes bankrupt after two midnights in a row in the red, while the goal is in play", () => {
    const { world } = twoTowns(-1);
    world.goal = { deadlineDay: 9, startingFunds: 0, status: "playing", connected: [], endedAt: null, bankrupt: false };
    world.time = MINUTES_PER_DAY - 1;
    run(world, 2);
    expect(world.goal.status).toBe("playing");
    run(world, MINUTES_PER_DAY);
    expect(world.goal.status).toBe("lost");
    expect(world.goal.bankrupt).toBe(true);
  });

  it("pays for materials unloaded at a town's freight station", () => {
    const { world } = twoTowns();
    unwrap(world.layTrack(World.trackPath(10, 12, 20, 12)));
    const yard = unwrap(world.placeStation(15, 12, "x", S));
    const town = world.addTown("Midby", 15, 15, [world.index(15, 15)]);
    expect(town.id).toBe(3);
    // A station already built does not change hands, so this one is checked by the yard's town.
    yard.townId = town.id;
    const train = unwrap(world.addTrain(yard.id, 1, "freight"));
    train.cargo = 20;
    train.cargoKind = "timber";
    unwrap(world.setTimetable(train.id, [{ stationId: yard.id, dwell: 5, departures: [], freight: "unload" }]));
    run(world, 2);
    // Set aboard directly, the load has no station it came from: it pays the flat part only.
    expect(world.ledger.today.freight).toBe(20 * freightPay(0, "timber"));
  });

  it("pays for freight by the distance from where it was loaded, and keeps that through a save", () => {
    const world = new World(40, 16);
    world.addTown("Westby", 4, 6, [world.index(4, 6)]);
    unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
    const drop = unwrap(world.placeStation(4, 10, "x", N));
    const pick = unwrap(world.placeStation(34, 10, "x", S));
    pick.stock = { ...emptyStock(), timber: 200, stone: 200 };
    world.money = 1_000_000;
    const train = unwrap(world.addTrain(pick.id, 1, "freight"));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: pick.id, dwell: 1, departures: [], freight: "load" },
        { stationId: drop.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    for (let m = 0; train.cargo === 0 && m < 6 * 60; m += 0.25) world.step(0.25);
    expect(train.cargoFrom).toBe(pick.id);
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    expect(unwrap(deserializeWorld(data)).trains[0]!.cargoFrom).toBe(pick.id);
    for (let m = 0; train.stats.today.delivered === 0 && m < 6 * 60; m += 0.25) world.step(0.25);
    // The platforms' middles, (34,10) and (4,10), are 30 tiles apart.
    expect(world.ledger.today.freight).toBe(train.stats.today.delivered * freightPay(30, "timber"));
  });

  it("costs and pays nothing where building is free", () => {
    const { world, a, b } = twoTowns(null);
    a.waiting.push({ count: 10, since: world.time, to: null, via: null });
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 0, departures: [] }]));
    run(world, 120);
    expect(world.money).toBeNull();
    expect(world.ledger.today).toEqual({ fares: 0, freight: 0, running: 0, upkeep: 0, interest: 0, building: 0, business: 0, requests: 0, tax: 0 });
  });
});

describe("service ratings", () => {
  it("start fair with a passenger station, rise with good service and fall when riders give up", () => {
    const { world, west, a, b } = twoTowns();
    run(world, 60);
    expect(west.rating).toBe(0.5);
    const train = unwrap(world.addTrain(a.id, 3));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: a.id, dwell: 0, departures: [] },
        { stationId: b.id, dwell: 0, departures: [] },
      ]),
    );
    run(world, 12 * 60);
    expect(serviceOf(west.rating)).toBe("good");
    unwrap(world.removeTrain(train.id));
    run(world, 24 * 60);
    expect(serviceOf(west.rating)).toBe("poor");
  });

  it("set the pace of building: none under poor service, and towns shrink to their first size when it lasts", () => {
    const { world, west, a } = twoTowns();
    // A freight station beside Westby with plenty of materials, and nobody ever taking the riders.
    unwrap(world.layTrack(World.trackPath(8, 2, 8, 9)));
    const goods = unwrap(world.placeStation(8, 4, "y", 1));
    expect(goods.townId).toBe(west.id);
    expect(a.townId).toBe(west.id);
    goods.stock = { ...emptyStock(), timber: 200, stone: 200 };
    run(world, 6 * 60);
    expect(west.buildings.length).toBeGreaterThan(3);
    // Fair to begin with; then riders pile up and give up.
    run(world, 24 * 60);
    expect(serviceOf(west.rating)).toBe("poor");
    goods.stock = { ...emptyStock(), timber: 200, stone: 200 };
    const storeys = () => west.buildings.reduce((s, t) => s + world.buildingLevel[t]!, 0);
    const grown = storeys();
    run(world, 60);
    expect(storeys()).toBeLessThanOrEqual(grown);
    run(world, SHRINK_AFTER + 10 * 24 * 60);
    expect(storeys()).toBe(west.minStoreys);
  });
});
