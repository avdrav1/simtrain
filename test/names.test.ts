import { describe, expect, it } from "vitest";
import { W } from "../src/sim/dir";
import { NAME_MAX, TRAIN_COLORS, World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** A station with one of the player's trains in it, and a railway train at an exit. */
function line() {
  const world = new World(30, 12);
  unwrap(world.layTrack(World.trackPath(2, 6, 20, 6)));
  const station = unwrap(world.placeStation(10, 6, "x"));
  const train = unwrap(world.addTrain(station.id, 1));
  const exit = unwrap(world.placeExit(1, 6, W, "West line"));
  const railway = unwrap(world.addRailwayTrain(exit.id, 2, "Main Line", [{ stationId: exit.id, dwell: 0, departures: [] }]));
  return { world, station, train, railway };
}

describe("names and colours", () => {
  it("rename a player's train, trimmed, up to NAME_MAX characters", () => {
    const { world, train } = line();
    unwrap(world.renameTrain(train.id, "  Coast Express "));
    expect(train.name).toBe("Coast Express");
    expect(world.renameTrain(train.id, "   ").ok).toBe(false);
    expect(world.renameTrain(train.id, "x".repeat(NAME_MAX + 1)).ok).toBe(false);
    unwrap(world.renameTrain(train.id, "x".repeat(NAME_MAX)));
    expect(train.name).toHaveLength(NAME_MAX);
  });

  it("leave the railway's trains as they are", () => {
    const { world, railway } = line();
    expect(world.renameTrain(railway.id, "Mine now").ok).toBe(false);
    expect(world.recolourTrain(railway.id, TRAIN_COLORS[0]!).ok).toBe(false);
    expect(railway.name).toBe("Main Line");
  });

  it("refuse a station name longer than NAME_MAX, which a save could not load", () => {
    const { world, station } = line();
    expect(world.renameStation(station.id, "x".repeat(NAME_MAX + 1)).ok).toBe(false);
    unwrap(world.renameStation(station.id, "x".repeat(NAME_MAX)));
  });

  it("paint a train in any of the line colours, and no other", () => {
    const { world, train } = line();
    for (const color of TRAIN_COLORS) {
      unwrap(world.recolourTrain(train.id, color));
      expect(train.color).toBe(color);
    }
    expect(world.recolourTrain(train.id, 0x123456).ok).toBe(false);
    expect(train.color).toBe(TRAIN_COLORS.at(-1));
  });
});
