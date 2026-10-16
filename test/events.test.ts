import { describe, expect, it } from "vitest";
import { S } from "../src/sim/dir";
import { BOOM_OUTPUT, CLOSURE_AFTER_DAYS, COACH_RIDERS, FESTIVAL_RIDERS, type MapEvent, endEvents, openFactory, rollEvent, townRiderFactor } from "../src/sim/events";
import { FACTORY_OUTPUT, distanceToFactory, factoryCargo } from "../src/sim/industry";
import { createRng } from "../src/sim/rng";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { createScenario } from "../src/sim/scenario";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { FACTORY_TOWN_GAP, type GoalStatus, World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  const until = world.time + minutes;
  while (world.time < until) world.step(0.25);
}

function event(world: World, kind: MapEvent["kind"], target: { townId?: number; factoryId?: number }, days = 1): MapEvent {
  const e: MapEvent = { id: world.nextEventId++, kind, townId: target.townId ?? null, factoryId: target.factoryId ?? null, until: world.time + days * MINUTES_PER_DAY };
  world.events.push(e);
  return e;
}

/** A town with a passenger station and no trains, and a sawmill with a freight station collecting from it. */
function map(status: GoalStatus = "won") {
  const world = new World(40, 16);
  const town = world.addTown("Westby", 4, 6, [world.index(4, 6), world.index(5, 6), world.index(3, 6), world.index(4, 5)]);
  const mill = world.addFactory("sawmill", "Pine Sawmill", 26, 2);
  world.money = 5_000_000;
  world.goal = { deadlineDay: 9, startingFunds: 5_000_000, status, connected: [], endedAt: null, bankrupt: false };
  unwrap(world.layTrack(World.trackPath(2, 10, 10, 10)));
  const platform = unwrap(world.placeStation(4, 10, "x"));
  unwrap(world.layTrack(World.trackPath(20, 6, 36, 6)));
  const yard = unwrap(world.placeStation(26, 6, "x", S));
  return { world, town, mill, platform, yard };
}

describe("happenings on the map", () => {
  it("a town's fair brings out twice its riders", () => {
    const fair = map();
    const control = map();
    event(fair.world, "festival", { townId: fair.town.id });
    run(fair.world, 120);
    run(control.world, 120);
    const riders = control.world.waitingAt(control.platform);
    expect(riders).toBeGreaterThan(0);
    expect(fair.world.waitingAt(fair.platform)).toBeGreaterThanOrEqual(riders * FESTIVAL_RIDERS - 2);
  });

  it("a rival coach company takes riders from a town until its service is Good", () => {
    const { world, town } = map();
    town.rating = 0.5;
    event(world, "coaches", { townId: town.id }, 4);
    expect(townRiderFactor(world, town.id)).toBe(COACH_RIDERS);
    endEvents(world, world.time);
    expect(world.events).toHaveLength(1);
    town.rating = 0.8;
    endEvents(world, world.time);
    expect(world.events).toEqual([]);
    expect(townRiderFactor(world, town.id)).toBe(1);
    expect(world.news.map((n) => n.text)).toEqual(["Westby has seen off the coach company: riders are back"]);
  });

  it("a factory makes double while booming, nothing while stopped or closed, and goes back to normal after", () => {
    const boom = map();
    event(boom.world, "boom", { factoryId: boom.mill.id });
    run(boom.world, 60);
    expect(boom.yard.stock.timber).toBe(FACTORY_OUTPUT * BOOM_OUTPUT);

    const strike = map();
    event(strike.world, "strike", { factoryId: strike.mill.id });
    run(strike.world, MINUTES_PER_DAY);
    expect(strike.yard.stock.timber).toBe(0);
    expect(strike.world.events).toEqual([]);
    expect(strike.world.news.at(-1)?.text).toMatch(/back at work/);
    run(strike.world, 60);
    expect(strike.yard.stock.timber).toBe(FACTORY_OUTPUT);

    const closed = map();
    closed.mill.closed = true;
    run(closed.world, 120);
    expect(closed.yard.stock.timber).toBe(0);
  });

  it("happen only once the goal is behind the company", () => {
    const { world } = map("playing");
    for (let day = 1; day <= 60; day++) rollEvent(world, day * MINUTES_PER_DAY);
    expect(world.events).toEqual([]);
    expect(world.news).toEqual([]);

    const won = map("won").world;
    for (let day = 1; day <= 60; day++) {
      won.time = day * MINUTES_PER_DAY;
      rollEvent(won, won.time);
    }
    expect(won.news.length).toBeGreaterThan(0);
  });

  it("never close a factory early in the game, nor the last one making its cargo", () => {
    const { world } = map();
    const quarry = world.addFactory("quarry", "Grey Quarry", 26, 12);
    world.addFactory("sawmill", "Oak Sawmill", 14, 12);
    let closedAt: number | null = null;
    for (let day = 1; day <= 200; day++) {
      world.time = day * MINUTES_PER_DAY;
      rollEvent(world, world.time);
      if (closedAt === null && world.factories.some((f) => f.closed)) closedAt = day;
      expect(quarry.closed).toBe(false);
      expect(world.factories.filter((f) => factoryCargo(f, world) === "timber" && !f.closed).length).toBeGreaterThanOrEqual(1);
    }
    // One of the two sawmills does close in time, but never before CLOSURE_AFTER_DAYS.
    expect(closedAt).toBeGreaterThanOrEqual(CLOSURE_AFTER_DAYS);
  });

  it("a new factory opens away from the towns, making the raw material fewer factories make, named after its nearest town", () => {
    const world = createScenario(3);
    const raw = ["timber", "stone", "coal", "ore"] as const;
    const counts = raw.map((c) => world.factories.filter((f) => factoryCargo(f, world) === c).length);
    const factory = openFactory(world, createRng(1))!;
    expect(factory).toBe(world.factories.at(-1));
    // The first of the raw materials when they are level.
    expect(factoryCargo(factory, world)).toBe(raw[counts.indexOf(Math.min(...counts))]);
    for (const town of world.towns) expect(distanceToFactory(factory.x, factory.y, town.x, town.y)).toBeGreaterThanOrEqual(FACTORY_TOWN_GAP);
    const nearest = [...world.towns].sort((a, b) => Math.hypot(a.x - factory.x, a.y - factory.y) - Math.hypot(b.x - factory.x, b.y - factory.y))[0]!;
    expect(factory.name.startsWith(nearest.name)).toBe(true);
    expect(world.factoryStationSite(factory.x, factory.y)).toBe(true);
  });

  it("are saved with closed factories, and games saved before them load with none", () => {
    const { world, town, mill } = map();
    event(world, "festival", { townId: town.id });
    mill.closed = true;
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data));
    expect(loaded.events).toEqual(world.events);
    expect(loaded.factories[0]!.closed).toBe(true);

    delete data.events;
    delete data.nextEventId;
    delete data.factories[0].closed;
    const old = unwrap(deserializeWorld(data));
    expect(old.events).toEqual([]);
    expect(old.factories[0]!.closed).toBe(false);
  });
});
