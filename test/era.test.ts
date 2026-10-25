import { describe, expect, it } from "vitest";
import { cardMods } from "../src/sim/cards";
import { N, S, edgesOf } from "../src/sim/dir";
import { UPKEEP_PER_TRACK_TILE, emptyLedger, fare, freightPay } from "../src/sim/economy";
import {
  BEAT_MIN_GAP_DAYS,
  DATED_GRACE_DAYS,
  type EraBeat,
  FIRST_BEAT_DAYS,
  IRON_WORN_DAYS,
  PANIC_DAYS,
  PANIC_FARES,
  PANIC_FREIGHT,
  PANIC_GAP_DAYS,
  RETRENCH_RIDERS,
  RETRENCH_UPKEEP,
  TRADE_IN_DAYS,
  TRADE_IN_REFUND,
  WORN_IRON_EXTRA,
  activeBeats,
  beatChips,
  beatText,
  choiceOptions,
  relayCost,
  refreshEraMods,
  rollBeat,
  wornIron,
} from "../src/sim/era";
import { emptyStock } from "../src/sim/industry";
import { inBusiness } from "../src/sim/requests";
import { PANICS, steelRailPrice } from "../src/sim/history";
import type { ModelId } from "../src/sim/models";
import { createRun } from "../src/sim/run";
import { MINUTES_PER_DAY, YEAR_DAYS, dayOfDate } from "../src/sim/time";
import type { TrainKind } from "../src/sim/train";
import { type GoalStatus, IRON_RAIL_LIFE_DAYS, RAIL_TONNES, World } from "../src/sim/world";

const DAY = MINUTES_PER_DAY;

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  const until = world.time + minutes;
  while (world.time < until) world.step(0.25);
}

/** The midnight that begins game day `day` (from 1), with the clock set there: the era's roll alone. */
function midnight(world: World, day: number): EraBeat | null {
  const at = (day - 1) * DAY;
  world.time = at;
  return rollBeat(world, at);
}

/** Each midnight from day `from` to day `to`, the beats that came. */
function midnights(world: World, from: number, to: number): EraBeat[] {
  const out: EraBeat[] = [];
  for (let d = from; d <= to; d++) {
    const beat = midnight(world, d);
    if (beat) out.push(beat);
  }
  return out;
}

/**
 * A company already in business (the goal `status`) in `year`, with `trains` trains of `model`, each
 * standing at a station of its own on a line of `length` tiles laid in `rail`.
 */
function company(opts: { year?: number; trains?: number; kind?: TrainKind; model?: ModelId; status?: GoalStatus; rail?: "iron" | "steel"; length?: number } = {}) {
  const { year = 1873, trains = 3, kind = "passenger", status = "won", length = 10 } = opts;
  const world = new World(40, 6 + trains * 5);
  world.startYear = year;
  world.money = 5_000_000;
  world.goal = { deadlineDay: 9, startingFunds: 5_000_000, status, connected: [], endedAt: null, bankrupt: false };
  world.addTown("Westby", 30, 2, [world.index(30, 2)]);
  for (let i = 0; i < trains; i++) {
    const y = 4 + i * 5;
    unwrap(world.layTrack(World.trackPath(2, y, 2 + length, y), opts.rail ?? world.defaultRail()));
    const station = unwrap(world.placeStation(4, y, "x", kind === "freight" ? S : null));
    unwrap(world.addTrain(station.id, 2, kind, opts.model ?? world.defaultModel(kind)));
  }
  return world;
}

/** Fires a panic straight away, as the midnight roll would, for the effects alone. */
function startPanic(world: World, days = PANIC_DAYS): EraBeat {
  const beat: EraBeat = { id: world.nextBeatId++, kind: "panic", name: "The Panic of 1873", day: world.today(), until: world.time + days * DAY, choice: "ride", from: [], to: null, estimate: 0, target: null };
  world.era.beats.push(beat);
  refreshEraMods(world);
  return beat;
}

