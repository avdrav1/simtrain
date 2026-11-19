import { describe, expect, it } from "vitest";
import { N } from "../src/sim/dir";
import { MODELS, wheelsText } from "../src/sim/models";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { trainBody } from "../src/sim/train";
import { FULL_REFUND_MINUTES, World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** Two passenger stations 30 tiles apart on row 10. */
function line(money: number | null = 5_000_000) {
  const world = new World(40, 16);
  world.startYear = 1880;
  world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  world.money = money;
  return { world, a, b };
}

/** Runs the world until `train` stands at a platform again, after leaving the one it is at. */
function runToNextStop(world: World, train: { status: string }) {
  let t = 0;
  while (t < 30 && train.status === "dwelling") (world.step(0.25), (t += 0.25));
  while (t < 300 && train.status !== "dwelling") (world.step(0.25), (t += 0.25));
  expect(train.status).toBe("dwelling");
}

describe("changing a train's cars", () => {
  it("adds cars at a platform for the cars' price today, and lengthens the train along the platform", () => {
    const { world, a } = line();
    const train = unwrap(world.addTrain(a.id, 1));
    const head = train.path[0]!;
    const before = world.money!;
    const cost = unwrap(world.changeCars(train.id, 3));
    expect(cost).toBe(world.trainPrice(3, "american") - world.trainPrice(1, "american"));
    expect(before - world.money!).toBe(cost);
    expect(train.cars).toBe(3);
    expect(world.seats(train)).toBe(3 * MODELS.american.perCar);
    expect(train.path[0]).toEqual(head);
    expect(trainBody(train).map((s) => s.tile).sort()).toEqual([...a.tiles].sort());
    expect(train.life!.invested).toBe(world.trainPrice(3, "american"));
  });

  it("takes cars off for the usual refund once the train has run, and shortens it from the tail", () => {
    const { world, a, b } = line();
    const train = unwrap(world.addTrain(a.id, 3));
    unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 30, departures: [] }, { stationId: a.id, dwell: 30, departures: [] }]));
    runToNextStop(world, train);
    const head = train.path[0]!;
    const before = world.money!;
    const cost = unwrap(world.changeCars(train.id, 1));
    expect(cost).toBe(-Math.floor((world.trainPrice(3, "american") - world.trainPrice(1, "american")) / 2));
    expect(world.money! - before).toBe(-cost);
    expect(train.path).toEqual([head]);
    // It runs on as a 1-car train.
    runToNextStop(world, train);
    expect(trainBody(train)).toHaveLength(1);
  });

  it("refuses on the move, past the cars a train can have, and below what is aboard", () => {
    const { world, a, b } = line();
    const train = unwrap(world.addTrain(a.id, 2));
    expect(world.carsChangeCost(train.id, 0).ok).toBe(false);
    expect(world.carsChangeCost(train.id, 4).ok).toBe(false);
    expect(world.carsChangeCost(train.id, 2).ok).toBe(false);
    train.passengers.push({ count: 50, from: a.id, to: null, via: null });
    expect(world.carsChangeCost(train.id, 1)).toEqual({ ok: false, reason: expect.stringMatching(/50 riders/) });
    train.passengers = [];
    unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 0, departures: [] }]));
    for (let t = 0; t < 3; t += 0.25) world.step(0.25);
    expect(train.status).toBe("running");
    expect(world.carsChangeCost(train.id, 3)).toEqual({ ok: false, reason: expect.stringMatching(/standing at a platform/) });
  });

  it("won't take off cars holding the load, nor add cars it can't afford", () => {
    const { world, a } = line();
    const yard = unwrap(world.placeStation(20, 10, "x", N));
    const freight = unwrap(world.addTrain(yard.id, 3, "freight"));
    freight.cargo = 50;
    freight.cargoKind = "timber";
    expect(world.carsChangeCost(freight.id, 2).ok).toBe(false);
    expect(world.carsChangeCost(freight.id, 3).ok).toBe(false);
    freight.cargo = 40;
    unwrap(world.changeCars(freight.id, 2));
    const train = unwrap(world.addTrain(a.id, 1));
    world.money = 1_000;
    expect(world.changeCars(train.id, 2).ok).toBe(false);
    expect(train.cars).toBe(1);
  });

  it("costs nothing where building is free, and is saved", () => {
    const { world, a } = line(null);
    const train = unwrap(world.addTrain(a.id, 1));
    expect(unwrap(world.changeCars(train.id, 2))).toBe(0);
    const loaded = unwrap(deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world)))));
    const back = loaded.trains.find((t) => t.id === train.id)!;
    expect(back.cars).toBe(2);
    expect(trainBody(back)).toHaveLength(2);
  });

  it("stops Undo taking back the purchase, which selling does instead", () => {
    const { world, a } = line();
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.changeCars(train.id, 2));
    expect(world.nextUndo()?.reason).toMatch(/changed since; sell it instead/);
  });
});

describe("selling a train", () => {
  it("gives back all it cost just after buying, before it leaves", () => {
    const { world, a } = line();
    const before = world.money!;
    const train = unwrap(world.addTrain(a.id, 2));
    expect(world.fullRefund(train)).toBe(true);
    world.time += FULL_REFUND_MINUTES;
    expect(unwrap(world.removeTrain(train.id))).toBe(world.trainPrice(2, "american"));
    expect(world.money).toBe(before);
  });

  it("gives back all of the cars added and taken off in that time too", () => {
    const { world, a } = line();
    const before = world.money!;
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.changeCars(train.id, 3));
    unwrap(world.changeCars(train.id, 2));
    unwrap(world.removeTrain(train.id));
    expect(world.money).toBe(before);
  });

  it("gives back half once the window has passed", () => {
    const { world, a } = line();
    const train = unwrap(world.addTrain(a.id, 2));
    world.time += FULL_REFUND_MINUTES + 1;
    expect(world.fullRefund(train)).toBe(false);
    expect(world.saleValue(train)).toBe(world.trainResale(2, "american"));
    expect(unwrap(world.removeTrain(train.id))).toBe(world.trainResale(2, "american"));
  });

  it("gives back half once it has left the platform, however soon", () => {
    const { world, a, b } = line();
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 0, departures: [] }]));
    const bought = world.time;
    for (let t = 0; t < 3; t += 0.25) world.step(0.25);
    expect(world.time - bought).toBeLessThan(FULL_REFUND_MINUTES);
    expect(world.fullRefund(train)).toBe(false);
    expect(unwrap(world.removeTrain(train.id))).toBe(world.trainResale(1, "american"));
  });
});

describe("wheel arrangements", () => {
  it("are told in plain words", () => {
    expect(wheelsText("4-4-0")).toBe("4-4-0: four small wheels in front, four driving wheels, none behind");
    expect(wheelsText("0-8-0")).toBe("0-8-0: no small wheels in front, eight driving wheels, none behind");
    expect(wheelsText("4-4-2")).toBe("4-4-2: four small wheels in front, four driving wheels, two small wheels behind");
    for (const m of Object.values(MODELS)) expect(wheelsText(m.wheels)).toMatch(/driving wheels/);
  });
});
