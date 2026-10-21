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

  it("won't take back a train that has been running, and skips what was sold since", () => {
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
  });

  it("refuses track that has been changed or built on since, other than by what Undo takes back first", () => {
    const world = map();
    unwrap(world.layTrack(World.trackPath(2, 10, 30, 10)));
    // The railway's own building isn't the player's to undo, but it sits on the track.
    unwrap(world.placeStation(4, 10, "x", null, true));
    expect(world.nextUndo()!.reason).toMatch(/station/);
  });

  it("takes back a bulldozing before the track laid just before it, paying back the refund", () => {
    const world = map();
    const first = unwrap(world.layTrack(World.trackPath(2, 12, 8, 12)));
    unwrap(world.layTrack(World.trackPath(2, 10, 30, 10)));
    const laid = snapshot(world);
    unwrap(world.bulldoze(10, 10));
    expect(world.money).toBeGreaterThan(laid.money!);
    expect(world.nextUndo()!.label).toBe("bulldozing 1 tile of track");
    const back = unwrap(world.undo());
    expect(back.refund).toBeLessThan(0);
    expect(snapshot(world)).toEqual(laid);
    // Then the track, newest first, and the line laid before it is still there to take back.
    unwrap(world.undo());
    expect(world.track[world.index(10, 10)]).toBe(0);
    expect(unwrap(world.undo()).refund).toBe(first);
    expect(world.track.every((m) => m === 0)).toBe(true);
  });

  it("takes a station's platform track with it unless the line runs on through, and puts both back", () => {
    const world = map();
    // A station on open ground: its platform is a stub of its own, which goes with it.
    const stub = unwrap(world.placeStation(10, 4, "x"));
    const built = snapshot(world);
    expect(unwrap(world.bulldoze(10, 4))).toBe("station");
    expect(stub.tiles.every((t) => world.track[t] === 0)).toBe(true);
    expect(world.money).toBeGreaterThan(built.money!);
    unwrap(world.undo());
    expect(snapshot(world)).toEqual(built);
    expect(world.stations.get(stub.id)).toBe(stub);
    expect(stub.tiles.every((t) => world.stationOf[t] === stub.id)).toBe(true);
    // A station the line runs through keeps the line; its trains call there again after Undo.
    unwrap(world.layTrack(World.trackPath(2, 10, 30, 10)));
    const a = unwrap(world.placeStation(4, 10, "x"));
    const b = unwrap(world.placeStation(16, 10, "x"));
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: a.id, dwell: 0, departures: [] },
        { stationId: b.id, dwell: 0, departures: [] },
      ]),
    );
    const line = snapshot(world);
    expect(unwrap(world.bulldoze(16, 10))).toBe("station");
    expect([...world.track]).toEqual(line.track);
    expect(train.stops.map((s) => s.stationId)).toEqual([a.id]);
    unwrap(world.undo());
    expect(world.stations.has(b.id)).toBe(true);
    expect(train.stops.map((s) => s.stationId)).toEqual([a.id, b.id]);
  });

  it("puts back a whole bulldozing drag with one Undo, and won't once its ground is built on", () => {
    const world = map();
    unwrap(world.layTrack(World.trackPath(2, 10, 12, 10)));
    const laid = snapshot(world);
    for (let x = 4; x <= 8; x++) unwrap(world.bulldoze(x, 10, x > 4));
    expect(world.nextUndo()!.label).toBe("bulldozing 5 tiles of track");
    unwrap(world.undo());
    expect(snapshot(world)).toEqual(laid);
    unwrap(world.bulldoze(6, 10));
    // The railway's building, which Undo doesn't take back, now covers the gap.
    unwrap(world.placeStation(6, 10, "x", null, true));
    expect(world.nextUndo()!.reason).toMatch(/station/);
    expect(world.undo().ok).toBe(false);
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