describe("era beats come", () => {
  it("only in business: not while the goal is played for, not in a run or the daily run, not without money", () => {
    const playing = company({ status: "playing" });
    expect(midnights(playing, 2, 40)).toEqual([]);
    const free = company();
    free.money = null;
    expect(midnights(free, 2, 40)).toEqual([]);
    for (const world of [createRun(5), createRun(9, { daily: "2026-10-07" })]) {
      world.goal!.status = "won";
      world.run!.offer = null;
      world.startYear = 1873;
      expect(midnights(world, 2, 40)).toEqual([]);
      expect(world.era.since).toBeNull();
    }
    // The same company in business gets the 1873 panic.
    const open = company();
    expect(midnights(open, 2, 9).map((b) => b.name)).toEqual(["The Panic of 1873"]);
  });

  it("never in a showcase, which is for watching, though one with money is in business", () => {
    // A showcase is the game with no goal, its year's targets set from the start.
    const showcase = company();
    showcase.goal = null;
    showcase.yearTargets = { year: 1873, netWorth: 6_000_000, riders: 1_000 };
    expect(inBusiness(showcase)).toBe(true);
    expect(midnights(showcase, 2, 40)).toEqual([]);
    expect(showcase.era.since).toBeNull();
  });

  it("not in the first days in business, one a midnight, none while a card waits, and none soon after another", () => {
    // In 1875, worn iron track and two old freight engines: steel rails and the Consolidation both due.
    const world = company({ year: 1875, trains: 2, kind: "freight", model: "american_freight", rail: "iron", length: 12 });
    for (const t of world.ironRails.keys()) world.ironRails.set(t, -20);
    expect(midnight(world, 2)).toBeNull();
    expect(world.era.since).toBe(2);
    expect(midnights(world, 3, 2 + FIRST_BEAT_DAYS - 1)).toEqual([]);
    const first = midnight(world, 2 + FIRST_BEAT_DAYS)!;
    expect(first.kind).toBe("rails");
    expect(world.era.beats).toHaveLength(1);
    expect(world.era.pending).toBe(first.id);
    // Waiting for a choice: nothing more; at the second midnight it takes its default.
    expect(midnight(world, first.day + 1)).toBeNull();
    expect(midnight(world, first.day + 2)).toBeNull();
    expect(first.choice).toBe("wait");
    expect(world.era.pending).toBeNull();
    expect(world.news.at(-1)?.text).toBe("Steel rails: chose Wait for cheaper steel for you.");
    expect(midnights(world, first.day + 3, first.day + BEAT_MIN_GAP_DAYS - 1)).toEqual([]);
    const next = midnight(world, first.day + BEAT_MIN_GAP_DAYS)!;
    expect(next.kind).toBe("loco");
  });

  it("the same for the same game", () => {
    const play = () => {
      const world = company({ year: 1875 });
      midnights(world, 2, 12 * YEAR_DAYS);
      return world.era.beats;
    };
    const beats = play();
    expect(beats.length).toBeGreaterThan(1);
    // Panics with no date of their own come too, by the map's roll.
    expect(beats.some((b) => b.kind === "panic" && b.name !== "The Panic of 1884")).toBe(true);
    expect(play()).toEqual(beats);
  });
});

