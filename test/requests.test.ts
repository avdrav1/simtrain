import { describe, expect, it } from "vitest";
import { emptyStock } from "../src/sim/industry";
import { S } from "../src/sim/dir";
import { CONTRACT_FORFEIT, MAX_OPEN_REQUESTS, REQUEST_DAYS, REQUEST_RATING_PENALTY, type TownRequest } from "../src/sim/requests";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { type GoalStatus, World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  const until = world.time + minutes;
  while (world.time < until) world.step(0.25);
}

/**
 * Westby and Eastby, with a passenger line between them (y = 10), and a freight line (y = 2) from a
 * yard serving no town to Eastby's freight station. The goal is already `status`.
 */
function railway(status: GoalStatus = "won", passengerTrain = true) {
  const world = new World(40, 16);
  const west = world.addTown("Westby", 4, 6, [world.index(4, 6), world.index(5, 6), world.index(3, 6)]);
  const east = world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  world.money = 5_000_000;
  world.goal = { deadlineDay: 9, startingFunds: 5_000_000, status, connected: [], endedAt: null, bankrupt: false };
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  if (passengerTrain) {
    const train = unwrap(world.addTrain(a.id, 2));
    unwrap(world.setTimetable(train.id, [{ stationId: a.id, dwell: 0, departures: [] }, { stationId: b.id, dwell: 0, departures: [] }]));
  }
  unwrap(world.layTrack(World.trackPath(2, 2, 37, 2)));
  const source = unwrap(world.placeStation(12, 2, "x", S));
  const goods = unwrap(world.placeStation(34, 2, "x", S));
  return { world, west, east, source, goods };
}

/** An accepted contract, unless `fields` says otherwise. */
function request(world: World, fields: Partial<TownRequest> & Pick<TownRequest, "kind" | "townId">): TownRequest {
  const r: TownRequest = {
    id: world.nextRequestId++,
    cargo: null,
    toTownId: null,
    amount: 0,
    progress: 0,
    reward: 100_000,
    accepted: true,
    dueAt: world.time + MINUTES_PER_DAY,
    ...fields,
  };
  world.requests.push(r);
  return r;
}

