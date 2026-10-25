import { describe, expect, it } from "vitest";
import { N } from "../src/sim/dir";
import { rollEvent } from "../src/sim/events";
import { emptyStock } from "../src/sim/industry";
import {
  HAUL_MAX,
  HAUL_MIN,
  HAUL_RATE,
  type TownRequest,
  haulAmount,
  haulCandidates,
  offerRequest,
  requestProgress,
  requestTerms,
  requestTitle,
} from "../src/sim/requests";
import { createScenario } from "../src/sim/scenario";
import { MINUTES_PER_DAY } from "../src/sim/time";
import type { Train } from "../src/sim/train";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  const until = world.time + minutes;
  while (world.time < until) world.step(0.25);
}

/**
 * A steel works, Pit Colliery and Deep Colliery north of an east–west line on row 6, each with its
 * freight station, and a town far off to the south-east. The connect goal is won, so it is a sandbox
 * map in business.
 */
function coalfield() {
  const world = new World(50, 20);
  world.addTown("Eastby", 44, 16, [world.index(44, 16)]);
  const works = world.addFactory("steelWorks", "Braddock Steel Works", 10, 2);
  const colliery = world.addFactory("colliery", "Pit Colliery", 20, 2);
  const other = world.addFactory("colliery", "Deep Colliery", 32, 2);
  world.money = 5_000_000;
  world.goal = { deadlineDay: 9, startingFunds: 5_000_000, status: "won", connected: [], endedAt: null, bankrupt: false };
  unwrap(world.layTrack(World.trackPath(1, 6, 48, 6)));
  const yard = unwrap(world.placeStation(11, 6, "x", N));
  const pit = unwrap(world.placeStation(21, 6, "x", N));
  const deep = unwrap(world.placeStation(33, 6, "x", N));
  return { world, works, colliery, other, yard, pit, deep };
}

/** A freight train at `stationId` with `tonnes` of coal aboard, loaded at `fromId`, that unloads where it stands. */
function unloading(world: World, stationId: number, tonnes: number, fromId: number): Train {
  const train = unwrap(world.addTrain(stationId, 2, "freight", "american_freight"));
  train.cargo = tonnes;
  train.cargoKind = "coal";
  train.cargoFrom = fromId;
  unwrap(world.setTimetable(train.id, [{ stationId, dwell: 5, departures: [], freight: "unload" }]));
  return train;
}

/** An accepted haul from `factoryId`, unless `fields` says otherwise. */
function haul(world: World, factoryId: number, fields: Partial<TownRequest> = {}): TownRequest {
  const amount = fields.amount ?? 800;
  const r: TownRequest = {
    id: world.nextRequestId++,
    kind: "haul",
    townId: null,
    factoryId,
    cargo: "coal",
    toTownId: null,
    amount,
    progress: 0,
    reward: amount * HAUL_RATE.coal,
    rate: HAUL_RATE.coal,
    accepted: true,
    dueAt: world.time + 6 * MINUTES_PER_DAY,
    ...fields,
  };
  world.requests.push(r);
  return r;
}

