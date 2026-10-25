import { describe, expect, it } from "vitest";
import { UPKEEP_PER_PLOT } from "../src/sim/economy";
import { MODELS } from "../src/sim/models";
import { DEFAULT_SCENARIO, buildReferenceNetwork, createScenario } from "../src/sim/scenario";
import type { Terrain } from "../src/sim/terrain";
import { type Train, createTrainAt, stepTrain } from "../src/sim/train";
import { HILL_SPEED, ROUTE_MARGIN, World } from "../src/sim/world";
import { formatMoney, formatShortMoney } from "../src/ui/format";
import { landDragTag, levelNote, trackTag, trainHillsText, worthLevel } from "../src/ui/tracktag";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** A `width`×5 map, all grass but `extra`, with track along row 2 from end to end. */
function strip(width: number, extra: Record<number, Terrain> = {}): World {
  const terrain = Array.from({ length: width * 5 }, (_, i): Terrain => (Math.floor(i / width) === 2 ? (extra[i % width] ?? "grass") : "grass"));
  const world = new World(width, 5, terrain);
  world.money = 50_000_000;
  unwrap(world.layTrack(World.trackPath(0, 2, width - 1, 2)));
  return world;
}

/** Hill on row 2 from column `from` to `to`. */
function hills(from: number, to: number): Record<number, Terrain> {
  const out: Record<number, Terrain> = {};
  for (let x = from; x <= to; x++) out[x] = "hill";
  return out;
}

/** A passenger train at a station centred on column `at`, heading east, bound for one centred on column `to`. */
function runner(world: World, at: number, to: number): Train {
  const a = unwrap(world.placeStation(at, 2, "x"));
  const b = unwrap(world.placeStation(to, 2, "x"));
  const train = unwrap(world.addTrain(a.id, 1));
  unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 0, departures: [] }, { stationId: a.id, dwell: 0, departures: [] }]));
  return train;
}

/** How far along row 2 the head of an eastbound train is, in tiles. */
const headX = (world: World, train: Train) => (train.path[0]!.tile % world.width) + train.progress;