describe("a panic", () => {
  it("comes on its month, for a company with trains and cash enough, and no other follows soon", () => {
    const world = company({ year: 1873 });
    const beats = midnights(world, 2, 9);
    expect(beats.map((b) => [b.name, b.day])).toEqual([["The Panic of 1873", dayOfDate(1873, [1873, 9])]]);
    expect(beatText(world, beats[0]!)[0]).toMatch(/^Jay Cooke & Company fails/);
    expect(world.mods().freight).toBe(PANIC_FREIGHT);
    expect(world.mods().fares).toBe(PANIC_FARES);
    unwrap(world.chooseBeat(beats[0]!.id, "ride"));
    expect(midnights(world, 10, 9 + PANIC_GAP_DAYS - 1).filter((b) => b.kind === "panic")).toEqual([]);
  });

  it("the real ones come on their month on every map: no panic by chance crowds them out or takes their name", () => {
    for (const year of [1835, 1856, 1875, 1890]) {
      for (let x = 0; x < 30; x++) {
        const world = company({ year });
        world.towns[0]!.x = x;
        midnights(world, 2, 13 * YEAR_DAYS);
        const panics = world.era.beats.filter((b) => b.kind === "panic");
        for (const [y, month, flavour] of PANICS.filter(([y]) => y > year + 1 / 12 && y < year + 13)) {
          const real = panics.find((b) => b.name === `The Panic of ${y}`);
          expect(real?.day, `${y} in a ${year} start, town at ${x}`).toBe(dayOfDate(year, [y, month]));
          expect(beatText(world, real!)[0]).toMatch(new RegExp(`^${flavour.replace(/[.&]/g, "\\$&")}`));
        }
        // A panic by chance never takes a real one's name.
        for (const b of panics) if (beatText(world, b)[0]!.startsWith("A bank failure")) expect(PANICS.map(([y]) => `The Panic of ${y}`)).not.toContain(b.name);
      }
    }
  });

  it("passes over a company with too few trains, and is dropped a few months on", () => {
    const world = company({ year: 1873, trains: 2 });
    expect(midnights(world, 2, 12)).toEqual([]);
    const later = midnights(world, 13, 13);
    // A panic now would be one with no date, not the dated one put off.
    for (const b of later) expect(beatText(world, b)[0]).toMatch(/^A bank failure/);
  });

  it("pays less for the same freight and fares, and ends on time with a toast", () => {
    const freight = (panic: boolean) => {
      const world = new World(40, 16);
      world.addTown("Westby", 4, 6, [world.index(4, 6)]);
      unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
      const drop = unwrap(world.placeStation(4, 10, "x", N));
      const pick = unwrap(world.placeStation(34, 10, "x", S));
      pick.stock = { ...emptyStock(), timber: 200 };
      world.money = 1_000_000;
      if (panic) startPanic(world);
      const train = unwrap(world.addTrain(pick.id, 1, "freight"));
      unwrap(
        world.setTimetable(train.id, [
          { stationId: pick.id, dwell: 1, departures: [], freight: "load" },
          { stationId: drop.id, dwell: 1, departures: [], freight: "unload" },
        ]),
      );
      for (let m = 0; train.stats.today.delivered === 0 && m < 6 * 60; m += 0.25) world.step(0.25);
      return { paid: world.ledger.today.freight, tonnes: train.stats.today.delivered };
    };
    const calm = freight(false);
    const hard = freight(true);
    expect(hard.tonnes).toBe(calm.tonnes);
    expect(calm.paid).toBe(calm.tonnes * freightPay(30, "timber"));
    expect(hard.paid).toBe(hard.tonnes * Math.round(freightPay(30, "timber") * PANIC_FREIGHT));

    const fares = (panic: boolean) => {
      const world = new World(40, 16);
      const west = world.addTown("Westby", 4, 6, [world.index(4, 6)]);
      const east = world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
      world.money = 1_000_000;
      unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
      const a = unwrap(world.placeStation(4, 10, "x"));
      const b = unwrap(world.placeStation(34, 10, "x"));
      if (panic) startPanic(world);
      a.waiting.push({ count: 30, since: world.time, to: east.id, via: null });
      const train = unwrap(world.addTrain(a.id, 1));
      unwrap(world.setTimetable(train.id, [{ stationId: a.id, dwell: 0, departures: [] }, { stationId: b.id, dwell: 0, departures: [] }]));
      for (let m = 0; world.ledger.today.fares === 0 && m < 6 * 60; m += 0.25) world.step(0.25);
      void west;
      return world.ledger.today.fares;
    };
    expect(fares(true)).toBe(30 * Math.round(fare(30) * PANIC_FARES));
    expect(fares(false)).toBe(30 * fare(30));

    const world = company();
    const beat = midnights(world, 2, 9)[0]!;
    unwrap(world.chooseBeat(beat.id, "ride"));
    world.time = beat.until! - 1;
    run(world, 0.5);
    expect(world.mods().freight).toBe(PANIC_FREIGHT);
    run(world, 1);
    expect(world.mods().freight).toBe(1);
    expect(world.news.map((n) => n.text)).toContain("The panic is over: freight and fares are back to normal.");
    expect(activeBeats(world)).toEqual([]);
  });

  it("cut back: upkeep and riders lower for the rest of it", () => {
    const upkeep = (choice: "ride" | "cut") => {
      const world = company();
      const beat = midnights(world, 2, 9)[0]!;
      unwrap(world.chooseBeat(beat.id, choice));
      world.time = 9 * DAY - 0.25;
      world.step(0.25);
      return { charged: world.ledger.yesterday.upkeep, riders: world.mods().riders };
    };
    const ride = upkeep("ride");
    const cut = upkeep("cut");
    expect(ride.riders).toBe(1);
    expect(cut.riders).toBe(RETRENCH_RIDERS);
    expect(Math.abs(cut.charged - ride.charged * RETRENCH_UPKEEP)).toBeLessThanOrEqual(1);
  });

  it("the card says cut back spares commuters, so the fares it costs are at most its estimate", () => {
    const world = company();
    const beat = midnights(world, 2, 9)[0]!;
    world.ledger.yesterday.fares = 10_000;
    const cut = choiceOptions(world, beat).find((o) => o.choice === "cut")!;
    expect(cut.effect).toContain("not counting commuters");
    expect(cut.effect).toContain(`up to $${(10_000 * PANIC_FARES * (1 - RETRENCH_RIDERS)).toLocaleString("en-US")} fewer fares`);
  });

  it("cut back saves on all six months' upkeep, the last included, and not after", () => {
    const charges = (choice: "ride" | "cut") => {
      const world = company();
      const beat = midnights(world, 2, 9)[0]!;
      unwrap(world.chooseBeat(beat.id, choice));
      const out: number[] = [];
      for (let d = 10; d <= 10 + PANIC_DAYS; d++) {
        world.time = (d - 1) * DAY - 0.25;
        world.step(0.25);
        out.push(world.ledger.yesterday.upkeep);
      }
      return out;
    };
    const ride = charges("ride");
    const cut = charges("cut");
    const shares = cut.map((c, i) => Math.round((c / ride[i]!) * 100) / 100);
    expect(shares).toEqual([...Array(PANIC_DAYS).fill(RETRENCH_UPKEEP), 1]);
  });

  it("cut back saves on upkeep only, not on relaying iron in steel", () => {
    const world = company({ year: 1875, rail: "iron" });
    const cost = relayCost(world);
    expect(cost).toBeGreaterThan(0);
    startPanic(world).choice = "cut";
    refreshEraMods(world);
    expect(world.mods().upkeep).toBe(RETRENCH_UPKEEP);
    expect(relayCost(world)).toBe(cost);
  });

  it("only says the net worth target drops when it does", () => {
    const world = company();
    world.setYearTargets();
    const target = world.yearTargets!.netWorth;
    midnights(world, 2, 8);
    // About $1,000 a day less: too little to move a target counted in tens of thousands.
    world.ledger.yesterday = { ...emptyLedger(), freight: 2_000, fares: 1_000 };
    const beat = midnight(world, 9)!;
    expect(beat.estimate).toBe(1_000);
    expect(world.yearTargets!.netWorth).toBe(target);
    expect(beat.target).toBeNull();
    expect(beatText(world, beat).join(" ")).not.toMatch(/target drops/);
  });

  it("lowers this year's net worth target by what it should cost, never below where the year began", () => {
    const world = company();
    world.setYearTargets();
    world.history.push({ day: 0, money: 0, netWorth: 4_000_000, profit: 0, riders: 0, tonnes: 0, population: {}, lines: {} });
    world.yearTargets!.netWorth = 9_000_000;
    midnights(world, 2, 8);
    world.ledger.yesterday = { ...emptyLedger(), freight: 50_000, fares: 20_000 };
    const beat = midnight(world, 9)!;
    // 40% of the freight and 15% of the fares, for the four months of it left in 1873.
    expect(beat.estimate).toBe(23_000);
    expect(world.yearTargets!.netWorth).toBe(Math.round((9_000_000 - 4 * 23_000) / 10_000) * 10_000);
    expect(beatText(world, beat).at(-1)).toBe(`This year's net worth target drops to $${world.yearTargets!.netWorth.toLocaleString("en-US")}.`);

    const deep = company();
    deep.setYearTargets();
    deep.history.push({ day: 0, money: 0, netWorth: 4_990_000, profit: 0, riders: 0, tonnes: 0, population: {}, lines: {} });
    const target = deep.yearTargets!.netWorth;
    midnights(deep, 2, 8);
    deep.ledger.yesterday = { ...emptyLedger(), freight: 5_000_000 };
    midnight(deep, 9);
    expect(deep.yearTargets!.netWorth).toBe(Math.min(target, 4_990_000));
  });

  it("takes its default, riding it out, if left, and says so", () => {
    const world = company();
    const beat = midnights(world, 2, 9)[0]!;
    expect(world.era.pending).toBe(beat.id);
    midnights(world, 10, 11);
    expect(beat.choice).toBe("ride");
    expect(world.era.pending).toBeNull();
    expect(world.news.at(-1)?.text).toBe("The Panic of 1873: chose Ride it out for you.");
    expect(world.mods().upkeep).toBe(1);
  });

  it("changes nothing inside a run", () => {
    const world = createRun(5);
    startPanic(world);
    expect(world.mods()).toEqual(cardMods(world.run!.cards, world.run!.heat));
  });
});

