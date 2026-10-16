import { describe, expect, it } from "vitest";
import { emptyStock } from "../src/sim/industry";
import { N, S } from "../src/sim/dir";
import { SEATS_PER_CAR } from "../src/sim/economy";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { World } from "../src/sim/world";
import { type LineReport, type Tone, compareLines, lineReport, routeSummary, shortMinutes } from "../src/ui/lines";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/** Two towns 30 tiles apart on a line along row 10, a passenger station in each. */
function line() {
  const world = new World(40, 16);
  world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  world.money = 1_000_000;
  const train = unwrap(world.addTrain(a.id, 1));
  unwrap(
    world.setTimetable(train.id, [
      { stationId: a.id, dwell: 1, departures: [] },
      { stationId: b.id, dwell: 1, departures: [] },
    ]),
  );
  return { world, a, b, train };
}

describe("a line's day", () => {
  it("counts trips, riders on and off at each stop, fares and running costs", () => {
    const { world, a, b, train } = line();
    a.waiting.push({ count: 10, since: world.time - 30, to: null, via: null });
    run(world, 3 * 60);
    const day = train.stats.today;
    expect(day.trips).toBeGreaterThan(0);
    expect(day.departures).toBeGreaterThanOrEqual(2 * day.trips);
    expect(day.boarded).toBeGreaterThanOrEqual(10);
    expect(day.stops[a.id]!.on).toBeGreaterThanOrEqual(10);
    expect(day.stops[b.id]!.off).toBeGreaterThanOrEqual(10);
    expect(day.earned).toBe(world.ledger.today.fares);
    expect(day.running).toBe(world.ledger.today.running);
    const report = lineReport(world, train, "today");
    expect(report.carried).toBe(day.riders);
    expect(report.profit).toBe(day.earned - day.running);
    expect(report.wait).toBeGreaterThan(0);
  });

  it("moves to yesterday at midnight", () => {
    const { world, train } = line();
    run(world, 120);
    const trips = train.stats.today.trips;
    world.time = MINUTES_PER_DAY - 0.25;
    run(world, 0.25);
    expect(train.stats.yesterday.trips).toBe(trips);
    expect(train.stats.today.trips).toBe(0);
  });

  it("calls a line full when it leaves riders behind, and says to add seats", () => {
    const { world, a, train } = line();
    a.waiting.push({ count: SEATS_PER_CAR + 25, since: world.time, to: null, via: null });
    run(world, 2);
    const report = lineReport(world, train, "today");
    expect(train.stats.today.leftBehind).toBeGreaterThan(0);
    expect(report.health.tone).toBe("bad");
    expect(report.health.advice).toMatch(/add cars/i);
  });

  it("says when a train has no timetable or no route", () => {
    const { world, a } = line();
    const idle = unwrap(world.addTrain(unwrap(world.placeStation(20, 3, "x")).id, 1));
    expect(lineReport(world, idle, "today").health.label).toBe("No timetable");
    unwrap(world.setTimetable(idle.id, [{ stationId: a.id, dwell: 0, departures: [] }]));
    expect(lineReport(world, idle, "today").health.label).toBe("No route");
  });

  it("holds its verdict until the train has run its whole timetable", () => {
    const { world, train } = line();
    run(world, 5);
    expect(lineReport(world, train, "today").health.label).toBe("First run");
    run(world, 3 * 60);
    expect(lineReport(world, train, "today").health.label).not.toBe("First run");
  });

  it("measures a freight train's load where it loads, not where it drops", () => {
    const world = new World(40, 16);
    world.addTown("Westby", 4, 6, [world.index(4, 6)]);
    unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
    const drop = unwrap(world.placeStation(4, 10, "x", N));
    const pick = unwrap(world.placeStation(34, 10, "x", S));
    pick.stock = { ...emptyStock(), timber: 200, stone: 200 };
    const train = unwrap(world.addTrain(pick.id, 1, "freight"));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: pick.id, dwell: 1, departures: [], freight: "load" },
        { stationId: drop.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    run(world, 3 * 60);
    const report = lineReport(world, train, "today");
    expect(report.load).toBe(1);
    expect(report.carried).toBeGreaterThan(0);
    expect(report.health.tone).toBe("good");
  });
});

describe("the Lines table", () => {
  const line = (name: string, tone: Tone, figures: Partial<LineReport> = {}) => ({
    name,
    report: { carried: 0, load: null, wait: null, profit: 0, unit: "riders", ...figures, health: { tone, label: tone, advice: "" } } as LineReport,
  });

  it("puts lines needing a look first, the biggest losses first among them, then by name", () => {
    const lines = [
      line("Train 10", "good", { profit: 5000 }),
      line("Train 2", "warn", { profit: -100 }),
      line("Train 3", "bad", { profit: 900 }),
      line("Train 4", "warn", { profit: -9000 }),
      line("Train 1", "good", { profit: 5000 }),
      line("Train 5", "idle"),
    ];
    expect(lines.sort((a, b) => compareLines("attention", a, b)).map((l) => l.name)).toEqual(["Train 3", "Train 4", "Train 2", "Train 5", "Train 1", "Train 10"]);
  });

  it("sorts figures biggest first, with lines that have none last", () => {
    const lines = [line("A", "good", { wait: 12 }), line("B", "good"), line("C", "good", { wait: 70 })];
    expect(lines.sort((a, b) => compareLines("wait", a, b)).map((l) => l.name)).toEqual(["C", "A", "B"]);
    expect(lines.sort((a, b) => compareLines("name", a, b)).map((l) => l.name)).toEqual(["A", "B", "C"]);
  });

  it("shows a route by its ends and a wait in short", () => {
    expect(routeSummary(["Larkspur", "Dunmore", "Stonebridge", "Juniper Falls", "Ashford"])).toBe("Larkspur → Ashford · 5 stops");
    expect(routeSummary(["Ashford"])).toBe("Ashford");
    expect(routeSummary([])).toBe("No stops");
    expect([45, 60, 65, 130].map(shortMinutes)).toEqual(["45 min", "1h 00", "1h 05", "2h 10"]);
  });
});