describe("hills slow trains", () => {
  // The default start year is after the air brake.
  const speed = MODELS.american.speed * strip(4).speedFactor();

  it("to 75% over the hill, and at full speed on the flat either side", () => {
    // Stations at 1–3 and 16–18; the head starts at the east end of the first, 4.0 along.
    const hilly = strip(20, hills(6, 10));
    const train = runner(hilly, 2, 17);
    expect(train.status).toBe("running");
    expect(headX(hilly, train)).toBeCloseTo(4, 9);
    stepTrain(hilly, train, 2 / speed);
    expect(headX(hilly, train)).toBeCloseTo(6, 6);
    stepTrain(hilly, train, 5 / (speed * HILL_SPEED));
    expect(headX(hilly, train)).toBeCloseTo(11, 6);
    stepTrain(hilly, train, 2 / speed);
    expect(headX(hilly, train)).toBeCloseTo(13, 6);
    // All grass, the same run is quicker by what the five hill tiles cost.
    const flat = strip(20);
    const other = runner(flat, 2, 17);
    stepTrain(flat, other, 9 / speed);
    expect(headX(flat, other)).toBeCloseTo(13, 6);
    expect(2 / speed + 5 / (speed * HILL_SPEED) + 2 / speed - 9 / speed).toBeCloseTo((5 * (1 / HILL_SPEED - 1)) / speed, 9);
  });

  it("but not on platforms, bridges, tunnels, rock or marsh, nor the railway's trains", () => {
    const world = strip(20, { ...hills(1, 3), 5: "hill", 8: "rock", 9: "marsh", 10: "forest" });
    const station = unwrap(world.placeStation(2, 2, "x"));
    const train = unwrap(world.addTrain(station.id, 1));
    const at = (x: number) => world.index(x, 2);
    expect(world.gradeFactor(train, at(2))).toBe(1);
    expect(world.gradeFactor(train, at(5))).toBe(HILL_SPEED);
    for (const x of [8, 9, 10, 12]) expect(world.gradeFactor(train, at(x))).toBe(1);
    // Water and mountain are never slowed, whatever is laid there.
    (world.terrain as Terrain[])[at(14)] = "water";
    (world.terrain as Terrain[])[at(15)] = "mountain";
    expect(world.gradeFactor(train, at(14))).toBe(1);
    expect(world.gradeFactor(train, at(15))).toBe(1);
    train.railway = true;
    expect(world.gradeFactor(train, at(5))).toBe(1);
    // Freight climbs the same, loaded or empty.
    const freight = createTrainAt(99, 0, 2, "freight", [at(4), at(5)], 1, "american_freight");
    expect(world.gradeFactor(freight, at(5))).toBe(HILL_SPEED);
    freight.cargo = 40;
    freight.cargoKind = "coal";
    expect(world.gradeFactor(freight, at(5))).toBe(HILL_SPEED);
  });

  it("the same however the time is cut up, over a hill's edge and a reverse", () => {
    // Stations at 21–23 (the train, facing east) and 1–3; it turns back and runs west over the hill at 16–18.
    const make = () => {
      const world = strip(30, hills(16, 18));
      const a = unwrap(world.placeStation(22, 2, "x"));
      const b = unwrap(world.placeStation(2, 2, "x"));
      const train = unwrap(world.addTrain(a.id, 1));
      unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 0, departures: [] }, { stationId: a.id, dwell: 0, departures: [] }]));
      expect(train.route[0]).toBe("reverse");
      return { world, train };
    };
    const small = make();
    for (let i = 0; i < 100; i++) stepTrain(small.world, small.train, 0.1);
    const big = make();
    stepTrain(big.world, big.train, 10);
    expect(small.train.path[0]!.tile).toBe(big.train.path[0]!.tile);
    expect(small.train.progress).toBeCloseTo(big.train.progress, 6);
    // It got off the hill onto the flat beyond it.
    expect(big.train.path[0]!.tile % 30).toBeLessThan(16);
    expect(big.train.status).toBe("running");
  });

  it("by a delay that follows the day's speeds", () => {
    const world = strip(10);
    world.startYear = 1840;
    const expected = () => (6 * (1 / HILL_SPEED - 1)) / (MODELS.american.speed * world.speedFactor());
    expect(world.speedFactor()).toBe(1);
    expect(world.hillDelay(6, "american")).toBeCloseTo(expected(), 9);
    world.startYear = 1880;
    expect(world.speedFactor()).toBeGreaterThan(1);
    expect(world.hillDelay(6, "american")).toBeCloseTo(expected(), 9);
  });
});

describe("a track quote in parts", () => {
  it("adds up, counts the spans, tunnel and hills, and charges nothing to lay again", () => {
    // Bank, water 2–3, bank, hill, rock, marsh, woods, grass, mountain 10–11, bank.
    const extra: Record<number, Terrain> = { 2: "water", 3: "water", 5: "hill", 6: "rock", 7: "marsh", 8: "forest", 10: "mountain", 11: "mountain" };
    const terrain = Array.from({ length: 16 * 5 }, (_, i): Terrain => (Math.floor(i / 16) === 2 ? (extra[i % 16] ?? "grass") : "grass"));
    const world = new World(16, 5, terrain);
    world.money = 50_000_000;
    const path = World.trackPath(0, 2, 13, 2);
    const q = world.trackQuote(path);
    expect(q.cost).toBe(q.track + q.bridge + q.tunnel + q.hills + q.ground);
    expect(q.bridgeSpans).toBe(2);
    expect(q.tunnelTiles).toBe(2);
    expect(q.hillTiles).toBe(1);
    expect(q.newHillTiles).toBe(1);
    expect(q.hills).toBeGreaterThan(0);
    expect(q.ground).toBeGreaterThan(0);
    unwrap(world.layTrack(path));
    const again = world.trackQuote(path);
    expect(again.cost).toBe(0);
    expect(again.newHillTiles).toBe(0);
    expect(again.hillTiles).toBe(1);
  });
});

