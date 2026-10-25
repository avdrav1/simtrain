import { describe, expect, it } from "vitest";
import { BLACK, ENGINE_LOOKS, ENGINE_SLOT, engineBoxes, engineProfile, engineWheels, wheelGroups } from "../src/render/engines";
import { ENGINE_OUTLINE, PANEL_BG, contrast, enginePaint } from "../src/ui/engine";
import { ENGINE_NAMES, VETERAN_MILES, engineLabel, formatMiles, issueEngine, milesText, nameEngine } from "../src/sim/engines";
import { MODELS, type ModelId } from "../src/sim/models";
import { serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY, YEAR_DAYS } from "../src/sim/time";
import { type Train, createTrainAt } from "../src/sim/train";
import { E, N } from "../src/sim/dir";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

const IDS = Object.keys(MODELS) as ModelId[];

/** Two towns with a station each, 10 tiles apart along a straight line. */
function line() {
  const world = new World(30, 16);
  world.addTown("Westby", 4, 6, [world.index(4, 6)]);
  world.addTown("Eastby", 18, 6, [world.index(18, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 20, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(17, 10, "x"));
  world.money = 50_000_000;
  return { world, a, b };
}

function runBetween(world: World, train: Train, a: number, b: number): void {
  unwrap(world.setTimetable(train.id, [{ stationId: a, dwell: 0, departures: [] }, { stationId: b, dwell: 0, departures: [] }]));
}

/**
 * How far the head moved in one step, from where the segment it was on before ended up: whole
 * segments entered since plus the change in progress. A turn at a platform end leaves the train where
 * it stood, so there the old tail is the segment to look for.
 */
function headAdvance(before: { path: Train["path"]; progress: number; cars: number }, train: Train): number {
  const i = train.path.indexOf(before.path[0]!);
  if (i >= 0) return i + train.progress - before.progress;
  const tail = before.path[before.cars - 1]!;
  const j = train.path.findIndex((s) => s.tile === tail.tile && s.entry === tail.exit);
  expect(j).toBeGreaterThanOrEqual(0);
  expect(before.progress).toBeCloseTo(1);
  return j + train.progress - 1;
}

describe("engine looks", () => {
  it("cover every model, with wheels from its wheel arrangement", () => {
    for (const id of IDS) {
      expect(ENGINE_LOOKS[id]).toBeDefined();
      const groups = wheelGroups(MODELS[id].wheels);
      expect(groups).not.toBeNull();
      const [l, d, t] = MODELS[id].wheels.split("-").map(Number);
      expect(groups).toEqual({ leading: l, driving: d, trailing: t });
    }
    expect(wheelGroups("4-6-2")).toEqual({ leading: 4, driving: 6, trailing: 2 });
    expect(wheelGroups("0-8-0")).toEqual({ leading: 0, driving: 8, trailing: 0 });
    expect(wheelGroups("Bo-Bo")).toBeNull();
  });

  it("draw each model side on, inside its box, with a wheel a side for each pair and two under the tender", () => {
    for (const id of IDS) {
      const parts = engineProfile(id);
      const g = wheelGroups(MODELS[id].wheels)!;
      expect(parts.filter((p) => p.kind === "circle")).toHaveLength((g.leading + g.driving + g.trailing) / 2 + 2);
      expect(ENGINE_LOOKS[id].boiler === "vertical").toBe(id === "grasshopper");
      expect(ENGINE_LOOKS[id].cab === "camelback").toBe(id === "camel");
      for (const p of parts) {
        const [x0, y0, x1, y1] =
          p.kind === "rect"
            ? [p.x, p.y, p.x + p.w, p.y + p.h]
            : p.kind === "circle"
              ? [p.cx - p.r, p.cy - p.r, p.cx + p.r, p.cy + p.r]
              : [Math.min(...p.points.filter((_, i) => i % 2 === 0)), Math.min(...p.points.filter((_, i) => i % 2 === 1)), Math.max(...p.points.filter((_, i) => i % 2 === 0)), Math.max(...p.points.filter((_, i) => i % 2 === 1))];
        expect(x0, `${id} part`).toBeGreaterThanOrEqual(0);
        expect(y0, `${id} part`).toBeGreaterThanOrEqual(0);
        expect(x1, `${id} part`).toBeLessThanOrEqual(100);
        expect(y1, `${id} part`).toBeLessThanOrEqual(40);
      }
    }
  });

  it("keep an edge in their pictures on the dark panel, the black engines included", () => {
    expect(contrast(ENGINE_OUTLINE, PANEL_BG)).toBeGreaterThanOrEqual(3);
    for (const id of IDS) {
      const paint = enginePaint(id, 0xe07b39);
      const outlined = paint.filter((p) => p.outline);
      // Every dark part (bar wheels, which have a rim) is drawn first with a light outline.
      for (const p of paint.filter((q) => !q.outline && q.part.kind !== "circle" && contrast(q.fill, PANEL_BG) < 2.5)) {
        expect(outlined.some((o) => o.part === p.part), `${id} ${p.part.fill}`).toBe(true);
      }
      expect(paint.findIndex((p) => !p.outline)).toBe(outlined.length);
      if (ENGINE_LOOKS[id].boilerColor === BLACK) expect(outlined.some((o) => o.part.fill === "boiler"), id).toBe(true);
    }
  });

  it("keep the engine on the map within its slot at the head, plainer zoomed out", () => {
    for (const id of IDS) {
      for (const detail of ["full", "mid", "simple"] as const) {
        for (const b of engineBoxes(id, detail)) {
          expect(b.s0).toBeGreaterThanOrEqual(0);
          expect(b.s1).toBeLessThanOrEqual(ENGINE_SLOT + 1e-9);
          expect(b.s1).toBeGreaterThan(b.s0);
          expect(b.z1).toBeGreaterThan(b.z0);
        }
      }
      expect(engineBoxes(id, "simple")).toHaveLength(2);
      expect(engineBoxes(id, "mid").length).toBeLessThanOrEqual(engineBoxes(id, "full").length);
      const g = wheelGroups(MODELS[id].wheels)!;
      expect(engineWheels(id)).toHaveLength((g.leading + g.driving + g.trailing) / 2 + 2);
      expect(engineWheels(id).every((w) => w.s >= 0 && w.s <= ENGINE_SLOT)).toBe(true);
    }
    // Even a one-car train has room for its car behind the engine.
    expect(ENGINE_SLOT).toBeLessThan(1);
  });
});

describe("engines", () => {
  it("are named the same way for the same map and number, without changing the map", () => {
    const { world, a } = line();
    const before = JSON.stringify(serializeWorld(world));
    expect(nameEngine(world, 7, null)).toBe(nameEngine(world, 7, null));
    expect(nameEngine(world, 7, a.townId)).toBe(nameEngine(world, 7, a.townId));
    expect(JSON.stringify(serializeWorld(world))).toBe(before);
  });

  it("are named after their home town only when they have one", () => {
    const { world, a } = line();
    const homeless = Array.from({ length: 200 }, (_, no) => nameEngine(world, no + 1, null));
    expect(homeless.every((n) => !n.startsWith("City of"))).toBe(true);
    const homed = Array.from({ length: 200 }, (_, no) => nameEngine(world, no + 1, a.townId));
    expect(homed.some((n) => n === "City of Westby")).toBe(true);
  });

  it("never share a name on the line, even past the last name on the list", () => {
    const { world, a } = line();
    for (let i = 0; i < 60; i++) {
      const train = createTrainAt(1000 + i, 0, 1, "passenger", [world.index(30, 0)], E, "american");
      issueEngine(world, train, i % 2 ? a.townId : null);
      world.trains.push(train);
    }
    const names = world.trains.map((t) => t.engine.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n) => ENGINE_NAMES.includes(n))).toHaveLength(ENGINE_NAMES.length);
    expect(world.nextEngineNo).toBe(61);
  });

  it("are issued with every train, numbered in turn, with no miles", () => {
    const { world, a, b } = line();
    world.time = 3 * MINUTES_PER_DAY + 30;
    const first = unwrap(world.addTrain(a.id, 1));
    const second = unwrap(world.addTrain(b.id, 2));
    expect(first.engine).toMatchObject({ no: 1, since: world.time, home: a.townId, miles: 0 });
    expect(second.engine.no).toBe(2);
    expect(first.engine.name).not.toBe("");
    expect(engineLabel(first.engine)).toBe(`No. 1 ${first.engine.name}`);
  });

  it("count the miles the train runs, a mile a tile, and none while it waits or is broken down", () => {
    const { world, a, b } = line();
    const train = unwrap(world.addTrain(a.id, 2));
    runBetween(world, train, a.id, b.id);
    let moved = 0;
    for (let t = 0; t < 3 * 60; t += 0.25) {
      const before = { path: [...train.path], progress: train.progress, cars: train.cars };
      const miles = train.engine.miles;
      world.step(0.25);
      const step = headAdvance(before, train);
      expect(train.engine.miles - miles).toBeCloseTo(step, 6);
      moved += step;
    }
    expect(moved).toBeGreaterThan(50);
    expect(Math.abs(train.engine.miles - moved)).toBeLessThan(0.01 * moved);

    // Broken down: it stands still, and so do its miles.
    train.brokenUntil = world.time + 60;
    const broken = train.engine.miles;
    for (let t = 0; t < 59; t += 1) world.step(1);
    expect(train.engine.miles).toBe(broken);
  });

  it("run no miles while held up by another train", () => {
    const { world, a, b } = line();
    // A train standing at the far platform with nowhere to go holds up the one coming.
    unwrap(world.addTrain(b.id, 1));
    const train = unwrap(world.addTrain(a.id, 1));
    runBetween(world, train, a.id, b.id);
    let guard = 0;
    while (train.status !== "blocked" && guard++ < 2_000) world.step(0.25);
    expect(train.status).toBe("blocked");
    const miles = train.engine.miles;
    for (let t = 0; t < 60; t += 1) world.step(1);
    expect(train.status).toBe("blocked");
    expect(train.engine.miles).toBe(miles);
  });

  it("run enough in a year that a busy engine is a veteran in a few years", () => {
    const { world, a, b } = line();
    const passenger = unwrap(world.addTrain(a.id, 2, "passenger", "american"));
    runBetween(world, passenger, a.id, b.id);
    const yard = new World(30, 16);
    yard.addTown("Westby", 4, 6, [yard.index(4, 6)]);
    yard.addTown("Eastby", 18, 6, [yard.index(18, 6)]);
    yard.startYear = 1870;
    unwrap(yard.layTrack(World.trackPath(2, 10, 20, 10)));
    const fa = unwrap(yard.placeStation(4, 10, "x", N));
    const fb = unwrap(yard.placeStation(17, 10, "x", N));
    yard.money = 50_000_000;
    const freight = unwrap(yard.addTrain(fa.id, 2, "freight", "consolidation"));
    runBetween(yard, freight, fa.id, fb.id);
    const year = YEAR_DAYS * MINUTES_PER_DAY;
    while (world.time < year) world.step(1);
    while (yard.time < year) yard.step(1);
    console.log(`A year's miles: passenger American ${Math.round(passenger.engine.miles)}, freight Consolidation ${Math.round(freight.engine.miles)}`);
    // With no dwell, a shuttle runs nearly all day: about the most any American can run in a year.
    expect(passenger.engine.miles).toBeGreaterThan(3_000);
    expect(passenger.engine.miles).toBeLessThan(MODELS.american.speed * year);
    expect(freight.engine.miles).toBeGreaterThan(0);
    expect(freight.engine.miles).toBeLessThan(passenger.engine.miles);
    // So even the busiest engine takes a year and a half to be a Veteran, and a busy one no more than six.
    const years = VETERAN_MILES / passenger.engine.miles;
    expect(years).toBeGreaterThan(1.5);
    expect(years).toBeLessThan(6);
  });

  it("stay with an overhaul, and are replaced with a change of model", () => {
    const { world, a } = line();
    world.startYear = 1850;
    const train = unwrap(world.addTrain(a.id, 1, "passenger", "american"));
    train.engine.miles = 1_234;
    const engine = { ...train.engine };
    world.time += 2 * YEAR_DAYS * MINUTES_PER_DAY;
    unwrap(world.overhaulTrain(train.id));
    expect(train.engine).toEqual(engine);
    unwrap(world.changeModel(train.id, "ten_wheeler"));
    expect(train.engine.no).toBe(engine.no + 1);
    expect(train.engine.name).not.toBe("");
    expect(train.engine.miles).toBe(0);
    expect(train.engine.since).toBe(world.time);
    // An engine with few miles goes without a word.
    expect(world.news.filter((n) => /retires/.test(n.text))).toEqual([]);
  });

  it("see a veteran off when it is sold or replaced", () => {
    const { world, a, b } = line();
    world.startYear = 1850;
    const first = unwrap(world.addTrain(a.id, 1, "passenger", "american"));
    first.engine.miles = VETERAN_MILES + 1_500;
    const label = engineLabel(first.engine);
    unwrap(world.changeModel(first.id, "ten_wheeler"));
    expect(world.news.map((n) => n.text)).toContain(`${label} retires after 31,500 miles`);
    const second = unwrap(world.addTrain(b.id, 1, "passenger", "american"));
    second.engine.miles = VETERAN_MILES;
    unwrap(world.removeTrain(second.id));
    expect(world.news.filter((n) => /retires after [\d,]+ miles/.test(n.text))).toHaveLength(2);
  });

  it("aren't given back by Undo: the number stays used, and nothing is said", () => {
    const { world, a } = line();
    const train = unwrap(world.addTrain(a.id, 1));
    expect(train.engine.no).toBe(1);
    unwrap(world.undo());
    expect(world.trains).toHaveLength(0);
    expect(world.nextEngineNo).toBe(2);
    expect(world.news).toEqual([]);
    expect(unwrap(world.addTrain(a.id, 1)).engine.no).toBe(2);
  });
});

describe("Engine miles as shown", () => {
  it("count whole miles with thousands separators", () => {
    expect(formatMiles(0.6)).toBe("0");
    expect(formatMiles(31_240.9)).toBe("31,240");
  });

  it("say one mile, not one miles", () => {
    expect(milesText(0)).toBe("0 miles");
    expect(milesText(1)).toBe("1 mile");
    expect(milesText(1.8)).toBe("1 mile");
    expect(milesText(2)).toBe("2 miles");
    expect(milesText(31_240)).toBe("31,240 miles");
  });
});
