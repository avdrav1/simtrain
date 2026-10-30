import { describe, expect, it } from "vitest";
import { setView } from "../src/render/iso";
import { MAX_FIGURES } from "../src/render/figures";
import { People, alightersFor, departureAfter, figureShares, hash32, slotPoint, walkDelay, walkIn, walksFromTown } from "../src/render/people";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/**
 * A town of houses along rows 7–8 (x 14–26), its station on a line along row 14 below it, and
 * another town with a station east of it. With `moat`, rows 10–12 are water from edge to edge, cutting the
 * station off from its town.
 */
function townAndStation(moat = false) {
  const world = new World(48, 24);
  const homes: number[] = [];
  for (let x = 14; x <= 26; x++) for (const y of [7, 8]) homes.push(world.index(x, y));
  const town = world.addTown("Northam", 20, 10, homes);
  for (const t of homes) {
    world.buildingLevel[t] = 1 + (t % 3);
    world.buildingUse[t] = 0;
  }
  world.addTown("Eastby", 44, 12, [world.index(44, 11)]);
  if (moat) for (let y = 10; y <= 12; y++) for (let x = 0; x < 48; x++) world.terrain[world.index(x, y)] = "water";
  unwrap(world.layTrack(World.trackPath(2, 14, 46, 14)));
  const station = unwrap(world.placeStation(20, 14, "x"));
  unwrap(world.placeStation(42, 14, "x"));
  return { world, town, station };
}

describe("waiting crowds", () => {
  it("share their figures among the groups by largest remainder, older groups winning ties, as many as today", () => {
    const room = 300;
    const per = room / MAX_FIGURES;
    const groups = [{ count: 15 }, { count: 15 }, { count: 4 }];
    const figures = Math.min(MAX_FIGURES, Math.ceil((MAX_FIGURES * 34) / room));
    expect(figures).toBe(4);
    // 1.5, 1.5 and 0.4 figures' worth: the two halves win the spare figures over the 0.4.
    expect(figureShares(groups, figures, per)).toEqual([2, 2, 0]);
    // Half a figure each: the older group shows it.
    expect(figureShares([{ count: 5 }, { count: 5 }], 1, per)).toEqual([1, 0]);
    expect(figureShares([{ count: 300 }, { count: 40 }], MAX_FIGURES, per)).toEqual([30, 0]);
    for (const counts of [[1], [9, 9, 9], [123, 7, 55, 2], [10, 10, 10, 10, 10]]) {
      const total = counts.reduce((a, b) => a + b, 0);
      const f = Math.min(MAX_FIGURES, Math.ceil((MAX_FIGURES * total) / room));
      expect(figureShares(counts.map((count) => ({ count })), f, per).reduce((a, b) => a + b, 0)).toBe(f);
    }
  });

  it("stand in fixed slots: the first ten spread along the platform, whatever the size of the crowd", () => {
    const columns = new Set(Array.from({ length: 10 }, (_, i) => slotPoint(i, 3).along));
    expect(columns.size).toBe(10);
    expect(slotPoint(4, 3)).toEqual(slotPoint(4, 3));
    // A thin crowd spreads out rather than standing in pairs: up to five, no two in neighbouring columns.
    for (let n = 2; n <= 5; n++) {
      const cols = Array.from({ length: n }, (_, i) => Math.round(slotPoint(i, 10).along - 0.5)).sort((a, b) => a - b);
      for (let k = 1; k < n; k++) expect(cols[k]! - cols[k - 1]!).toBeGreaterThan(1);
    }
    // Three rows deep, the front row first.
    expect(new Set(Array.from({ length: 30 }, (_, i) => slotPoint(i, 3).across)).size).toBe(3);
  });

  it("walk in from town only when the hour's close brought them; riders changing trains stand at once", () => {
    expect(walksFromTown(7 * 60)).toBe(true);
    expect(walksFromTown(7 * 60 + 12.25)).toBe(false);
    // Still at home, on the way, then standing.
    expect(walkIn(1, 3, 10)).toBeLessThan(0);
    const on = walkIn(6, 3, 10);
    expect(on).toBeGreaterThanOrEqual(0);
    expect(on).toBeLessThan(1);
    expect(walkIn(13, 3, 10)).toBe(1);
  });

  it("with a train published to leave within the hour, are all on the platform two minutes before it", () => {
    const since = 3 * 1440 + 8 * 60;
    const dep = departureAfter([8 * 60 + 40, 9 * 60 + 40], since);
    expect(dep).toBe(since + 40);
    expect(departureAfter([10 * 60], since)).toBeNull();
    // Over midnight.
    expect(departureAfter([10], 3 * 1440 + 23 * 60 + 30)).toBe(3 * 1440 + 23 * 60 + 30 + 40);
    for (let j = 0; j < 200; j++) {
      const h = hash32(5, since, j, 2);
      const walk = 4 + (j % 20);
      const delay = walkDelay(h, true, since, walk, dep);
      expect(walkIn(dep! - 2 - since, delay, walk)).toBe(1);
    }
  });
});