describe("level track", () => {
  /** A 30×12 map with a band of hill one tile thick down column 10, from the top to row `bottom`. */
  const band = (bottom: number) => {
    const terrain = Array.from({ length: 30 * 12 }, (_, i): Terrain => (i % 30 === 10 && Math.floor(i / 30) <= bottom ? "hill" : "grass"));
    const world = new World(30, 12, terrain);
    world.money = 50_000_000;
    return world;
  };

  it("goes round a hill where there is a way nearby, for more money", () => {
    // The band stops at row 8: going round below it is 4 tiles more than crossing on row 7.
    const world = band(8);
    expect(9 - 7).toBeLessThanOrEqual(ROUTE_MARGIN);
    const cheap = world.planTrack(5, 7, 15, 7)!;
    expect(world.trackQuote(cheap).hillTiles).toBe(1);
    const level = world.planTrack(5, 7, 15, 7, { level: true })!;
    expect(world.trackQuote(level).hillTiles).toBe(0);
    expect(level.length).toBe(cheap.length + 4);
    expect(world.trackQuote(level).cost).toBeGreaterThanOrEqual(world.trackQuote(cheap).cost);
  });

  it("still crosses the hill where there is no way round", () => {
    const world = band(11);
    const level = world.planTrack(5, 7, 15, 7, { level: true });
    expect(level).not.toBeNull();
    expect(world.trackQuote(level!).hillTiles).toBe(1);
  });

  it("weighs a crossing of the main line laid on a hill, not just the tiles either side", () => {
    // The main line runs down column 10, over hill to row 8 and on grass below.
    const world = band(8);
    unwrap(world.layTrack(World.trackPath(10, 0, 10, 11)));
    for (let y = 0; y < 12; y++) world.mainLine.add(world.index(10, y));
    const cheap = world.planTrack(5, 7, 15, 7)!;
    expect(world.trackQuote(cheap).hillTiles).toBe(1);
    const level = world.planTrack(5, 7, 15, 7, { level: true })!;
    expect(world.trackQuote(level).hillTiles).toBe(0);
    expect(level.length).toBe(cheap.length + 4);
  });
});

describe("a line's hills", () => {
  it("count each way, and come to minutes a round", () => {
    const world = strip(20, hills(8, 10));
    const train = runner(world, 3, 15);
    const { tiles, minutes } = world.lineHills(train);
    expect(tiles).toBe(6);
    expect(minutes).toBeCloseTo(world.hillDelay(6, train.model), 9);
    train.railway = true;
    expect(world.lineHills(train).tiles).toBe(0);
  });
});

describe("a plot's quote", () => {
  it("says what it will be worth and cost to keep", () => {
    const world = new World(40, 16);
    world.addTown("Westby", 4, 6, [world.index(4, 6), world.index(5, 6), world.index(3, 6)]);
    unwrap(world.layTrack(World.trackPath(2, 10, 12, 10)));
    unwrap(world.placeStation(4, 10, "x"));
    world.money = 5_000_000;
    const quote = world.plotQuote(4, 8)!;
    expect(quote.townName).toBe("Westby");
    const plot = unwrap(world.buyPlot(4, 8));
    expect(quote.price).toBe(plot.paid);
    expect(world.plotValue(plot)).toBe(quote.resale);
    expect(quote.upkeep).toBe(world.upkeepPrice(UPKEEP_PER_PLOT));
    expect(world.plotQuote(30, 2)).toBeNull();
  });
});

describe("short money", () => {
  it("rounds to thousands and millions", () => {
    expect(formatShortMoney(4000)).toBe("$4,000");
    expect(formatShortMoney(9999)).toBe("$9,999");
    expect(formatShortMoney(90_000)).toBe("$90k");
    expect(formatShortMoney(90_400)).toBe("$90k");
    expect(formatShortMoney(999_600)).toBe("$1M");
    expect(formatShortMoney(1_250_000)).toBe("$1.2M");
    expect(formatShortMoney(2_000_000)).toBe("$2M");
    expect(formatShortMoney(-90_000)).toBe("-$90k");
  });
});