describe("a new engine", () => {
  const offerIn = (year: number, model: ModelId, trains: number, kind: TrainKind = "freight") => {
    const world = company({ year, trains, kind, model });
    return { world, beats: midnights(world, 2, 30).filter((b) => b.kind === "loco") };
  };

  it("is offered when it outclasses two or more of the player's trains, once", () => {
    const { world, beats } = offerIn(1875, "american_freight", 2);
    expect(beats).toHaveLength(1);
    expect(beats[0]).toMatchObject({ name: "The 2-8-0 Consolidation", from: ["american_freight"], to: "consolidation" });
    expect(world.era.offeredModels).toEqual(["consolidation"]);
    expect(offerIn(1875, "american_freight", 1).beats).toEqual([]);
    // On sale more than twelve years: not new.
    expect(offerIn(1880, "american_freight", 2).beats).toEqual([]);
    // The Atlantic hauls less than a Ten-Wheeler.
    expect(offerIn(1894, "ten_wheeler", 2, "passenger").beats).toEqual([]);
    expect(offerIn(1894, "american", 2, "passenger").beats.map((b) => b.to)).toEqual(["atlantic"]);
  });

  it("opens a trade-in offer at three-quarters of the old engine's price, for its model only, while it lasts", () => {
    const world = company({ year: 1875, trains: 2, kind: "freight", model: "american_freight" });
    const worth = world.netWorth();
    const beat = midnights(world, 2, 5).find((b) => b.kind === "loco")!;
    expect(world.netWorth()).toBe(worth);
    const train = world.trains.find((t) => !t.railway)!;
    const usual = (to: ModelId) => world.trainPrice(2, to) - world.trainResale(2, "american_freight");
    expect(unwrap(world.modelChangeCost(train.id, "consolidation"))).toBe(usual("consolidation"));
    unwrap(world.chooseBeat(beat.id, "tradeIn"));
    expect(beat.until).toBe(world.time + TRADE_IN_DAYS * DAY);
    const deal = world.trainPrice(2, "consolidation") - Math.floor(world.trainPrice(2, "american_freight") * TRADE_IN_REFUND);
    expect(unwrap(world.modelChangeCost(train.id, "consolidation"))).toBe(deal);
    expect(unwrap(world.modelChangeCost(train.id, "mogul"))).toBe(usual("mogul"));
    expect(world.netWorth()).toBe(worth);
    world.time = beat.until!;
    expect(unwrap(world.modelChangeCost(train.id, "consolidation"))).toBe(usual("consolidation"));
  });

  it("trade in all changes the trains standing at platforms, until the money runs out", () => {
    const world = company({ year: 1875, trains: 3, kind: "freight", model: "american_freight" });
    const beat = midnights(world, 2, 5).find((b) => b.kind === "loco")!;
    unwrap(world.chooseBeat(beat.id, "tradeIn"));
    const [a, b, c] = world.trains.filter((t) => !t.railway);
    b!.status = "running";
    const one = unwrap(world.modelChangeCost(a!.id, "consolidation"));
    world.money = one + 10;
    expect(unwrap(world.tradeInAll(beat.id))).toEqual({ changed: 1, cost: one });
    expect([a!.model, b!.model, c!.model]).toEqual(["consolidation", "american_freight", "american_freight"]);
    expect(world.tradeInAll(beat.id).ok).toBe(false);
    world.money = 5_000_000;
    expect(unwrap(world.tradeInAll(beat.id)).changed).toBe(1);
    expect(c!.model).toBe("consolidation");
    expect(b!.model).toBe("american_freight");
  });

  it("is announced once, by its card, on the month it goes on sale", () => {
    // Camels: the Mogul is too little better, the Consolidation enough.
    const world = company({ year: 1866, trains: 2, kind: "freight", model: "camel" });
    while (world.time < 7 * DAY) world.step(60);
    const beat = world.era.beats.find((b) => b.kind === "loco");
    expect(beat?.to).toBe("consolidation");
    expect(beat?.day).toBe(7);
    expect(world.news.filter((n) => n.text.startsWith("The 2-8-0 Consolidation is on sale"))).toEqual([]);
    // Without the card, the news says it.
    const alone = company({ year: 1866, trains: 1, kind: "freight", model: "camel" });
    while (alone.time < 7 * DAY) alone.step(60);
    expect(alone.news.filter((n) => n.text.startsWith("The 2-8-0 Consolidation is on sale"))).toHaveLength(1);
  });

  it("takes its default, the trade-in offer, if left", () => {
    const world = company({ year: 1875, trains: 2, kind: "freight", model: "american_freight" });
    const beat = midnights(world, 2, 5).find((b) => b.kind === "loco")!;
    midnights(world, beat.day + 1, beat.day + 2);
    expect(beat.choice).toBe("tradeIn");
    expect(beat.until).toBe(world.time + TRADE_IN_DAYS * DAY);
  });
});

