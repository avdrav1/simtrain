import { describe, expect, it } from "vitest";
import { emptyStock } from "../src/sim/industry";
import { E, N, S } from "../src/sim/dir";
import { freshEra, refreshEraMods } from "../src/sim/era";
import { SAVE_VERSION, deserializeWorld, serializeWorld } from "../src/sim/save";
import { RIVAL_TRAIN_ID_BASE, type Rival, buildRivalLayer, newRival, rivalTick } from "../src/sim/rival";
import { DEFAULT_SCENARIO, buildFirstLine, createScenario } from "../src/sim/scenario";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { generateTerrain } from "../src/sim/terrain";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/**
 * A busy little network on a goal map: two towns, a quarry, a line with two spurs, three passenger
 * stations, two freight stations on the line, a freight station off it serving Westby with materials
 * waiting, an exit off the south edge on a stretch of railway main line, and four trains
 * mid-journey, so a save carries money, goal progress, each train's last town, materials in yards
 * and aboard a freight train, a town growing, and the railway's own train off the map.
 */
function busyWorld(): World {
  const world = new World(30, 20);
  world.addTown("Westby", 2, 6, [world.index(2, 6), world.index(3, 6)]);
  world.addTown("Eastby", 27, 6, [world.index(27, 6)]);
  world.money = 5_000_000;
  world.goal = { deadlineDay: 3, startingFunds: 5_000_000, status: "playing", connected: [], endedAt: null, bankrupt: false };
  world.addFactory("quarry", "Southby Quarry", 20, 13);
  unwrap(world.layTrack(World.trackPath(1, 10, 28, 10)));
  unwrap(world.layTrack(World.trackPath(14, 10, 14, 4)));
  unwrap(world.layTrack(World.trackPath(5, 10, 5, 17)));
  const south = unwrap(world.placeExit(5, 18, S, "South line"));
  const west = unwrap(world.placeStation(2, 10, "x"));
  const east = unwrap(world.placeStation(27, 10, "x"));
  const north = unwrap(world.placeStation(14, 3, "y"));
  const yard = unwrap(world.placeStation(21, 10, "x", N));
  yard.stock = { ...emptyStock(), timber: 35, stone: 0 };
  const mill = unwrap(world.placeStation(9, 10, "x", N));
  const westYard = unwrap(world.placeStation(4, 3, "x", N));
  westYard.stock = { ...emptyStock(), timber: 0, stone: 40 };
  const a = unwrap(world.addTrain(west.id, 2));
  const b = unwrap(world.addTrain(north.id, 3));
  unwrap(
    world.setTimetable(a.id, [
      { stationId: east.id, dwell: 2, departures: [] },
      { stationId: west.id, dwell: 1, departures: [7 * 60, 9 * 60] },
    ]),
  );
  unwrap(
    world.setTimetable(b.id, [
      { stationId: east.id, dwell: 3, departures: [] },
      { stationId: north.id, dwell: 3, departures: [] },
    ]),
  );
  const freight = unwrap(world.addTrain(yard.id, 2, "freight"));
  unwrap(
    world.setTimetable(freight.id, [
      { stationId: yard.id, dwell: 30, departures: [], freight: "load" },
      { stationId: mill.id, dwell: 2, departures: [], freight: "unload" },
    ]),
  );
  // The main line runs down column 5 from just below the junction on row 10 to the exit.
  for (let y = 11; y < 20; y++) world.mainLine.add(world.index(5, y));
  const depot = unwrap(world.placeStation(5, 14, "y", E, true));
  const railway = unwrap(
    world.addRailwayTrain(south.id, 1, "Main Line", [
      { stationId: south.id, dwell: 0, departures: [] },
      { stationId: depot.id, dwell: 2, departures: [], freight: "unload" },
    ]),
  );
  expect(railway.status).toBe("away");
  world.renameStation(north.id, "Hilltop");
  return world;
}

function reload(world: World): World {
  return unwrap(deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world)))));
}

