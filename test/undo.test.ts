import { describe, expect, it } from "vitest";
import { BUSINESSES } from "../src/sim/business";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { createShowcase } from "../src/sim/scenario";
import type { Terrain } from "../src/sim/terrain";
import { COSTS, UNDO_MINUTES, World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** A map with a town, some woods and money, the clock stopped at 06:00. */
function map(): World {
  const terrain: Terrain[] = Array.from({ length: 40 * 16 }, (_, i) => (i % 40 >= 20 && i % 40 < 24 ? "forest" : "grass"));
  const world = new World(40, 16, terrain);
  world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  world.money = 1_000_000;
  return world;
}

const snapshot = (world: World) => ({ track: [...world.track], terrain: [...world.terrain], money: world.money });

describe("undo", () => {
  it("takes back track, refunding it in full and putting the woods back", () => {
    const world = map();
    const before = snapshot(world);
    const cost = unwrap(world.layTrack(World.trackPath(2, 10, 30, 10)));
    expect(cost).toBeGreaterThan(28 * world.connectionPrice("track", world.defaultRail()));
    const result = unwrap(world.undo());
    expect(result.refund).toBe(cost);
    expect(snapshot(world)).toEqual(before);
    expect(world.ledger.today.building).toBe(0);
    expect(world.undo().ok).toBe(false);
  });

  it("takes back the newest thing first: train, then station, then signal, then track", () => {
    const world = map();
    const before = snapshot(world);
    unwrap(world.layTrack(World.trackPath(2, 10, 30, 10)));
    unwrap(world.placeSignal(10, 10));
    const station = unwrap(world.placeStation(4, 10, "x"));
    const train = unwrap(world.addTrain(station.id, 2));
    expect(unwrap(world.undo()).refund).toBe(world.trainPrice(2));
    expect(world.trains).toEqual([]);
    expect(unwrap(world.undo()).refund).toBe(world.price(COSTS.station));
    expect(world.stations.size).toBe(0);
    expect(world.stationOf.every((s) => s === -1)).toBe(true);
    expect(unwrap(world.undo()).refund).toBe(world.price(COSTS.signal));
    expect(world.signals.size).toBe(0);
    unwrap(world.undo());
    expect(snapshot(world)).toEqual(before);
    expect(train.id).toBe(1);
  });

  it("takes back a station built on open ground, with its platform track", () => {
    const world = map();
    const before = snapshot(world);
    unwrap(world.placeStation(4, 10, "x", 0));
    unwrap(world.undo());
    expect(snapshot(world)).toEqual(before);
    expect(world.yardOf.every((s) => s === -1)).toBe(true);
  });

  it("takes back a business at its full price", () => {
    const world = map();
    unwrap(world.layTrack(World.trackPath(2, 10, 30, 10)));
    unwrap(world.placeStation(4, 10, "x"));
    const money = world.money!;
    unwrap(world.placeBusiness(4, 8, "shop"));
    expect(unwrap(world.undo()).refund).toBe(world.price(BUSINESSES.shop.price));
    expect(world.money).toBe(money);
    expect(world.businesses).toEqual([]);
    expect(world.businessOf.every((b) => b === -1)).toBe(true);
  });

  it("won't take back a train that has been running, and skips what was sold or bulldozed since", () => {
    const world = map();
    unwrap(world.layTrack(World.trackPath(2, 10, 30, 10)));
    const a = unwrap(world.placeStation(4, 10, "x"));
    const b = unwrap(world.placeStation(28, 10, "x"));
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 0, departures: [] }]));
    for (let t = 0; t < 5; t += 0.25) world.step(0.25);
    expect(world.undo().ok).toBe(false);
    expect(world.nextUndo()!.reason).toMatch(/running/);
    // Sold, the train has nothing left to undo; next back is station b.
    unwrap(world.removeTrain(train.id));
    expect(world.nextUndo()!.label).toBe(b.name);
    unwrap(world.bulldoze(28, 10));
    expect(world.nextUndo()!.label).toBe(a.name);
  });

  it("refuses track that has been changed or built on since, other than by what Undo takes back first", () => {
    const world = map();
    unwrap(world.layTrack(World.trackPath(2, 10, 30, 10)));
    // The railway's own building isn't the player's to undo, but it sits on the track.
    unwrap(world.placeStation(4, 10, "x", null, true));
    expect(world.nextUndo()!.reason).toMatch(/station/);
    const other = map();
    unwrap(other.layTrack(World.trackPath(2, 10, 30, 10)));
    unwrap(other.bulldoze(10, 10));
    expect(other.nextUndo()!.reason).toMatch(/changed/);
  });

  it("forgets things built more than two game hours ago", () => {
    const world = map();
    unwrap(world.layTrack(World.trackPath(2, 10, 8, 10)));
    for (let t = 0; t <= UNDO_MINUTES; t += 0.25) world.step(0.25);
    expect(world.nextUndo()).toBeNull();
    expect(world.undo().ok).toBe(false);
  });

  it("starts empty on a loaded game and on a new map", () => {
    const world = map();
    unwrap(world.layTrack(World.trackPath(2, 10, 8, 10)));
    expect(unwrap(deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world))))).nextUndo()).toBeNull();
    expect(createShowcase(1).world.nextUndo()).toBeNull();
  });
});