describe("calibration", () => {
  it("hills add a few percent to the reference network's trips", () => {
    const shares: number[] = [];
    const slowdowns: number[] = [];
    for (const seed of [1, 2, 3, 4, 5]) {
      const world = createScenario(seed, DEFAULT_SCENARIO);
      world.money = 1e12;
      const { trainId } = unwrap(buildReferenceNetwork(world));
      const train = world.trains.find((t) => t.id === trainId)!;
      const { tiles, length } = world.lineHills(train);
      shares.push(tiles / length);
      // A trip's running time with the hills, over the same trip on the flat.
      slowdowns.push((length - tiles + tiles / HILL_SPEED) / length - 1);
    }
    const mean = slowdowns.reduce((a, b) => a + b, 0) / slowdowns.length;
    console.log(`hill share ${shares.map((s) => `${(s * 100).toFixed(1)}%`).join(", ")}; mean slowdown ${(mean * 100).toFixed(1)}%`);
    expect(mean).toBeGreaterThanOrEqual(0.03);
    expect(mean).toBeLessThanOrEqual(0.12);
  });
});

describe("the track price tag", () => {
  it("leads with the whole price, then the parts in short money, then upkeep and the hills", () => {
    const extra = hills(6, 9);
    const terrain = Array.from({ length: 20 * 5 }, (_, i): Terrain => (Math.floor(i / 20) === 2 ? (extra[i % 20] ?? "grass") : "grass"));
    const world = new World(20, 5, terrain);
    world.money = 50_000_000;
    const quote = world.trackQuote(World.trackPath(0, 2, 19, 2));
    const lines = trackTag(world, quote, "level way +$38k")!.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(formatMoney(quote.cost));
    expect(lines[1]).toBe(`hills ×4 ${formatShortMoney(quote.hills)} · track ${formatShortMoney(quote.track)}`);
    expect(lines[2]).toMatch(/^\+\$[\d,]+ a day to keep · 4 hills: \+\d+(\.5)? min each way · level way \+\$38k$/);
    expect(lines.join("")).not.toContain("▲");
    // Plain track is one figure and its upkeep; nothing where money doesn't count.
    const plain = new World(20, 5);
    plain.money = 50_000_000;
    expect(trackTag(plain, plain.trackQuote(World.trackPath(0, 2, 19, 2)))!.split("\n")).toHaveLength(2);
    plain.money = null;
    expect(trackTag(plain, plain.trackQuote(World.trackPath(0, 2, 19, 2)))).toBeNull();
  });

  it("prices the level way as what Level track would then cost more", () => {
    const terrain = Array.from({ length: 30 * 12 }, (_, i): Terrain => (i % 30 === 10 && Math.floor(i / 30) <= 8 ? "hill" : "grass"));
    const world = new World(30, 12, terrain);
    world.money = 50_000_000;
    const plans = { cheapest: world.planTrack(5, 7, 15, 7)!, level: world.planTrack(5, 7, 15, 7, { level: true }) };
    const more = world.trackQuote(plans.level!).cost - world.trackQuote(plans.cheapest).cost;
    expect(levelNote(world, plans, false, world.defaultRail())).toEqual({ extra: `level way +${formatShortMoney(more)}`, still: false });
    expect(levelNote(world, plans, true, world.defaultRail())).toEqual({ extra: "", still: false });
    // With no way round, Level track says the hill is still there.
    expect(levelNote(world, { cheapest: plans.cheapest, level: null }, true, world.defaultRail()).still).toBe(true);
  });
});

describe("hill under a platform", () => {
  it("is charged as ground, not as one of the hills, when track leaves the platform", () => {
    const terrain = Array.from({ length: 20 * 5 }, (_, i): Terrain => (Math.floor(i / 20) === 2 && i % 20 >= 1 && i % 20 <= 3 ? "hill" : "grass"));
    const world = new World(20, 5, terrain);
    world.money = 50_000_000;
    unwrap(world.layTrack(World.trackPath(0, 2, 3, 2)));
    unwrap(world.placeStation(2, 2, "x"));
    const quote = world.trackQuote(World.trackPath(3, 2, 10, 2));
    expect(quote.newHillTiles).toBe(0);
    expect(quote.hills).toBe(0);
    expect(quote.ground).toBeGreaterThan(0);
    expect(quote.cost).toBe(quote.track + quote.bridge + quote.tunnel + quote.hills + quote.ground);
    expect(trackTag(world, quote)).not.toContain("hills ×0");
  });
});

