import { describe, expect, it } from "vitest";
import { E, N, S, W, bit } from "../src/sim/dir";
import type { Terrain } from "../src/sim/terrain";
import type { Train } from "../src/sim/train";
import { type Station, World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function lay(world: World, ax: number, ay: number, bx: number, by: number): void {
  unwrap(world.layTrack(World.trackPath(ax, ay, bx, by)));
}

/** Runs the sim in the same fixed step the game uses, calling `probe` after every step. */
function run(world: World, minutes: number, probe?: () => void): void {
  for (let t = 0; t < minutes; t += 0.25) {
    world.step(0.25);
    probe?.();
  }
}

function stationOfHead(world: World, train: Train): number {
  return world.stationOf[train.path[0]!.tile]!;
}

/** A straight east–west line from x=1 to x=18 on row 5 with a station at each end. */
function shuttleLine(): { world: World; west: Station; east: Station } {
  const world = new World(20, 10);
  lay(world, 1, 5, 18, 5);
  const west = unwrap(world.placeStation(2, 5, "x"));
  const east = unwrap(world.placeStation(17, 5, "x"));
  return { world, west, east };
}

describe("track laying", () => {
  it("joins every consecutive tile on both sides, bending once for an L-shaped drag", () => {
    const world = new World(10, 10);
    lay(world, 1, 1, 3, 3);
    const corner = world.index(3, 1);
    expect(world.track[corner]).toBe(bit(W) | bit(S));
    expect(world.track[world.index(2, 1)]).toBe(bit(W) | bit(E));
    expect(world.track[world.index(3, 3)]).toBe(bit(N));
  });

  it("refuses track ending on water and leaves the map untouched", () => {
    const terrain: Terrain[] = Array.from({ length: 100 }, () => "grass");
    terrain[5 * 10 + 5] = "water";
    const world = new World(10, 10, terrain);
    const result = world.layTrack(World.trackPath(2, 5, 5, 5));
    expect(result.ok).toBe(false);
    expect([...world.track].every((m) => m === 0)).toBe(true);
  });

  it("clears forest under new track", () => {
    const terrain: Terrain[] = Array.from({ length: 100 }, () => "forest");
    const world = new World(10, 10, terrain);
    lay(world, 1, 1, 4, 1);
    expect(world.terrain[world.index(2, 1)]).toBe("grass");
    expect(world.terrain[world.index(2, 2)]).toBe("forest");
  });

  it("will not let a line branch off sideways inside a platform", () => {
    const { world } = shuttleLine();
    expect(world.layTrack(World.trackPath(17, 5, 17, 8)).ok).toBe(false);
    // Extending the platform's own axis is fine.
    expect(world.layTrack(World.trackPath(18, 5, 19, 5)).ok).toBe(true);
  });
});

describe("stations", () => {
  it("must run along existing track, not across it", () => {
    const world = new World(10, 10);
    lay(world, 1, 5, 8, 5);
    expect(world.placeStation(4, 5, "y").ok).toBe(false);
    expect(world.placeStation(4, 5, "x").ok).toBe(true);
    expect(world.placeStation(5, 5, "x").ok).toBe(false);
  });

  it("lays its own platform track when built on bare ground", () => {
    const world = new World(10, 10);
    const station = unwrap(world.placeStation(4, 4, "y"));
    expect(station.tiles.map((t) => world.track[t])).toEqual([bit(S), bit(N) | bit(S), bit(N)]);
  });

  it("a freight station needs room for its yard beside the platform", () => {
    const terrain: Terrain[] = Array.from({ length: 100 }, () => "grass");
    terrain[4 * 10 + 4] = "water";
    const world = new World(10, 10, terrain);
    world.addTown("Hamlet", 4, 8, [world.index(4, 6)]);
    expect(world.checkStation(4, 5, "x", N)).toBe("Cannot build a freight yard on water");
    expect(world.checkStation(4, 5, "x", S)).toBe("Cannot build over houses in Hamlet");
    expect(world.checkStation(4, 5, "x", E)).toBe("A freight yard goes beside the platform");
    expect(world.checkStation(4, 0, "x", N)).toBe("The freight yard must fit on the map");
    const station = unwrap(world.placeStation(4, 2, "x", N));
    expect(station.kind).toBe("freight");
    expect(station.yard).toEqual([world.index(3, 1), world.index(4, 1), world.index(5, 1)]);
  });

  it("a freight yard blocks track, and bulldozing it removes the station", () => {
    const world = new World(10, 10);
    lay(world, 1, 5, 8, 5);
    const station = unwrap(world.placeStation(4, 5, "x", N));
    expect(world.checkTrack(World.trackPath(4, 2, 4, 4))).toBe(`Cannot build over the yard of ${station.name}`);
    expect(world.bulldoze(4, 4)).toEqual({ ok: true, value: "station" });
    expect(world.stations.has(station.id)).toBe(false);
    expect(world.yardOf[world.index(4, 4)]).toBe(-1);
    expect(world.checkTrack(World.trackPath(4, 2, 4, 4))).toBeNull();
  });
});

describe("trains on a timetable", () => {
  it("shuttles between two termini, reversing at each end", () => {
    const { world, west, east } = shuttleLine();
    const train = unwrap(world.addTrain(west.id, 2));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: east.id, dwell: 2, departures: [] },
        { stationId: west.id, dwell: 2, departures: [] },
      ]),
    );
    const visits: number[] = [];
    run(world, 120, () => {
      if (train.status === "dwelling" && visits.at(-1) !== stationOfHead(world, train)) {
        visits.push(stationOfHead(world, train));
      }
    });
    expect(visits.slice(0, 4)).toEqual([east.id, west.id, east.id, west.id]);
  });

  it("holds at the platform until the listed departure time", () => {
    const { world, west, east } = shuttleLine();
    const train = unwrap(world.addTrain(west.id, 1));
    world.time = 6 * 60; // 06:00
    unwrap(
      world.setTimetable(train.id, [
        { stationId: west.id, dwell: 1, departures: [6 * 60 + 30] },
        { stationId: east.id, dwell: 1, departures: [] },
      ]),
    );
    expect(train.status).toBe("dwelling");
    let leftAt: number | null = null;
    run(world, 60, () => {
      if (leftAt === null && train.status === "running") leftAt = world.time;
    });
    expect(leftAt).toBe(6 * 60 + 30);
  });

  it("reports no route when the target cannot be reached, then recovers once track is laid", () => {
    const world = new World(20, 10);
    lay(world, 1, 5, 8, 5);
    lay(world, 11, 5, 18, 5);
    const west = unwrap(world.placeStation(2, 5, "x"));
    const east = unwrap(world.placeStation(17, 5, "x"));
    const train = unwrap(world.addTrain(west.id, 2));
    unwrap(world.setTimetable(train.id, [{ stationId: east.id, dwell: 1, departures: [] }]));
    expect(train.status).toBe("noRoute");
    lay(world, 8, 5, 11, 5);
    run(world, 40);
    expect(stationOfHead(world, train)).toBe(east.id);
    expect(train.status).toBe("dwelling");
  });

  it("turns back for a stop behind it when its timetable changes mid-journey", () => {
    const { world, west, east } = shuttleLine();
    const train = unwrap(world.addTrain(west.id, 2));
    unwrap(world.setTimetable(train.id, [{ stationId: east.id, dwell: 1, departures: [] }]));
    run(world, 5.1);
    expect(train.progress).toBeLessThan(1);
    unwrap(world.setTimetable(train.id, [{ stationId: west.id, dwell: 1, departures: [] }]));
    run(world, 30);
    expect(stationOfHead(world, train)).toBe(west.id);
    expect(train.status).toBe("dwelling");
  });

  it("reaches a station that needs a reversal along the way", () => {
    const { world, west, east } = shuttleLine();
    lay(world, 9, 5, 9, 3);
    const spur = unwrap(world.placeStation(9, 2, "y"));
    const train = unwrap(world.addTrain(spur.id, 2));
    unwrap(world.setTimetable(train.id, [{ stationId: west.id, dwell: 1, departures: [] }]));
    run(world, 4.1);
    // Heading west past the junction, and now told to go east: it must run on to the western
    // terminus, change ends there, and come back through the junction.
    expect(train.path[0]!.tile % world.width).toBeLessThan(9);
    unwrap(world.setTimetable(train.id, [{ stationId: east.id, dwell: 1, departures: [] }]));
    expect(train.route).toContain("reverse");
    run(world, 40);
    expect(stationOfHead(world, train)).toBe(east.id);
    expect(train.status).toBe("dwelling");
  });

  it("never lets two trains share a tile on a shared line", () => {
    const { world, west, east } = shuttleLine();
    const a = unwrap(world.addTrain(west.id, 2));
    const b = unwrap(world.addTrain(east.id, 2));
    const mid = unwrap(world.placeStation(10, 5, "x"));
    // A takes the middle platform first; B leaves later from the other end and must wait outside it.
    unwrap(world.setTimetable(a.id, [{ stationId: mid.id, dwell: 60, departures: [] }]));
    unwrap(
      world.setTimetable(b.id, [
        { stationId: east.id, dwell: 0, departures: [6 * 60 + 20] },
        { stationId: mid.id, dwell: 60, departures: [] },
      ]),
    );
    run(world, 40, () => {
      const tilesA = new Set(a.path.map((s) => s.tile));
      expect(b.path.some((s) => tilesA.has(s.tile))).toBe(false);
    });
    expect(a.status).toBe("dwelling");
    expect(b.status).toBe("blocked");
    expect(b.blockedBy).toBe(a.id);
  });

  it("a head-on deadlock clears when one train is sent back the way it came", () => {
    const { world, west, east } = shuttleLine();
    const a = unwrap(world.addTrain(west.id, 2));
    const b = unwrap(world.addTrain(east.id, 2));
    unwrap(world.setTimetable(a.id, [{ stationId: east.id, dwell: 1, departures: [] }]));
    unwrap(world.setTimetable(b.id, [{ stationId: west.id, dwell: 1, departures: [] }]));
    run(world, 30);
    expect([a.blockedBy, b.blockedBy]).toEqual([b.id, a.id]);

    unwrap(world.setTimetable(b.id, [{ stationId: east.id, dwell: 120, departures: [] }]));
    run(world, 30);
    expect(stationOfHead(world, b)).toBe(east.id);
    expect(b.status).toBe("dwelling");
  });
});

