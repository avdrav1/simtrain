import { describe, expect, it } from "vitest";
import { N } from "../src/sim/dir";
import { ENGINE_LOOKS, wheelGroups } from "../src/render/engines";
import { runningCost } from "../src/sim/economy";
import { MODELS, type ModelId } from "../src/sim/models";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { cargoCapacity } from "../src/sim/train";
import { World, trainCost } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** Two passenger stations 30 tiles apart on row 10, and a freight station between them. */
function line(money: number | null = 5_000_000, startYear = 1900) {
  const world = new World(40, 16);
  world.startYear = startYear;
  world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  world.money = money;
  return { world, a, b };
}

/** Minutes a lone train of `model` takes from one end of the line to the other. */
function runTime(model: ModelId): number {
  const { world, a, b } = line(null);
  const train = unwrap(world.addTrain(a.id, 1, "passenger", model));
  unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 0, departures: [] }]));
  let t = 0;
  while (t < 300 && !(train.status === "dwelling" || train.status === "idle")) {
    world.step(0.25);
    t += 0.25;
  }
  return t;
}

describe("train models", () => {
  it("each have a look for their engine, and a wheel arrangement it can be drawn from", () => {
    for (const id of Object.keys(MODELS) as ModelId[]) {
      expect(wheelGroups(MODELS[id].wheels), id).not.toBeNull();
      expect(ENGINE_LOOKS[id], id).toBeDefined();
    }
  });

  it("run at their own speed: an Atlantic gets there well before an American", () => {
    const american = runTime("american");
    const atlantic = runTime("atlantic");
    expect(atlantic).toBeLessThan(american * 0.75);
  });

  it("carry riders and tonnes by model", () => {
    const { world, a } = line();
    const tenWheeler = unwrap(world.addTrain(a.id, 2, "passenger", "ten_wheeler"));
    expect(world.seats(tenWheeler)).toBe(2 * MODELS.ten_wheeler.perCar);
    expect(cargoCapacity({ kind: "freight", cars: 3, model: "consolidation" })).toBe(3 * MODELS.consolidation.perCar);
    expect(cargoCapacity({ kind: "freight", cars: 3, model: "american_freight" })).toBe(60);
  });

  it("cost and run by model", () => {
    const { world, a } = line();
    const before = world.money!;
    unwrap(world.addTrain(a.id, 2, "passenger", "atlantic"));
    expect(before - world.money!).toBe(world.trainPrice(2, "atlantic"));
    expect(world.trainPrice(2, "atlantic")).toBe(Math.round(trainCost(2, "atlantic") * world.priceLevel()));
    expect(trainCost(2, "atlantic")).toBe(140_000 + 2 * 70_000);
    expect(runningCost(2, "atlantic")).toBeGreaterThan(runningCost(2, "american"));
  });

  it("go on sale in the month they were first built", () => {
    const { world } = line(5_000_000, 1865);
    const yard = unwrap(world.placeStation(20, 10, "x", N));
    expect(world.checkTrain(yard.id, 1, "freight", "consolidation")).toBe("The 2-8-0 Consolidation is on sale from July 1866");
    expect(world.checkTrain(yard.id, 1, "freight", "american")).not.toBeNull();
    // June 1866, then July.
    world.time = 17 * MINUTES_PER_DAY;
    expect(world.modelOnSale("consolidation")).toBe(false);
    world.time = 18 * MINUTES_PER_DAY;
    expect(world.checkTrain(yard.id, 1, "freight", "consolidation")).toBeNull();
  });

  it("stop being sold once they are no longer built", () => {
    const { world, a } = line(5_000_000, 1860);
    expect(world.checkTrain(a.id, 1, "passenger", "jervis")).toBe("The 4-2-0 Jervis is no longer built");
    expect(world.defaultModel("passenger")).toBe("american");
    world.startYear = 1850;
    expect(world.checkTrain(a.id, 1, "passenger", "jervis")).toBeNull();
  });

  it("are gated by date in a showcase too", () => {
    const { world, a } = line(null, 1890);
    expect(world.goal).toBeNull();
    expect(world.checkTrain(a.id, 1, "passenger", "atlantic")).toMatch(/January 1894/);
  });

  it("go to the usual model on sale when none is picked, and to the earliest before any is", () => {
    const { world } = line(null, 1834);
    expect([world.defaultModel("passenger"), world.defaultModel("freight")]).toEqual(["jervis", "grasshopper"]);
    world.startYear = 1830;
    expect([world.defaultModel("passenger"), world.defaultModel("freight")]).toEqual(["american", "american_freight"]);
  });

  it("change at a platform for the new price less the refund on the old", () => {
    const { world, a, b } = line();
    const train = unwrap(world.addTrain(a.id, 2));
    expect(train.model).toBe("american");
    const before = world.money!;
    const cost = unwrap(world.changeModel(train.id, "atlantic"));
    expect(cost).toBe(world.trainPrice(2, "atlantic") - world.trainResale(2, "american"));
    expect(before - world.money!).toBe(cost);
    expect(train.model).toBe("atlantic");
    expect(world.changeModel(train.id, "atlantic").ok).toBe(false);
    // Not on the move.
    unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 0, departures: [] }]));
    for (let t = 0; t < 3; t += 0.25) world.step(0.25);
    expect(train.status).toBe("running");
    expect(world.modelChangeCost(train.id, "american").ok).toBe(false);
  });

  it("won't change to a model too small for what is aboard", () => {
    const { world, a } = line();
    const train = unwrap(world.addTrain(a.id, 1, "passenger", "ten_wheeler"));
    train.passengers.push({ count: 50, from: a.id, to: null, via: null });
    const result = world.modelChangeCost(train.id, "atlantic");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/50 riders/);
  });

  it("refuse a model that isn't one, rather than throw: what the train panel asks before any other is on sale", () => {
    const { world, a } = line(5_000_000, 1890);
    const train = unwrap(world.addTrain(a.id, 1));
    expect(world.modelChangeCost(train.id, "atlantic")).toEqual({ ok: false, reason: expect.stringMatching(/January 1894/) });
    expect(world.modelChangeCost(train.id, "" as ModelId).ok).toBe(false);
    expect(world.changeModel(train.id, "" as ModelId).ok).toBe(false);
    expect(world.checkTrain(a.id, 1, "passenger", "" as ModelId)).not.toBeNull();
  });

  it("save and load, and a save with a train of no model is refused", () => {
    const { world, a } = line();
    world.layTrack(World.trackPath(10, 12, 20, 12));
    const atlantic = unwrap(world.addTrain(a.id, 1, "passenger", "atlantic"));
    const data = serializeWorld(world);
    const loaded = unwrap(deserializeWorld(JSON.parse(JSON.stringify(data))));
    expect(loaded.trains.find((t) => t.id === atlantic.id)!.model).toBe("atlantic");
    const old = JSON.parse(JSON.stringify(data));
    for (const t of old.trains) delete t.model;
    expect(deserializeWorld(old).ok).toBe(false);
  });

  it("announce themselves the month they go on sale", () => {
    const { world } = line(null, 1893);
    while (world.time < 12 * MINUTES_PER_DAY + 1) world.step(0.25);
    expect(world.news.some((n) => n.text === "The 4-4-2 Atlantic is on sale: Fast, for long lines; fewer seats" && n.tone === "good")).toBe(true);
  });
});