describe("the tag on a narrow screen", () => {
  it("leaves out the parts when the last line carries the hills", () => {
    const terrain = Array.from({ length: 20 * 5 }, (_, i): Terrain => (Math.floor(i / 20) === 2 && i % 20 >= 6 && i % 20 <= 9 ? "hill" : "grass"));
    const world = new World(20, 5, terrain);
    world.money = 50_000_000;
    const quote = world.trackQuote(World.trackPath(0, 2, 19, 2));
    const wide = trackTag(world, quote, "level way +$38k")!.split("\n");
    const narrow = trackTag(world, quote, "level way +$38k", false, true)!.split("\n");
    expect(wide).toHaveLength(3);
    expect(narrow).toEqual([wide[0], wide[2]]);
  });
});

describe("the level way offered", () => {
  const band = () => {
    const terrain = Array.from({ length: 30 * 12 }, (_, i): Terrain => (i % 30 === 10 && Math.floor(i / 30) <= 8 ? "hill" : "grass"));
    const world = new World(30, 12, terrain);
    world.money = 50_000_000;
    return world;
  };

  it("is the level route when it climbs fewer hills", () => {
    const world = band();
    const cheapest = world.planTrack(5, 7, 15, 7)!;
    const level = world.planTrack(5, 7, 15, 7, { level: true })!;
    expect(worthLevel(world, cheapest, level)).toBe(level);
  });

  it("is none when it is the same tiles, no better, or wasn't planned", () => {
    const world = band();
    const cheapest = world.planTrack(5, 7, 15, 7)!;
    expect(worthLevel(world, cheapest, cheapest.map(([x, y]) => [x, y] as [number, number]))).toBeNull();
    // A different way over just as many hills: up a row, across, and back down.
    const detour: Array<[number, number]> = [[5, 7], ...World.trackPath(5, 6, 15, 6), [15, 7]];
    expect(world.trackQuote(detour).hillTiles).toBe(world.trackQuote(cheapest).hillTiles);
    expect(worthLevel(world, cheapest, detour)).toBeNull();
    expect(worthLevel(world, cheapest, null)).toBeNull();
  });
});

describe("the land tag while buying", () => {
  it("says what another plot leaves, and turns pink once one can't be paid for", () => {
    const world = new World(20, 5);
    world.money = 100_000;
    const tag = landDragTag(world, 3, 60_000, 200, 20_000);
    expect(tag).toEqual({ label: `3 plots ${formatMoney(60_000)} · ${formatMoney(80_000)} left\n+${formatMoney(600)} a day to keep`, ok: true });
    world.money = 15_000;
    const short = landDragTag(world, 1, 20_000, 200, 20_000);
    expect(short.ok).toBe(false);
    expect(short.label).toBe(`1 plot ${formatMoney(20_000)} · only ${formatMoney(15_000)} left\n+${formatMoney(200)} a day to keep`);
    world.money = null;
    expect(landDragTag(world, 3, 60_000, 200, 20_000)).toEqual({ label: null, ok: true });
  });
});

describe("a train panel's hills", () => {
  it("names the line's hill tiles and at least a minute, and nothing for the railway's trains or a flat line", () => {
    const world = strip(20, hills(9, 9));
    const train = runner(world, 3, 15);
    expect(world.lineHills(train).minutes).toBeLessThan(1);
    expect(trainHillsText(world, train)).toBe("▲ 2 hill tiles on its line: about +1 min a round trip");
    train.railway = true;
    expect(trainHillsText(world, train)).toBe("");
    const flat = strip(20);
    expect(trainHillsText(flat, runner(flat, 3, 15))).toBe("");
  });
});
