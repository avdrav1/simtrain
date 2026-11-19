import { describe, expect, it } from "vitest";
import { TrainMotion, poseAlong, runBetween, type Pose } from "../src/render/motion";
import type { Seg } from "../src/sim/route";
import { serializeWorld } from "../src/sim/save";
import { type Train, pointBehindHead, reversed } from "../src/sim/train";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

const WIDTH = 10;
/** Straight east along row 0: tile x, entered from the west (3), left to the east (1). */
const east = (x: number): Seg => ({ tile: x, entry: 3, exit: 1 });
const at = (pose: Pose, cars: number, s: number) => pointBehindHead(WIDTH, { ...pose, cars } as Train, s);
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe("drawing a train between sim steps", () => {
  it("runs from where it stood to where it is, along the track", () => {
    const before = { path: [east(4), east(3), east(2), east(1)], progress: 0.9 };
    const now = { path: [east(5), east(4), east(3), east(2)], progress: 0.15 };
    const run = runBetween(before, now, 3)!;
    expect(run.gap).toBeCloseTo(0.25);
    // At the start every point of the train is where it was; at the end, where it is.
    for (const s of [0, 0.5, 1.7, 3]) {
      expect(near(at(poseAlong(run, 0), 3, s), at(before, 3, s))).toBeLessThan(1e-9);
      expect(near(at(poseAlong(run, 1), 3, s), at(now, 3, s))).toBeLessThan(1e-9);
    }
    // Halfway, the head is halfway, and the tail still on track (not bunched up at the last segment).
    expect(at(poseAlong(run, 0.5), 3, 0).x).toBeCloseTo(5.025);
    expect(at(poseAlong(run, 0.5), 3, 3).x).toBeCloseTo(2.025);
    // Further each time, never back.
    let last = -Infinity;
    for (let f = 0; f <= 1; f += 0.05) {
      const x = at(poseAlong(run, f), 3, 0).x;
      expect(x).toBeGreaterThan(last);
      last = x;
    }
  });

  it("draws a train where it is when it stood, jumped, or ran off its path", () => {
    const pose = { path: [east(4), east(3), east(2)], progress: 0.5 };
    expect(runBetween(pose, { ...pose }, 2)).toBeNull();
    expect(runBetween(pose, { path: [east(8), east(7), east(6)], progress: 0.5 }, 2)).toBeNull();
    // Further than a step can take it.
    expect(runBetween({ path: [east(2), east(1), east(0)], progress: 0.5 }, { path: [east(6), east(5), east(4)], progress: 0.5 }, 2)).toBeNull();
    // Backwards along the same path.
    expect(runBetween(pose, { ...pose, progress: 0.3 }, 2)).toBeNull();
  });

  it("sets off smoothly the other way from rest", () => {
    const train = { path: [east(4), east(3), east(2)], progress: 1, cars: 2 } as Train;
    const turned = reversed(train);
    const now = { path: turned.path, progress: turned.progress + 0.2 };
    const run = runBetween(train, now, 2)!;
    expect(run.gap).toBeCloseTo(0.2);
    // At the start the turned train covers exactly where it stood.
    const start = poseAlong(run, 0);
    expect(near(at(start, 2, 0), at(train, 2, 2))).toBeLessThan(1e-9);
    expect(near(at(start, 2, 2), at(train, 2, 0))).toBeLessThan(1e-9);
  });

  it("forgets a step when the train has been moved since", () => {
    const train = { path: [east(4), east(3), east(2)], progress: 0.5, cars: 2, status: "running" } as Train;
    const motion = new TrainMotion();
    motion.before([train]);
    train.progress = 0.75;
    motion.after([train]);
    motion.fraction = 0.5;
    expect(motion.drawn(train).progress).toBeCloseTo(0.625);
    expect(train.progress).toBe(0.75);
    // Put elsewhere outside a step (Back up): drawn where it now is.
    train.progress = 0.2;
    expect(motion.drawn(train)).toBe(train);
  });

  it("glides down a real line and sets off back, and leaves the sim exactly as it was", () => {
    const build = () => {
      const world = new World(30, 20);
      unwrap(world.layTrack(World.trackPath(2, 5, 20, 5)));
      unwrap(world.layTrack(World.trackPath(20, 5, 20, 16)));
      const a = unwrap(world.placeStation(4, 5, "x"));
      const b = unwrap(world.placeStation(20, 14, "y"));
      const train = unwrap(world.addTrain(a.id, 3));
      unwrap(world.setTimetable(train.id, [{ stationId: b.id, dwell: 0, departures: [] }, { stationId: a.id, dwell: 0, departures: [] }]));
      return { world, train };
    };
    const plain = build();
    const drawn = build();
    const motion = new TrainMotion();
    const step = 0.25;
    // 1× at 60 fps: 2 game minutes a second.
    const perFrame = 2 / 60;
    let pending = 0;
    let prev: { mid: { x: number; y: number }; ends: Array<{ x: number; y: number }> } | null = null;
    let worst = 0;
    let farthest = 0;
    let backHome = false;
    let dwelt = false;
    let leftAt = Infinity;
    const length = drawn.train.cars;
    for (let frame = 0; frame < 60 * 60; frame++) {
      pending += perFrame;
      while (pending >= step) {
        const last = pending < 2 * step;
        if (last) motion.before(drawn.world.trains);
        drawn.world.step(step);
        if (last) motion.after(drawn.world.trains);
        plain.world.step(step);
        pending -= step;
      }
      motion.fraction = pending / step;
      const view = motion.drawn(drawn.train);
      const pt = (s: number) => pointBehindHead(drawn.world.width, view, s);
      const now = { mid: pt(length / 2), ends: [pt(0), pt(length)] };
      if (prev) {
        // The ends may swap when the train turns round, so match each end with the nearer of the two.
        const endMove = Math.max(...now.ends.map((e) => Math.min(near(e, prev!.ends[0]!), near(e, prev!.ends[1]!))));
        // Down the line, the turn at the far end, and the first stretch back. (Further on, the sim
        // itself sets the train a tile back after a turn: see the report on C-27.)
        if (frame < leftAt + 20) worst = Math.max(worst, near(now.mid, prev.mid), endMove);
      }
      if (drawn.train.status === "dwelling") dwelt = true;
      else if (dwelt && leftAt === Infinity) leftAt = frame;
      prev = now;
      farthest = Math.max(farthest, now.ends[0]!.y);
      if (farthest > 13 && now.ends[0]!.x < 6) backHome = true;
    }
    // A step runs at most about a quarter of a tile; a frame is an eighth of a step or so.
    expect(worst).toBeLessThan(0.06);
    // It ran down to the far end (some 20 tiles) before it turned.
    expect(leftAt).toBeGreaterThan(600);
    // It went down the line and back, turning at each end.
    expect(farthest).toBeGreaterThan(13);
    expect(backHome).toBe(true);
    expect(JSON.stringify(serializeWorld(drawn.world))).toBe(JSON.stringify(serializeWorld(plain.world)));
  });
});