describe("paths from town to platform", () => {
  it("go from the station's own town's doors over open ground only", () => {
    const { world, town, station } = townAndStation();
    setView(0, world.width, world.height);
    const doors = new People(world).doorsOf(station);
    expect(doors.length).toBeGreaterThan(0);
    expect(doors.length).toBeLessThanOrEqual(12);
    for (const door of doors) {
      expect(town.buildings).toContain(door.tile);
      // The first point is on the building's face; every other is out in the open.
      for (const [x, y] of door.points.slice(1)) {
        const tile = world.index(Math.floor(x), Math.floor(y));
        expect(["water", "mountain", "rock"]).not.toContain(world.terrain[tile]);
        expect(world.buildingOf[tile]).toBe(-1);
        expect(world.businessOf[tile]).toBe(-1);
        expect(world.factoryOf[tile]).toBe(-1);
      }
    }
  });

  it("are never made up: a station across water from its town has nobody walking", () => {
    const { world, station } = townAndStation(true);
    setView(0, world.width, world.height);
    expect(station.townId).not.toBeNull();
    expect(new People(world).doorsOf(station)).toEqual([]);
  });

  it("cross a line between town and station once, square on, and never walk along the rails", () => {
    const { world, station } = townAndStation();
    // A double line between the town (rows 7–8) and the station's line (row 14).
    unwrap(world.layTrack(World.trackPath(2, 11, 40, 11)));
    unwrap(world.layTrack(World.trackPath(2, 12, 40, 12)));
    setView(0, world.width, world.height);
    const doors = new People(world).doorsOf(station);
    expect(doors.length).toBeGreaterThan(0);
    for (const door of doors) {
      const rails = new Set(door.points.map(([x, y]) => world.index(Math.floor(x), Math.floor(y))).filter((t) => world.track[t] !== 0 && world.stationOf[t] === -1));
      // One tile of each track, in one column: straight across.
      expect(rails.size).toBe(2);
      expect(new Set([...rails].map((t) => t % world.width)).size).toBe(1);
    }
  });

  it("are dropped where the town lies beyond two separate lines", () => {
    const { world, station } = townAndStation();
    unwrap(world.layTrack(World.trackPath(2, 10, 40, 10)));
    unwrap(world.layTrack(World.trackPath(2, 12, 40, 12)));
    setView(0, world.width, world.height);
    expect(new People(world).doorsOf(station)).toEqual([]);
  });

  it("cross the same tiles however the map is turned", () => {
    const { world, station } = townAndStation();
    const tilesAt = (turns: number) => {
      setView(turns, world.width, world.height);
      return new People(world).doorsOf(station).map((d) => [d.tile, d.points.map(([x, y]) => world.index(Math.floor(x), Math.floor(y))).join()]);
    };
    const straight = tilesAt(0);
    expect(tilesAt(1)).toEqual(straight);
    expect(tilesAt(3)).toEqual(straight);
    setView(0, world.width, world.height);
  });
});

describe("riders turned away", () => {
  it("are told apart from riders who gave up", () => {
    const { world, station } = townAndStation();
    world.towns[0]!.residents = 2000;
    // A full platform: the hour's riders find no room.
    station.waiting.push({ count: world.waitingRoom(station), since: world.time, to: null, via: null });
    for (let t = 0; t < 60; t += 0.25) world.step(0.25);
    expect(world.moments.filter((m) => m.kind === "lost")).toEqual([expect.objectContaining({ stationId: station.id, full: true })]);
    // Riders who waited too long are not marked.
    station.waiting = [{ count: 7, since: world.time - world.patience(station) - 1, to: null, via: null }];
    world.step(0.25);
    const last = world.moments.at(-1)!;
    expect(last).toEqual(expect.objectContaining({ kind: "lost", stationId: station.id, riders: 7 }));
    expect("full" in last).toBe(false);
  });
});

/** Two towns of houses with a station each and a train running between them all day. */
function line() {
  const { world, station } = townAndStation();
  const other = [...world.stations.values()].find((s) => s.id !== station.id)!;
  world.towns[0]!.residents = 1500;
  world.towns[1]!.residents = 600;
  world.money = 1_000_000;
  const train = unwrap(world.addTrain(station.id, 2));
  unwrap(
    world.setTimetable(train.id, [
      { stationId: station.id, dwell: 2, departures: [] },
      { stationId: other.id, dwell: 2, departures: [] },
    ]),
  );
  return { world, station, other };
}

describe("riders getting off", () => {
  it("are told to the map as many as the town counts arriving, station by station", () => {
    const { world } = line();
    const arrived = new Map<number, number>();
    const told = new Map<number, number>();
    let seen = world.nextMomentId;
    for (let t = 0; t < MINUTES_PER_DAY; t += 0.25) {
      const before = new Map([...world.stations.values()].map((s) => [s.id, s.arrived.riders]));
      const hour = Math.floor(world.time / 60);
      world.step(0.25);
      // Arrivals are counted afresh each hour, at the hour's close, before trains are worked.
      const crossed = Math.floor(world.time / 60) !== hour;
      for (const s of world.stations.values()) arrived.set(s.id, (arrived.get(s.id) ?? 0) + s.arrived.riders - (crossed ? 0 : before.get(s.id)!));
      for (const m of world.moments) {
        if (m.id < seen || m.kind !== "alighted") continue;
        told.set(m.stationId, (told.get(m.stationId) ?? 0) + m.riders);
      }
      seen = world.nextMomentId;
    }
    expect([...told.values()].reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    for (const s of world.stations.values()) expect(told.get(s.id) ?? 0).toBe(arrived.get(s.id) ?? 0);
  });

  it("change nothing the game keeps: two runs of the same map end the same", () => {
    const run = () => {
      const { world } = line();
      for (let t = 0; t < MINUTES_PER_DAY; t += 0.25) world.step(0.25);
      return { money: world.money, stations: [...world.stations.values()].map((s) => ({ waiting: s.waiting, arrived: s.arrived })) };
    };
    expect(run()).toEqual(run());
  });

  it("show one figure for every ten or part, more at a big town", () => {
    expect([9, 10, 11, 95].map((r) => alightersFor(r, 5000))).toEqual([1, 1, 2, 8]);
    expect(alightersFor(500, 999)).toBe(4);
    expect(alightersFor(500, 2999)).toBe(6);
    expect(alightersFor(500, 3000)).toBe(8);
  });
});