describe("haulage contracts", () => {
  it("pay their bonus a tonne on paid unloads of loads from the factory's own yard, in the same coin", () => {
    const { world, colliery, yard, pit } = coalfield();
    const r = haul(world, colliery.id);
    expect(requestTitle(world, r)).toBe("Pit Colliery: haul 800 t of Coal");
    const train = unloading(world, yard.id, 40, pit.id);
    run(world, 10);
    expect(r.progress).toBe(40);
    expect(world.ledger.today.requests).toBe(40 * 150);
    expect(requestProgress(world, r)).toBe("40 of 800 t · $6,000 so far");
    const coin = world.moments.find((m) => m.kind === "earned" && m.trainId === train.id);
    expect(coin).toBeDefined();
    expect(coin!.kind === "earned" && coin!.amount).toBe(world.ledger.today.freight + 40 * 150);
  });

  it("count nothing from another yard, nor an unload that earns nothing", () => {
    const { world, colliery, yard, pit, deep } = coalfield();
    const r = haul(world, colliery.id);
    unloading(world, yard.id, 40, deep.id);
    // Coal left in another colliery's yard is paid for by no one.
    unloading(world, deep.id, 40, pit.id);
    run(world, 10);
    expect(world.ledger.today.freight).toBeGreaterThan(0);
    expect(r.progress).toBe(0);
    expect(world.ledger.today.requests).toBe(0);
  });

  it("stop at what they ask for, and once filled announce the total and ask again at the next midnight", () => {
    const { world, colliery, yard, pit } = coalfield();
    const r = haul(world, colliery.id, { amount: 300, progress: 280 });
    unloading(world, yard.id, 40, pit.id);
    run(world, 10);
    expect(r.progress).toBe(300);
    expect(world.ledger.today.requests).toBe(20 * 150);
    run(world, 60);
    expect(world.requests).toEqual([]);
    expect(world.news.some((n) => n.text === "✓ Hauled 300 t for Pit Colliery: $45,000 in bonuses")).toBe(true);
    expect(`owed:${colliery.id}` in world.offerLog).toBe(true);
    const next = (Math.floor(world.time / MINUTES_PER_DAY) + 1) * MINUTES_PER_DAY;
    const offer = offerRequest(world, next)!;
    expect(offer.kind).toBe("haul");
    expect(offer.factoryId).toBe(colliery.id);
    expect(offer.accepted).toBe(false);
    expect(requestTerms(world, offer)).toBe("+$150 a tonne, up to $120,000 · 6 months · no forfeit");
    expect(`owed:${colliery.id}` in world.offerLog).toBe(false);
  });

  it("end at their time with what they paid, and no forfeit", () => {
    const { world, colliery } = coalfield();
    haul(world, colliery.id, { progress: 620, dueAt: world.time + 60 });
    settle(world);
    expect(world.requests).toEqual([]);
    expect(world.news.at(-1)?.text).toBe("Pit Colliery's contract ended: 620 of 800 t, $93,000 in bonuses");
    // Nothing paid back, nothing forfeit.
    expect(world.ledger.today.requests).toBe(0);
  });

  it("end when the factory closes, keeping what was paid", () => {
    const { world, colliery } = coalfield();
    haul(world, colliery.id, { progress: 100 });
    world.offerLog[`owed:${colliery.id}`] = 0;
    colliery.closed = true;
    settle(world);
    expect(world.requests).toEqual([]);
    expect(world.news.at(-1)?.text).toBe("Pit Colliery closed: its contract ends with $15,000 in bonuses");
    expect(world.ledger.today.requests).toBe(0);
    expect(`owed:${colliery.id}` in world.offerLog).toBe(false);
  });

  it("are offered for coal only while a steel works is open, and never by a works", () => {
    const { world, works, colliery, other } = coalfield();
    expect(haulCandidates(world).map((c) => c.factoryId)).toEqual([colliery.id, other.id]);
    works.closed = true;
    expect(haulCandidates(world)).toEqual([]);
    // Towns always buy Timber and Stone.
    const mill = world.addFactory("sawmill", "Pine Sawmill", 40, 12);
    expect(haulCandidates(world).map((c) => [c.factoryId, c.cargo, c.rate])).toEqual([[mill.id, "timber", 250]]);
  });

  it("ask 800 t at level 1, and between 300 and 1,500 t at any level", () => {
    expect(haulAmount({ level: 1 })).toBe(800);
    for (const level of [1, 2, 3, 4]) {
      expect(haulAmount({ level })).toBeGreaterThanOrEqual(HAUL_MIN);
      expect(haulAmount({ level })).toBeLessThanOrEqual(HAUL_MAX);
    }
    expect(haulAmount({ level: 4 })).toBe(1_500);
  });

  it("are offered first by a factory that has just opened on a sandbox map, and not elsewhere", () => {
    const opened = (campaign: boolean) => {
      const world = createScenario(3);
      world.goal!.status = "won";
      if (campaign) world.campaign = { level: 0 };
      const before = world.factories.length;
      for (let day = 1; day <= 200 && world.factories.length === before; day++) {
        world.time = day * MINUTES_PER_DAY;
        rollEvent(world, world.time);
      }
      return { world, factory: world.factories.at(-1)! };
    };
    const { world, factory } = opened(false);
    expect(world.offerLog[`owed:${factory.id}`]).toBe(Math.round(world.time / MINUTES_PER_DAY));
    const offer = offerRequest(world, world.time + MINUTES_PER_DAY)!;
    expect(offer.kind).toBe("haul");
    expect(offer.factoryId).toBe(factory.id);

    const elsewhere = opened(true);
    expect(Object.keys(elsewhere.world.offerLog)).toEqual([]);
  });
});

/** Runs to the top of the next hour, where contracts are settled. */
function settle(world: World): void {
  run(world, 60 - (world.time % 60));
}
