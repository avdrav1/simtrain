/**
 * Smooth train motion on screen. The sim moves trains in fixed steps of game time (a quarter of a
 * game minute, eight a second at 1×), so drawn as the sim leaves them a train would stand still for
 * several frames and then jump. Instead each train is drawn part of the way from where it stood
 * before the latest step to where it stands now, by how far real time has got towards the next step.
 * That draws trains one step behind the sim; nothing of the sim's state is touched.
 *
 * Pure: no PixiJS here, so it can be tested on its own.
 */
import { flip } from "../sim/route";
import type { Seg } from "../sim/route";
import { CAR_LENGTH, type Train } from "../sim/train";

const EPS = 1e-9;
/** Further than this, in tiles, between one step and the next is a jump (a train put back on the map), not running. */
const MAX_GAP = 2;

/** Where a train stands: the segments under it, head first, and how far along the first its head is. */
export interface Pose {
  path: readonly Seg[];
  progress: number;
}

/** A train's way between two steps: the segments from its head now back past its tail before, and how far it ran. */
export interface Run {
  path: readonly Seg[];
  progress: number;
  gap: number;
}

function sameSeg(a: Seg, b: Seg): boolean {
  return a.tile === b.tile && a.entry === b.entry && a.exit === b.exit;
}

/** The train turned round where it stands: its tail becomes its head (as `reversed` in the sim). */
function turned(pose: Pose, length: number): Pose {
  const k = pose.path.length - 1;
  const tail = Math.min(1, Math.max(0, pose.progress + k - length));
  return { path: pose.path.map(flip).reverse(), progress: 1 - tail };
}

/** How far the head now is ahead of `before`'s head along `now`'s path, and where that head is in it; null if not on it. */
function along(before: Pose, now: Pose): { at: number; gap: number } | null {
  const head = before.path[0];
  if (!head) return null;
  for (let i = 0; i < now.path.length; i++) {
    if (!sameSeg(now.path[i]!, head)) continue;
    const gap = now.progress + i - before.progress;
    return gap >= -EPS ? { at: i, gap: Math.max(0, gap) } : null;
  }
  return null;
}

/**
 * The way a train ran in one step, from `before` to `now`, for drawing it in between; null when it
 * didn't run (it stood, or was moved by hand or put back on the map), so it is drawn where it is.
 * A train that changed ends during the step counts from where it stood, turned round: one that set
 * off back from rest runs on smoothly, and one that ran on past where it turned is drawn where it is.
 */
export function runBetween(before: Pose, now: Pose, cars: number): Run | null {
  let from = before;
  let found = along(from, now);
  if (!found) {
    from = turned(before, cars * CAR_LENGTH);
    found = along(from, now);
  }
  if (!found || found.gap <= EPS || found.gap > MAX_GAP) return null;
  // Ahead of where the head was, the segments it has run onto since; behind, the train as it stood.
  return { path: [...now.path.slice(0, found.at), ...from.path], progress: now.progress, gap: found.gap };
}

/** Where to draw the train `fraction` (0 to 1) of the way through its run: 0 is where it stood, 1 where it is now. */
export function poseAlong(run: Run, fraction: number): Pose {
  const back = (1 - Math.min(1, Math.max(0, fraction))) * run.gap;
  if (back <= run.progress) return { path: run.path, progress: run.progress - back };
  const i = Math.min(run.path.length - 1, Math.ceil(back - run.progress - EPS));
  return { path: run.path.slice(i), progress: Math.max(0, run.progress + i - back) };
}

interface Snapshot {
  /** Before the step: a copy, since the sim adds segments to a train's path in place. */
  before: Pose;
  /** Just after the step, to tell whether anything has moved the train since (Back up, a change of cars). */
  head: Seg | undefined;
  progress: number;
  length: number;
  cars: number;
  run: Run | null | undefined;
  /** The train as drawn: its own fields, but path and progress for the moment drawn. */
  view: Train | null;
}

/** Remembers each train's place before the frame's last sim step, and draws it between that and now. */
export class TrainMotion {
  /** How far real time has got from the last step to the next, 0 to 1. */
  fraction = 1;
  private snaps = new WeakMap<Train, Snapshot>();

  /** Just before the frame's last sim step. */
  before(trains: Iterable<Train>): void {
    for (const t of trains) {
      if (t.status === "away") {
        this.snaps.delete(t);
        continue;
      }
      this.snaps.set(t, { before: { path: t.path.slice(), progress: t.progress }, head: undefined, progress: NaN, length: -1, cars: t.cars, run: undefined, view: null });
    }
  }

  /** Just after it. A train with no snapshot from before (new, or back on the map) is drawn where it is. */
  after(trains: Iterable<Train>): void {
    for (const t of trains) {
      const s = this.snaps.get(t);
      if (!s) continue;
      if (t.status === "away") {
        this.snaps.delete(t);
        continue;
      }
      s.head = t.path[0];
      s.progress = t.progress;
      s.length = t.path.length;
    }
  }

  /** `train` as it should be drawn this frame: the train itself, or a stand-in with the path and progress in between. */
  drawn(train: Train): Train {
    const s = this.snaps.get(train);
    if (!s || this.fraction >= 1) return train;
    if (train.path[0] !== s.head || train.progress !== s.progress || train.path.length !== s.length || train.cars !== s.cars) {
      // Moved by something other than a step since: draw it where it is, and forget the step.
      this.snaps.delete(train);
      return train;
    }
    if (s.run === undefined) s.run = runBetween(s.before, train, train.cars);
    if (!s.run) return train;
    const pose = poseAlong(s.run, this.fraction);
    const view = s.view ?? (s.view = Object.create(train) as Train);
    view.path = pose.path as Seg[];
    view.progress = pose.progress;
    return view;
  }
}