describe("town requests", () => {
  it("are made only once the goal is behind the company, one open at a time per town, a few at most", () => {
    // No train runs, so the goal stays in play.
    const playing = railway("playing", false).world;
    run(playing, 4 * MINUTES_PER_DAY);
    expect(playing.requests).toEqual([]);

    const { world } = railway("won");
    let offered = 0;
    for (let day = 0; day < 8; day++) {
      const before = world.nextRequestId;
      run(world, MINUTES_PER_DAY);
      offered += world.nextRequestId - before;
      expect(world.requests.length).toBeLessThanOrEqual(MAX_OPEN_REQUESTS);
      expect(new Set(world.requests.map((r) => r.townId)).size).toBe(world.requests.length);
      // Each is due on a midnight still to come, on offer and once accepted.
      for (const r of world.requests) expect(r.dueAt % MINUTES_PER_DAY).toBe(0);
      const offer = world.requests.find((r) => !r.accepted);
      if (offer) {
        unwrap(world.acceptRequest(offer.id));
        expect(offer.dueAt % MINUTES_PER_DAY).toBe(0);
      }
    }
    expect(offered).toBeGreaterThan(0);
  });

  it("count the cargo delivered to the town's freight stations and pay the bonus once met", () => {
    const { world, east, source, goods } = railway("won", false);
    source.stock = { ...emptyStock(), timber: 0, stone: 200 };
    const train = unwrap(world.addTrain(source.id, 3, "freight"));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: source.id, dwell: 1, departures: [], freight: "load" },
        { stationId: goods.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    const r = request(world, { kind: "deliver", townId: east.id, cargo: "stone", amount: 40, reward: 70_000 });
    run(world, 2 * 60);
    expect(world.requests).toEqual([]);
    expect(r.progress).toBe(40);
    expect(world.ledger.today.requests).toBe(70_000);
  });

  it("aren't helped by the other cargo", () => {
    const { world, east, source, goods } = railway("won", false);
    source.stock = { ...emptyStock(), timber: 200, stone: 0 };
    const train = unwrap(world.addTrain(source.id, 3, "freight"));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: source.id, dwell: 1, departures: [], freight: "load" },
        { stationId: goods.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    const r = request(world, { kind: "deliver", townId: east.id, cargo: "stone", amount: 40 });
    run(world, 2 * 60);
    expect(r.progress).toBe(0);
    expect(world.requests).toEqual([r]);
  });

  it("are met by a passenger line between the towns", () => {
    const { world, west, east } = railway("won");
    request(world, { kind: "link", townId: west.id, toTownId: east.id, reward: 250_000 });
    run(world, 60);
    expect(world.requests).toEqual([]);
    expect(world.ledger.today.requests).toBe(250_000);
  });

  it("count riders who board in the town", () => {
    const { world, west } = railway("won");
    const r = request(world, { kind: "riders", townId: west.id, amount: 1_000_000 });
    run(world, 6 * 60);
    expect(r.progress).toBeGreaterThan(0);
    expect(r.progress).toBeLessThanOrEqual(west.servedToday);
  });

  it("count nothing while on offer, and once accepted run to the end of a month a few months on", () => {
    const { world, west } = railway("won");
    const nextMidnight = (Math.floor(world.time / MINUTES_PER_DAY) + 1) * MINUTES_PER_DAY;
    const offer = request(world, { kind: "riders", townId: west.id, amount: 1_000_000, accepted: false, dueAt: nextMidnight });
    run(world, 3 * 60);
    expect(offer.progress).toBe(0);
    unwrap(world.acceptRequest(offer.id));
    expect(world.acceptRequest(offer.id).ok).toBe(false);
    expect(offer.dueAt).toBe((Math.floor(world.time / MINUTES_PER_DAY) + REQUEST_DAYS.riders) * MINUTES_PER_DAY);
    run(world, 3 * 60);
    expect(offer.progress).toBeGreaterThan(0);
  });

  it("missed once accepted cost the town some of its rating and a forfeit; offers left to lapse cost nothing", () => {
    const missed = railway("won");
    const control = railway("won");
    const lapsed = railway("won");
    for (const w of [missed, control, lapsed]) {
      run(w.world, 60);
      // Nothing else asked for, so the three stay alike.
      w.world.requests = [];
    }
    request(missed.world, { kind: "riders", townId: missed.west.id, amount: 1_000_000, reward: 100_000, dueAt: missed.world.time + 60 });
    request(lapsed.world, { kind: "riders", townId: lapsed.west.id, amount: 1_000_000, accepted: false, dueAt: lapsed.world.time + 60 });
    run(missed.world, 60);
    run(control.world, 60);
    run(lapsed.world, 60);
    expect(missed.world.requests).toEqual([]);
    expect(lapsed.world.requests).toEqual([]);
    const forfeit = Math.round(100_000 * CONTRACT_FORFEIT);
    expect(missed.world.ledger.today.requests).toBe(-forfeit);
    expect(missed.world.money).toBe(control.world.money! - forfeit);
    // The penalty, less what the hour's smoothing takes back towards the hour's score.
    expect(control.west.rating! - missed.west.rating!).toBeGreaterThan(REQUEST_RATING_PENALTY * 0.75);
    expect(lapsed.west.rating).toBe(control.west.rating);
    expect(lapsed.world.money).toBe(control.world.money);
  });

  it("are saved, and games saved before them load with none", () => {
    const { world, west, east } = railway("won");
    request(world, { kind: "deliver", townId: east.id, cargo: "timber", amount: 200, progress: 30 });
    request(world, { kind: "link", townId: west.id, toTownId: east.id });
    world.ledger.today.requests = 50_000;
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data));
    expect(loaded.requests).toEqual(world.requests);
    expect(loaded.nextRequestId).toBe(world.nextRequestId);
    expect(loaded.ledger.today.requests).toBe(50_000);

    delete data.requests;
    delete data.nextRequestId;
    delete data.ledger.today.requests;
    const old = unwrap(deserializeWorld(data));
    expect(old.requests).toEqual([]);
    expect(old.ledger.today.requests).toBe(0);

    data.requests = [{ ...world.requests[0], townId: 99 }];
    data.nextRequestId = 5;
    expect(deserializeWorld(data).ok).toBe(false);

    // Games saved before contracts: every request was under way.
    const { accepted: _, ...before } = world.requests[0]!;
    data.requests = [before];
    expect(unwrap(deserializeWorld(data)).requests[0]!.accepted).toBe(true);
  });
});