describe("demolition", () => {
  it("refuses to pull up track or a station under a train", () => {
    const { world, west, east } = shuttleLine();
    const train = unwrap(world.addTrain(west.id, 1));
    expect(world.bulldoze(3, 5).ok).toBe(false);
    unwrap(world.setTimetable(train.id, [{ stationId: east.id, dwell: 1, departures: [] }]));
    run(world, 5);
    const tile = train.path[0]!.tile;
    const mask = world.track[tile];
    expect(world.bulldoze(tile % world.width, Math.floor(tile / world.width)).ok).toBe(false);
    expect(world.track[tile]).toBe(mask);
  });

  it("removing a station drops it from every timetable", () => {
    const { world, west, east } = shuttleLine();
    const train = unwrap(world.addTrain(west.id, 1));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: east.id, dwell: 1, departures: [] },
        { stationId: west.id, dwell: 1, departures: [] },
      ]),
    );
    expect(unwrap(world.bulldoze(17, 5))).toBe("station");
    expect(train.stops.map((s) => s.stationId)).toEqual([west.id]);
  });

  it("disconnects neighbours when a track tile is removed", () => {
    const world = new World(10, 10);
    lay(world, 1, 1, 5, 1);
    expect(unwrap(world.bulldoze(3, 1))).toBe("track");
    expect(world.track[world.index(2, 1)]).toBe(bit(W));
    expect(world.track[world.index(4, 1)]).toBe(bit(E));
  });
});
