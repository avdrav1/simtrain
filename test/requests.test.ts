import { describe, expect, it } from "vitest";
import { createCampaignLevel, createMission } from "../src/sim/campaign";
import { emptyStock } from "../src/sim/industry";
import { S } from "../src/sim/dir";
import {
  CONTRACT_FORFEIT,
  DECLINE_COOLDOWN_DAYS,
  LINK_BONUS,
  LINK_BONUS_PER_TILE,
  MAX_HAULS,
  PETITION_DAYS,
  REQUEST_DAYS,
  REQUEST_RATING_PENALTY,
  REQUEST_RATING_REWARD,
  SANDBOX_MAX_OFFERS,
  SANDBOX_MAX_OPEN,
  SANDBOX_OFFER_DAYS,
  SANDBOX_OFFER_GAP,
  type TownRequest,
  acceptRequest,
  haulCandidates,
  inBusiness,
  offerRequest,
  requestProgress,
  requestTerms,
  requestTitle,
  sandboxOffers,
  settleRequests,
} from "../src/sim/requests";
import { createRun } from "../src/sim/run";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { createScenario } from "../src/sim/scenario";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { type GoalStatus, World } from "../src/sim/world";
import before from "./fixtures/offers-before.json";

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
    factoryId: null,
    rate: 0,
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
      // A sandbox map, so the world's offers' cap.
      expect(world.requests.length).toBeLessThanOrEqual(SANDBOX_MAX_OPEN);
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

/** Midnights 1–12 on `world` with its goal won, accepting the offer on odd ones: what is open after each. */
function midnights(world: World): unknown[] {
  world.goal!.status = "won";
  const out: unknown[] = [];
  for (let d = 1; d <= 12; d++) {
    const at = d * MINUTES_PER_DAY;
    settleRequests(world, at);
    offerRequest(world, at);
    const offer = world.requests.find((r) => !r.accepted);
    if (offer && d % 2 === 1) acceptRequest(world, offer.id, at);
    // Only the fields contracts had before the world's offers.
    out.push(world.requests.map(({ factoryId: _f, rate: _r, ...r }) => r));
  }
  return out;
}

/** Westby, Midby and Eastby along a passenger line (y = 10), with a train calling where `stops` says. */
function threeTowns(stops: Array<"west" | "mid" | "east">) {
  const world = new World(40, 16);
  const west = world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  const mid = world.addTown("Midby", 19, 6, [world.index(19, 6)]);
  const east = world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  world.money = 5_000_000;
  world.goal = { deadlineDay: 9, startingFunds: 5_000_000, status: "won", connected: [], endedAt: null, bankrupt: false };
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const at = { west: unwrap(world.placeStation(4, 10, "x")), mid: unwrap(world.placeStation(19, 10, "x")), east: unwrap(world.placeStation(34, 10, "x")) };
  const train = unwrap(world.addTrain(at[stops[0]!].id, 2));
  unwrap(world.setTimetable(train.id, stops.map((s) => ({ stationId: at[s].id, dwell: 0, departures: [] }))));
  return { world, west, mid, east };
}

/** A sandbox map with its goal won and every town served, so every kind of offer can be made. */
function sandbox(seed: number): World {
  const world = createScenario(seed);
  world.goal!.status = "won";
  for (const town of world.towns) town.rating = 0.5;
  return world;
}