describe("steel rails", () => {
  /** A company in `year` with iron track: two lines of 13 tiles each. */
  const ironCompany = (year: number) => company({ year, trains: 2, kind: "freight", model: "american_freight", rail: "iron", length: 12 });

  it("wear nothing before steel rails are made, whatever the iron's age", () => {
    const world = ironCompany(1860);
    world.era.railsAt = 1;
    for (const t of world.ironRails.keys()) world.ironRails.set(t, -100);
    world.time = (dayOfDate(1860, [1866, 12]) - 1) * DAY;
    expect(wornIron(world)).toEqual([]);
    world.time += DAY;
    expect(wornIron(world).length).toBe(world.ironRails.size);
  });

  it("come once, when the iron starts to wear, and only then does worn iron cost more to keep", () => {
    const world = ironCompany(1870);
    const tiles = [...world.ironRails.keys()];
    expect(tiles.length).toBeGreaterThanOrEqual(10);
    // One tile laid long ago, the rest new.
    world.ironRails.set(tiles[0]!, 5 - IRON_WORN_DAYS);
    const before = world.upkeepDue((5 - 1) * DAY).track;
    const beats = midnights(world, 2, 5);
    expect(beats.map((b) => b.kind)).toEqual(["rails"]);
    expect(world.era.railsAt).toBe(5);
    expect(wornIron(world)).toEqual([tiles[0]]);
    expect(world.wornCount).toBe(1);
    expect(world.upkeepDue().track).toBe(before + WORN_IRON_EXTRA * UPKEEP_PER_TRACK_TILE);
    expect(choiceOptions(world, beats[0]!).map((o) => o.choice)).toEqual(["relay", "wait"]);
    unwrap(world.chooseBeat(beats[0]!.id, "wait"));
    expect(midnights(world, 6, 40).filter((b) => b.kind === "rails")).toEqual([]);
  });

  it("come only once some iron is worn, so the card's numbers are never nothing", () => {
    const world = ironCompany(1870);
    const laid = Math.max(...world.ironRails.values());
    const beat = midnights(world, 2, laid + IRON_WORN_DAYS + 5).find((b) => b.kind === "rails")!;
    expect(beat.day).toBe(laid + IRON_WORN_DAYS);
    expect(wornIron(world).length).toBeGreaterThan(0);
    const words = [...beatText(world, beat), ...beatChips(world, beat).map((c) => c.text), ...choiceOptions(world, beat).map((o) => o.effect)].join(" ");
    expect(words).not.toMatch(/\b0 of your|\$0 a day|^0 worn/);
  });

  it("never take a real panic's month or its grace days, on any map", () => {
    // Iron laid on day 1 wears in the months before 1873 and 1884: the card must make way for the panic.
    for (const [year, y] of [
      [1870, 1873],
      [1882, 1884],
    ] as const) {
      const [, month] = PANICS.find(([py]) => py === y)!;
      const from = dayOfDate(year, [y, month]);
      for (let x = 0; x < 30; x++) {
        const world = company({ year, trains: 3, kind: "freight", model: "american_freight", rail: "iron", length: 12 });
        world.towns[0]!.x = x;
        midnights(world, 2, from + DATED_GRACE_DAYS);
        const real = world.era.beats.find((b) => b.name === `The Panic of ${y}`);
        expect(real?.day, `${y} in a ${year} start, town at ${x}: ${world.era.beats.map((b) => `${b.name}@${b.day}`).join(", ")}`).toBe(from);
      }
    }
  });

  it("relay now: every iron tile on land in steel at this year's price, as upkeep; bridges stay iron", () => {
    const terrain = Array.from({ length: 40 * 16 }, () => "grass" as const) as Array<"grass" | "water">;
    terrain[6 * 40 + 20] = "water";
    const world = new World(40, 16, terrain);
    world.startYear = 1870;
    world.money = 5_000_000;
    unwrap(world.layTrack(World.trackPath(2, 6, 30, 6), "iron"));
    const bridge = 6 * 40 + 20;
    expect(world.ironRails.has(bridge)).toBe(true);
    const land = [...world.ironRails.keys()].filter((t) => t !== bridge);
    const tonnes = land.reduce((sum, t) => sum + (RAIL_TONNES * edgesOf(world.track[t]!).length) / 2, 0);
    const cost = Math.round(tonnes * steelRailPrice(1870) * world.mods().upkeep);
    const money = world.money;
    expect(unwrap(world.relayIronNow())).toBe(cost);
    expect(world.money).toBe(money - cost);
    expect(world.ledger.today.upkeep).toBe(cost);
    expect([...world.ironRails.keys()]).toEqual([bridge]);
    // It can't be undone, nor can the track laid before it, which would bring the old iron back.
    expect(world.nextUndo()).toBeNull();
    expect(world.relayIronNow().ok).toBe(false);
  });

  it("relay now is refused without the money, and the card says so", () => {
    const world = ironCompany(1870);
    for (const t of world.ironRails.keys()) world.ironRails.set(t, -30);
    const beat = midnights(world, 2, 5)[0]!;
    world.money = 100;
    expect(world.relayIronNow().ok).toBe(false);
    expect(choiceOptions(world, beat)[0]!.disabled).toMatch(/^Not enough money: \$/);
    expect(world.chooseBeat(beat.id, "relay").ok).toBe(false);
    expect(world.era.pending).toBe(beat.id);
  });

  it("still wear out and are relaid at midnight on their own", () => {
    const world = ironCompany(1870);
    const day = world.today();
    for (const t of world.ironRails.keys()) world.ironRails.set(t, day + 1 - IRON_RAIL_LIFE_DAYS);
    world.time = DAY - 0.25;
    world.step(0.25);
    expect(world.ironRails.size).toBe(0);
  });
});
