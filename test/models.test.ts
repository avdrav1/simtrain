import { describe, expect, it } from "vitest";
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
function line(money: number | null = 5_000_000) {
  const world = new World(40, 16);
  world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  world.money = money;
  return { world, a, b };
}

/** Minutes a lone train of `model` takes from one end of the line to the other. */
function runTime(model: "local" | "express"): number {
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
  it("run at their own speed: an Express gets there well before a Local", () => {
    const local = runTime("local");
    const express = runTime("express");
    expect(express).toBeLessThan(local * 0.75);
  });

  it("carry riders and tonnes by model", () => {
    const { world, a } = line();
    const commuter = unwrap(world.addTrain(a.id, 2, "passenger", "commuter"));
    expect(world.seats(commuter)).toBe(2 * MODELS.commuter.perCar);
    expect(cargoCapacity({ kind: "freight", cars: 3, model: "heavy" })).toBe(3 * MODELS.heavy.perCar);
    expect(cargoCapacity({ kind: "freight", cars: 3, model: "hauler" })).toBe(60);
  });

  it("cost and run by model", () => {
    const { world, a } = line();
    const before = world.money!;
    unwrap(world.addTrain(a.id, 2, "passenger", "express"));
    expect(before - world.money!).toBe(world.trainPrice(2, "express"));
    expect(world.trainPrice(2, "express")).toBe(Math.round(trainCost(2, "express") * world.priceLevel()));
    expect(trainCost(2, "express")).toBe(140_000 + 2 * 70_000);
    expect(runningCost(2, "express")).toBeGreaterThan(runningCost(2, "local"));
  });

  it("go on sale on their day in a game, and from the start in a showcase", () => {
    const { world, a } = line();
    world.goal = { deadlineDay: 9, startingFunds: 0, status: "playing", connected: [], endedAt: null, bankrupt: false };
    expect(world.checkTrain(a.id, 1, "passenger", "express")).toMatch(/March, Year 1/);
    expect(world.checkTrain(a.id, 1, "passenger", "commuter")).toMatch(/February, Year 1/);
    expect(world.checkTrain(a.id, 1, "freight", "local")).not.toBeNull();
    world.time = 2 * MINUTES_PER_DAY;
    expect(world.checkTrain(a.id, 1, "passenger", "express")).toBeNull();
    world.goal = null;
    world.time = 0;
    expect(world.checkTrain(a.id, 1, "passenger", "express")).toBeNull();
  });

  it("change at a platform for the new price less the refund on the old", () => {
    const { world, a, b } = line();
    const train = unwrap(world.addTrain(a.id, 2));
    const before = world.money!;
    const cost = unwrap(world.changeModel(train.id, "express"));
    expect(cost).toBe(world.trainPrice(2, "express") - world.trainResale(2, "local"));
    expect(before - world.money!).toBe(cost);
    expect(train.model).toBe("express");
    expect(world.changeModel(train.id, "express").ok).toBe(false);
    // Not on the move.
    unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 0, departures: [] }]));
    for (let t = 0; t < 3; t += 0.25) world.step(0.25);
    expect(train.status).toBe("running");
    expect(world.modelChangeCost(train.id, "local").ok).toBe(false);
  });

  it("won't change to a model too small for what is aboard", () => {
    const { world, a } = line();
    const train = unwrap(world.addTrain(a.id, 1, "passenger", "commuter"));
    train.passengers.push({ count: 50, from: a.id, to: null, via: null });
    const result = world.modelChangeCost(train.id, "express");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/50 riders/);
  });

  it("refuse a model that isn't one, rather than throw: what the train panel asks before any other is on sale", () => {
    const { world, a } = line();
    world.goal = { deadlineDay: 9, startingFunds: 0, status: "playing", connected: [], endedAt: null, bankrupt: false };
    const train = unwrap(world.addTrain(a.id, 1));
    expect(world.modelChangeCost(train.id, "commuter")).toEqual({ ok: false, reason: expect.stringMatching(/February, Year 1/) });
    expect(world.modelChangeCost(train.id, "" as ModelId).ok).toBe(false);
    expect(world.changeModel(train.id, "" as ModelId).ok).toBe(false);
    expect(world.checkTrain(a.id, 1, "passenger", "" as ModelId)).not.toBeNull();
  });

  it("save and load, and trains from older saves are the first model of their kind", () => {
    const { world, a } = line();
    world.layTrack(World.trackPath(10, 12, 20, 12));
    const express = unwrap(world.addTrain(a.id, 1, "passenger", "express"));
    const data = serializeWorld(world);
    const loaded = unwrap(deserializeWorld(JSON.parse(JSON.stringify(data))));
    expect(loaded.trains.find((t) => t.id === express.id)!.model).toBe("express");
    const old = JSON.parse(JSON.stringify(data));
    for (const t of old.trains) delete t.model;
    expect(unwrap(deserializeWorld(old)).trains.find((t) => t.id === express.id)!.model).toBe("local");
  });
});