describe("the world's offers on a sandbox map", () => {
  it("come only on a sandbox map with the goal behind it", () => {
    expect(sandboxOffers(railway("won").world)).toBe(true);
    expect(sandboxOffers(railway("lost").world)).toBe(true);
    expect(sandboxOffers(railway("playing").world)).toBe(false);
    const campaign = railway("won").world;
    campaign.campaign = { level: 0 };
    expect(sandboxOffers(campaign)).toBe(false);
    const mission = railway("won").world;
    mission.mission = "steel";
    expect(sandboxOffers(mission)).toBe(false);
    const run = createRun(5);
    run.goal!.status = "won";
    expect(sandboxOffers(run)).toBe(false);
    // A showcase has no goal, only the year's targets.
    const showcase = createScenario(1);
    showcase.goal = null;
    expect(inBusiness(showcase)).toBe(showcase.yearTargets !== null);
    expect(sandboxOffers(showcase)).toBe(false);
  });

  it("leave campaign maps, missions and runs offered exactly what they were before", () => {
    const run = createRun(5);
    unwrap(run.pickCard(run.run!.offer![0]!));
    const now = { campaign: [0, 3].map((i) => midnights(createCampaignLevel(i))), run: midnights(run), mission: midnights(createMission("steel")) };
    expect(JSON.parse(JSON.stringify(now))).toEqual(before);
  });

  it("over ten years offer petitions, hauls, deliveries and riders, never a link, within their caps", () => {
    const kinds = new Set<string>();
    for (const seed of [1, 2]) {
      const world = sandbox(seed);
      let lastOffer: number | null = null;
      for (let d = 1; d <= 120; d++) {
        const at = d * MINUTES_PER_DAY;
        settleRequests(world, at);
        const offer = offerRequest(world, at);
        if (offer) {
          kinds.add(offer.kind);
          expect(offer.dueAt).toBe(at + SANDBOX_OFFER_DAYS * MINUTES_PER_DAY);
          if (lastOffer !== null) expect(d - lastOffer).toBeGreaterThanOrEqual(SANDBOX_OFFER_GAP);
          lastOffer = d;
        }
        expect(world.requests.length).toBeLessThanOrEqual(SANDBOX_MAX_OPEN);
        expect(world.requests.filter((r) => !r.accepted).length).toBeLessThanOrEqual(SANDBOX_MAX_OFFERS);
        expect(world.requests.filter((r) => r.kind === "haul").length).toBeLessThanOrEqual(MAX_HAULS);
        // Take up every offer, so the caps are tested full.
        for (const r of world.requests.filter((q) => !q.accepted)) acceptRequest(world, r.id, at);
        expect(world.requests.filter((r) => r.kind === "haul" && r.accepted).length).toBeLessThanOrEqual(MAX_HAULS);
      }
    }
    expect(kinds).toEqual(new Set(["petition", "haul", "deliver", "riders"]));
  });

  it("stand to the second midnight, then lapse at no cost", () => {
    const world = sandbox(1);
    let at = 0;
    let offer: TownRequest | null = null;
    for (let d = 1; !offer; d++) offer = offerRequest(world, (at = d * MINUTES_PER_DAY));
    const money = world.money;
    settleRequests(world, at + MINUTES_PER_DAY);
    expect(world.requests).toContain(offer);
    settleRequests(world, at + 2 * MINUTES_PER_DAY);
    expect(world.requests).not.toContain(offer);
    expect(world.money).toBe(money);
  });

  it("never offer a haul from a factory that closes that same midnight", () => {
    const game = () => {
      const world = sandbox(1);
      world.unlimitedMoney = true;
      return world;
    };
    // The first midnight a factory a haul could come from closes.
    const first = game();
    let at = 0;
    let shut: number | undefined;
    while (shut === undefined && at < 240 * MINUTES_PER_DAY) {
      const could = haulCandidates(first).map((c) => c.factoryId);
      at = (Math.floor(first.time / MINUTES_PER_DAY) + 1) * MINUTES_PER_DAY;
      first.step(at - first.time);
      shut = first.factories.find((f) => f.closed && could.includes(f.id))?.id;
    }
    expect(shut).toBeDefined();
    // The same game again, with that factory owed an offer and room for it as that midnight comes.
    const world = game();
    world.step(at - 1 - world.time);
    world.requests = [];
    world.offerLog = { [`owed:${shut}`]: at / MINUTES_PER_DAY - 1 };
    world.step(1);
    const factory = world.factories.find((f) => f.id === shut)!;
    expect(factory.closed).toBe(true);
    expect(world.requests.filter((r) => r.factoryId === shut)).toEqual([]);
    expect(world.news.filter((n) => n.at === world.time && n.text.startsWith(`✉ ${factory.name}`))).toEqual([]);
  });

  it("can be turned down at no cost, and that town asks nothing more for half a year", () => {
    const { world, west, east } = railway("won");
    const offer = request(world, { kind: "petition", townId: west.id, toTownId: east.id, accepted: false });
    const money = world.money;
    unwrap(world.declineRequest(offer.id));
    expect(world.requests).toEqual([]);
    expect(world.money).toBe(money);
    expect(world.declineRequest(offer.id).ok).toBe(false);
    const declined = Math.floor(world.time / MINUTES_PER_DAY);
    let asked: number | null = null;
    for (let d = declined + 1; d <= declined + 40 && asked === null; d++) {
      const at = d * MINUTES_PER_DAY;
      settleRequests(world, at);
      const r = offerRequest(world, at);
      if (r?.townId === west.id) asked = d;
      // Clear the others away, so there is always room.
      world.requests = world.requests.filter((q) => q.townId === west.id);
    }
    expect(asked).not.toBeNull();
    expect(asked! - declined).toBeGreaterThanOrEqual(DECLINE_COOLDOWN_DAYS);

    const taken = request(world, { kind: "petition", townId: east.id, toTownId: west.id });
    expect(world.declineRequest(taken.id).ok).toBe(false);
    expect(world.requests).toContain(taken);
  });

  it("a petition isn't met by a timetable alone, only by a passenger train calling at both", () => {
    const { world, west, east } = threeTowns(["west", "east"]);
    const control = threeTowns(["west", "east"]);
    // An hour in, so the towns have a rating to lift.
    run(world, 60);
    run(control.world, 60);
    const petition = request(world, { kind: "petition", townId: west.id, toTownId: east.id, reward: 230_000, dueAt: world.time + 6 * MINUTES_PER_DAY });
    expect(requestTitle(world, petition)).toBe("Westby: a line to Eastby");
    expect(requestProgress(world, petition)).toBe("Not run yet: a passenger train calling at both");
    // The timetable links the towns, but no train has run it yet.
    settleRequests(world, world.time + 60);
    expect(world.requests).toEqual([petition]);
    let hours = 0;
    while (world.requests.length > 0 && hours < 12) {
      run(world, 60);
      hours++;
    }
    run(control.world, hours * 60);
    expect(world.requests).toEqual([]);
    expect(world.ledger.today.requests).toBe(230_000);
    expect(world.news.some((n) => n.text === "✓ Westby and Eastby are linked: $230,000")).toBe(true);
    expect(west.rating! - control.west.rating!).toBeGreaterThan(REQUEST_RATING_REWARD * 0.75);
  });

  it("a petition is met by a line through a third town", () => {
    const { world, west, east } = threeTowns(["west", "mid", "east"]);
    request(world, { kind: "petition", townId: west.id, toTownId: east.id, reward: 230_000, dueAt: world.time + 6 * MINUTES_PER_DAY });
    run(world, 12 * 60);
    expect(world.requests).toEqual([]);
    expect(world.ledger.today.requests).toBe(230_000);
  });

  it("a petition isn't met by a train that can't reach the other town", () => {
    const world = new World(40, 16);
    const west = world.addTown("Westby", 4, 6, [world.index(4, 6)]);
    const east = world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
    world.money = 5_000_000;
    world.goal = { deadlineDay: 9, startingFunds: 5_000_000, status: "won", connected: [], endedAt: null, bankrupt: false };
    // Two pieces of track with a gap between them.
    unwrap(world.layTrack(World.trackPath(2, 10, 14, 10)));
    unwrap(world.layTrack(World.trackPath(26, 10, 36, 10)));
    const a = unwrap(world.placeStation(4, 10, "x"));
    const start = unwrap(world.placeStation(10, 10, "x"));
    const b = unwrap(world.placeStation(34, 10, "x"));
    expect(start.townId).toBe(null);
    const train = unwrap(world.addTrain(start.id, 2));
    unwrap(world.setTimetable(train.id, [{ stationId: a.id, dwell: 0, departures: [] }, { stationId: b.id, dwell: 0, departures: [] }]));
    const petition = request(world, { kind: "petition", townId: west.id, toTownId: east.id, reward: 230_000, dueAt: world.time + 6 * MINUTES_PER_DAY });
    run(world, 6 * 60);
    expect(train.status).toBe("noRoute");
    expect(petition.progress).toBe(0);
    expect(world.requests).toEqual([petition]);
    expect(world.ledger.today.requests).toBe(0);
  });

  it("a petition is never met by freight trains", () => {
    const { world, west, east, goods } = railway("won", false);
    const home = unwrap(world.placeStation(4, 2, "x", S));
    expect(home.townId).toBe(west.id);
    expect(goods.townId).toBe(east.id);
    home.stock = { ...emptyStock(), timber: 200 };
    const train = unwrap(world.addTrain(home.id, 3, "freight"));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: home.id, dwell: 1, departures: [], freight: "load" },
        { stationId: goods.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    const petition = request(world, { kind: "petition", townId: west.id, toTownId: east.id, dueAt: world.time + 6 * MINUTES_PER_DAY });
    run(world, 8 * 60);
    expect(train.stats.today.delivered).toBeGreaterThan(0);
    expect(world.requests).toEqual([petition]);
    expect(petition.progress).toBe(0);
  });

  it("a petition pays the link reward, runs six months, and lapses with no forfeit or loss of goodwill", () => {
    const { world, west, east } = railway("won", false);
    const control = railway("won", false);
    // What a sandbox map asks for a line between them: the link formula.
    let petition: TownRequest | null = null;
    for (let d = 1; !petition && d < 200; d++) {
      world.requests = [];
      const r = offerRequest(world, d * MINUTES_PER_DAY);
      if (r?.kind === "petition") petition = r;
    }
    const dist = Math.hypot(east.x - west.x, east.y - west.y);
    expect(petition!.reward).toBe(Math.round((LINK_BONUS + LINK_BONUS_PER_TILE * dist) / 10_000) * 10_000);
    world.requests = [];
    const offer = request(world, { kind: "petition", townId: west.id, toTownId: east.id, accepted: false, reward: 270_000 });
    expect(requestTerms(world, offer)).toBe("$270,000 when a train runs it · 6 months · no forfeit");
    const day = Math.floor(world.time / MINUTES_PER_DAY);
    unwrap(world.acceptRequest(offer.id));
    expect(offer.dueAt).toBe((day + PETITION_DAYS) * MINUTES_PER_DAY);
    expect(requestTerms(world, offer)).toMatch(/^\$270,000 by the end of /);
    offer.dueAt = world.time + 60;
    run(world, 60);
    run(control.world, 60);
    expect(world.requests).toEqual([]);
    expect(world.news.some((n) => n.text === "Westby's petition for a line to Eastby lapsed")).toBe(true);
    expect(world.ledger.today.requests).toBe(0);
    expect(world.money).toBe(control.world.money);
    expect(west.rating).toBe(control.west.rating);
  });
});