describe("save and load", () => {
  it("a loaded game carries on exactly as the original would have", () => {
    const original = busyWorld();
    run(original, 37.25);
    const restored = reload(original);
    run(original, 600);
    run(restored, 600);
    expect(serializeWorld(restored)).toEqual(serializeWorld(original));
  });

  it("keeps handing out fresh ids after loading", () => {
    const original = busyWorld();
    const removed = original.trains[0]!.id;
    unwrap(original.removeTrain(removed));
    const restored = reload(original);
    const station = [...restored.stations.values()].find((s) => s.kind === "passenger")!;
    const train = unwrap(restored.addTrain(station.id, 1));
    expect(train.id).not.toBe(removed);
    expect(new Set(restored.trains.map((t) => t.id)).size).toBe(restored.trains.length);
  });

  it("keeps what each line has made towards its train, and what each yard has built", () => {
    const original = busyWorld();
    run(original, 60);
    const train = original.trains.find((t) => !t.railway)!;
    train.life = { earned: 120_000, running: 40_000, invested: 70_000, paidAt: 55 };
    const yard = [...original.stations.values()].find((s) => s.kind === "freight" && s.townId !== null)!;
    yard.fed = { today: 2, total: 9 };
    const restored = reload(original);
    expect(restored.trains.find((t) => t.id === train.id)!.life).toEqual(train.life);
    expect(restored.trains.find((t) => t.railway)!.life).toBeNull();
    expect(restored.stations.get(yard.id)!.fed).toEqual({ today: 2, total: 9 });
  });

  it("loads games saved before lines paid for their trains: trains not tracked, yards with nothing built", () => {
    const data = JSON.parse(JSON.stringify(serializeWorld(busyWorld())));
    for (const t of data.trains) delete t.life;
    for (const s of data.stations) delete s.fed;
    const loaded = unwrap(deserializeWorld(data));
    expect(loaded.trains.every((t) => t.life === null)).toBe(true);
    expect([...loaded.stations.values()].every((s) => s.fed.today === 0 && s.fed.total === 0)).toBe(true);
  });

  it("round-trips generated terrain", () => {
    const world = new World(40, 40, generateTerrain(40, 40, 7));
    expect(reload(world).terrain).toEqual(world.terrain);
  });
});

describe("engines in saves", () => {
  it("keep their numbers, names and miles", () => {
    const original = busyWorld();
    run(original, 90);
    const restored = reload(original);
    expect(restored.trains.map((t) => t.engine)).toEqual(original.trains.map((t) => t.engine));
    expect(restored.trains.every((t) => t.engine.miles >= 0 && t.engine.no > 0 && t.engine.name !== "")).toBe(true);
    expect(original.trains.some((t) => t.engine.miles > 0)).toBe(true);
    expect(restored.nextEngineNo).toBe(original.nextEngineNo);
  });

  it("are given to trains in games saved before them, from 0 miles", () => {
    const original = busyWorld();
    run(original, 90);
    const data = JSON.parse(JSON.stringify(serializeWorld(original)));
    delete data.nextEngineNo;
    for (const t of data.trains) delete t.engine;
    const restored = unwrap(deserializeWorld(data));
    for (const t of restored.trains) {
      expect(t.engine.no).toBe(t.id);
      expect(t.engine.miles).toBe(0);
      expect(t.engine.since).toBe(t.builtAt);
      expect(t.engine.home).toBe(t.lastTownId);
      expect(t.engine.name).not.toBe("");
    }
    expect(restored.nextEngineNo).toBe(restored.nextTrainId);
    // Named the same way every time the save is opened.
    expect(unwrap(deserializeWorld(data)).trains.map((t) => t.engine.name)).toEqual(restored.trains.map((t) => t.engine.name));
  });

  // Engine bookkeeping must never change how a game plays out: runs, daily scores and the campaign's reference plays depend on it.
  it("change nothing else in a game, whatever their miles", () => {
    const plain = busyWorld();
    const veteran = busyWorld();
    for (const t of veteran.trains) t.engine.miles = 1_000_000;
    run(plain, 600);
    run(veteran, 600);
    const strip = (w: World) => {
      const data = serializeWorld(w);
      return { ...data, milestones: null, news: undefined, trains: data.trains.map(({ engine: _, ...t }) => t) };
    };
    expect(strip(veteran)).toEqual(strip(plain));
  });

  it("are put right, not refused, when two share a number", () => {
    const data = JSON.parse(JSON.stringify(serializeWorld(busyWorld())));
    for (const t of data.trains) t.engine.no = 3;
    const restored = unwrap(deserializeWorld(data));
    const numbers = restored.trains.map((t) => t.engine.no);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(restored.nextEngineNo).toBeGreaterThan(Math.max(...numbers));
  });

  it("never give a repeated number to one already retired", () => {
    const data = JSON.parse(JSON.stringify(serializeWorld(busyWorld())));
    expect(data.trains.length).toBeGreaterThanOrEqual(2);
    const live: number[] = data.trains.map((t: { engine: { no: number } }) => t.engine.no);
    // Engines numbered above every live one have been sold or replaced since.
    const issued = Math.max(...live) + 5;
    data.nextEngineNo = issued;
    data.trains[1].engine.no = data.trains[0].engine.no;
    const restored = unwrap(deserializeWorld(data));
    const numbers = restored.trains.map((t) => t.engine.no);
    expect(new Set(numbers).size).toBe(numbers.length);
    const pair = restored.trains.filter((t) => t.id === data.trains[0].id || t.id === data.trains[1].id);
    const renumbered = pair.find((t) => t.engine.no !== data.trains[0].engine.no)!;
    expect(renumbered.engine.no).toBeGreaterThanOrEqual(issued);
    expect(restored.nextEngineNo).toBe(renumbered.engine.no + 1);
  });
});

describe("refusing bad saves", () => {
  const good = () => serializeWorld(busyWorld());

  it("rejects files that are not saves", () => {
    expect(deserializeWorld({ hello: "world" }).ok).toBe(false);
    expect(deserializeWorld(undefined).ok).toBe(false);
  });

  it("names the version when it cannot read it", () => {
    const result = deserializeWorld({ ...good(), version: SAVE_VERSION + 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain(`version ${SAVE_VERSION + 1}`);
  });

  it("rejects track that does not join up with its neighbour", () => {
    const data = good();
    const i = data.track.split("").findIndex((c) => c !== "0");
    const track = data.track.slice(0, i) + "0" + data.track.slice(i + 1);
    const result = deserializeWorld({ ...data, track });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("track does not join up");
  });

  it("rejects a timetable naming a station that is not in the save", () => {
    const data = good();
    data.stations = data.stations.filter((s) => s.name !== "Hilltop");
    expect(deserializeWorld(data).ok).toBe(false);
  });

  it("keeps the world's offers: a petition, a haul and what they remember", () => {
    const world = busyWorld();
    const [west, east] = world.towns;
    const quarry = world.factories[0]!;
    const base = { cargo: null, amount: 0, progress: 0, accepted: true, dueAt: 6 * 1440 };
    world.requests = [
      { ...base, id: world.nextRequestId++, kind: "petition", townId: west!.id, factoryId: null, toTownId: east!.id, reward: 230_000, rate: 0 },
      { ...base, id: world.nextRequestId++, kind: "haul", townId: null, factoryId: quarry.id, toTownId: null, cargo: "stone", amount: 800, progress: 320, reward: 200_000, rate: 250 },
    ];
    world.offerLog = { last: 3, "town:1": 2, [`owed:${quarry.id}`]: 3 };
    const restored = reload(world);
    expect(restored.requests).toEqual(world.requests);
    expect(restored.offerLog).toEqual(world.offerLog);

    // Saved before them: no offer history, and contracts with no factory and no rate.
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    delete data.offerLog;
    data.requests = [{ id: 1, kind: "deliver", townId: east!.id, cargo: "timber", toTownId: null, amount: 200, progress: 30, reward: 240_000, accepted: true, dueAt: 1440 }];
    const old = unwrap(deserializeWorld(data));
    expect(old.offerLog).toEqual({});
    expect(old.requests[0]!.factoryId).toBeNull();
    expect(old.requests[0]!.rate).toBe(0);

    // A haul naming a factory that isn't there, or a town's contract with no town, is damaged.
    const missing = JSON.parse(JSON.stringify(serializeWorld(world)));
    missing.requests[1].factoryId = 99;
    expect(deserializeWorld(missing).ok).toBe(false);
    const townless = JSON.parse(JSON.stringify(serializeWorld(world)));
    townless.requests[0].townId = null;
    expect(deserializeWorld(townless).ok).toBe(false);
  });

  it("refuses a haul or a delivery that names no cargo", () => {
    const data = JSON.parse(JSON.stringify(good()));
    const factory = data.factories[0].id;
    const base = { progress: 0, accepted: true, dueAt: data.time + 1440, toTownId: null, amount: 300, reward: 75_000, rate: 250 };
    data.nextRequestId = 3;
    for (const r of [
      { id: 1, kind: "haul", townId: null, factoryId: factory, cargo: null, ...base },
      { id: 2, kind: "deliver", townId: data.towns[0].id, factoryId: null, cargo: null, ...base },
    ]) {
      expect(deserializeWorld({ ...data, requests: [r] })).toEqual({ ok: false, reason: "Save file is damaged: a contract names something missing" });
      expect(deserializeWorld({ ...data, requests: [{ ...r, cargo: "stone" }] }).ok).toBe(true);
    }
  });
});

describe("saving the era", () => {
  const MIDDAY = 12 * 60;
  /** busyWorld in business, mid-panic and cutting back, a trade-in offer open, another engine's card waiting, and the steel rails card come. */
  function eraWorld(): World {
    const world = busyWorld();
    world.goal!.status = "won";
    world.time = 3 * 1440 + MIDDAY;
    const at = world.time;
    world.era = {
      since: 2,
      lastBeatDay: 4,
      lastPanicDay: 3,
      beats: [
        { id: 1, kind: "panic", name: "The Panic of 1875", day: 3, until: at + 2 * 1440, choice: "cut", from: [], to: null, estimate: 12_300, target: null },
        { id: 2, kind: "loco", name: "The 2-8-0 Consolidation", day: 4, until: at + 1440, choice: "tradeIn", from: ["american_freight"], to: "consolidation", estimate: 0, target: null },
        { id: 3, kind: "loco", name: "The 2-6-0 Mogul", day: 4, until: null, choice: null, from: ["american_freight"], to: "mogul", estimate: 0, target: null },
      ],
      pending: 3,
      railsAt: 2,
      offeredModels: ["consolidation", "mogul"],
    };
    world.nextBeatId = 4;
    refreshEraMods(world);
    return world;
  }

  it("keeps a panic, its cutting back, a trade-in offer, a card waiting and the steel rails card", () => {
    const world = eraWorld();
    const restored = reload(world);
    expect(restored.era).toEqual(world.era);
    expect(restored.nextBeatId).toBe(4);
    expect(restored.mods()).toEqual(world.mods());
    expect(restored.mods().upkeep).toBeLessThan(1);
    const freight = world.trains.find((t) => !t.railway && t.kind === "freight")!;
    expect(freight.model).toBe("american_freight");
    expect(restored.modelChangeCost(freight.id, "consolidation")).toEqual(world.modelChangeCost(freight.id, "consolidation"));
  });

  it("loads a game saved before eras with nothing come yet", () => {
    const data = JSON.parse(JSON.stringify(serializeWorld(busyWorld())));
    delete data.era;
    delete data.nextBeatId;
    const restored = unwrap(deserializeWorld(data));
    expect(restored.era).toEqual(freshEra());
    expect(restored.nextBeatId).toBe(1);
  });

  it("refuses a card naming an engine there is no such model of, or a waiting card it doesn't have", () => {
    const data = JSON.parse(JSON.stringify(serializeWorld(eraWorld())));
    data.era.beats[1].to = "rocket";
    expect(deserializeWorld(data).ok).toBe(false);
    const missing = JSON.parse(JSON.stringify(serializeWorld(eraWorld())));
    missing.era.pending = 9;
    expect(deserializeWorld(missing).ok).toBe(false);
  });
});

/**
 * Two towns joined by the rival's 20-tile line along row 10, over your north–south line at column 15,
 * a third it is surveying a line to, and a train of yours on your line. `extra` builds more first.
 */
function rivalWorld(extra: (world: World) => void = () => {}): { world: World; rival: Rival } {
  const world = new World(40, 24);
  world.addTown("Ashford", 4, 4, [world.index(4, 4)]);
  world.addTown("Kingsbury", 30, 4, [world.index(30, 4)]);
  world.addTown("Dunmore", 30, 20, [world.index(30, 20)]);
  world.money = 1_000_000;
  unwrap(world.layTrack(World.trackPath(15, 2, 15, 18)));
  const north = unwrap(world.placeStation(15, 3, "y"));
  unwrap(world.addTrain(north.id, 1));
  extra(world);
  const rival: Rival = {
    ...newRival(),
    name: "Ashford & Kingsbury",
    short: "A&K",
    nextSurveyDay: 9,
    survey: { fromTownId: 2, toTownId: 3, buildDay: 3, path: Array.from({ length: 12 }, (_, k) => world.index(30, 7 + k)) },
    lines: [{ id: 1, fromTownId: 1, toTownId: 2, openedDay: 1, path: Array.from({ length: 20 }, (_, k) => world.index(5 + k, 10)) }],
    nextLineId: 2,
    takenToday: { 1: 12 },
    takenYesterday: { 1: 30, 2: 25 },
    takenYear: 400,
    takenLastYear: 3_000,
    owed: { 1: 0.45 },
  };
  return { world, rival };
}

/** A save of `world` with `rival` in it. */
function savedWith(world: World, rival: Rival) {
  return { ...JSON.parse(JSON.stringify(serializeWorld(world))), rival: JSON.parse(JSON.stringify(rival)) };
}

describe("saving the rival railroad", () => {
  it("keeps its lines, survey and tallies, and puts its trains back at their first platforms", () => {
    const { world, rival } = rivalWorld();
    const loaded = unwrap(deserializeWorld(savedWith(world, rival)));
    world.rival = rival;
    buildRivalLayer(world);
    const again = reload(loaded);
    for (const w of [loaded, again]) {
      expect(w.rival).toEqual(rival);
      expect(w.rivalLayer!.tiles).toEqual(world.rivalLayer!.tiles);
      expect(w.rivalTrains).toHaveLength(1);
      expect(w.rivalTrains[0]!.path[0]!.tile).toBe(rival.lines[0]!.path[0]);
      expect(w.rivalAt(w.index(15, 10))).toBe(true);
    }
  });

  it("loads a rival saved before it carried part-riders over with nothing owed", () => {
    const { world, rival } = rivalWorld();
    const data = savedWith(world, rival);
    delete data.rival.owed;
    const loaded = unwrap(deserializeWorld(data));
    expect(loaded.rival!.owed).toEqual({});
    expect(loaded.rival!.takenYear).toBe(400);
  });

  it("loads a game saved before the rival with none", () => {
    const data = serializeWorld(busyWorld()) as Partial<ReturnType<typeof serializeWorld>>;
    delete data.rival;
    const world = unwrap(deserializeWorld(JSON.parse(JSON.stringify(data))));
    expect(world.rival).toBeNull();
    expect(world.rivalLayer).toBeNull();
  });

  it("refuses a rival line through a house or over a junction of yours", () => {
    const { rival } = rivalWorld();
    const house = rivalWorld((w) => w.addTown("Westby", 9, 13, [w.index(9, 10)]));
    const junction = rivalWorld((w) => unwrap(w.layTrack([[15, 10], [14, 10], [14, 11]])));
    for (const { world } of [house, junction]) {
      expect(deserializeWorld(savedWith(world, rival))).toEqual({ ok: false, reason: "Save file is damaged: the rival's line is mixed up" });
    }
  });

  it("a loaded Sandbox game with a rival line carries on exactly as the original would have", () => {
    const original = createScenario(1, { ...DEFAULT_SCENARIO, rival: true });
    unwrap(buildFirstLine(original));
    original.goal!.status = "won";
    original.goal!.endedAt = original.time;
    const day = Math.floor(original.time / MINUTES_PER_DAY) + 1;
    rivalTick(original, day + 1);
    rivalTick(original, day + 2);
    expect(original.rival!.lines).toHaveLength(1);
    // Partway along its line, away from its platforms.
    run(original, 7 * 60 + 13.5);
    expect(original.rivalTrains[0]!.status).toBe("running");
    const restored = reload(original);
    run(original, 3 * MINUTES_PER_DAY);
    run(restored, 3 * MINUTES_PER_DAY);
    expect(serializeWorld(restored)).toEqual(serializeWorld(original));
    expect(restored.rivalTrains).toEqual(original.rivalTrains);
  });

  it("puts the rival's trains back at their first platforms when the save has none of them", () => {
    const { world, rival } = rivalWorld();
    const data = savedWith(world, rival);
    delete data.rivalTrains;
    const loaded = unwrap(deserializeWorld(data));
    expect(loaded.rivalTrains).toHaveLength(1);
    expect(loaded.rivalTrains[0]!.path[0]!.tile).toBe(rival.lines[0]!.path[0]);
    expect(loaded.rivalTrains[0]!.status).toBe("dwelling");
  });

  it("refuses a rival train for a line it doesn't have", () => {
    const { world, rival } = rivalWorld();
    const data = savedWith(world, rival);
    const saved = serializeWorld(unwrap(deserializeWorld(data)));
    data.rivalTrains = saved.rivalTrains!.map((t) => ({ ...t, id: RIVAL_TRAIN_ID_BASE + 7 }));
    expect(deserializeWorld(data)).toEqual({ ok: false, reason: "Save file is damaged: the rival's train is mixed up" });
  });

  it("loads a train of yours held up by a rival train saved without it as waiting for nothing", () => {
    const { world, rival } = rivalWorld();
    world.rival = rival;
    const train = world.trains.find((t) => !t.railway)!;
    train.status = "blocked";
    train.blockedBy = RIVAL_TRAIN_ID_BASE + 1;
    const data = savedWith(world, rival);
    delete data.rivalTrains;
    expect(unwrap(deserializeWorld(data)).trains.find((t) => t.id === train.id)!.blockedBy).toBeNull();
  });
});
