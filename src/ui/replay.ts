/**
 * A replay of the towns growing: the map's buildings put back as they stood on one day, then built up
 * again day by day from the growth log (src/sim/growthlog.ts) over a few seconds. Only the buildings
 * change: track, stations and businesses show as they are now. The HUD runs it with the clock stopped
 * and puts the map back exactly as it was when it ends.
 */
import { applyChanges } from "../sim/growthlog";
import { MINUTES_PER_DAY } from "../sim/time";
import type { World } from "../sim/world";

/** A whole replay lasts this long, in real milliseconds, however many days it covers. */
const REPLAY_MS = 10_000;
/** Each day's changes are shown in this many steps. */
const SLICES = 8;

/** Every day of building changes, with today's so far filed under the midnight they will be filed at. */
function growthDays(world: World): Array<{ day: number; changes: readonly number[] }> {
  const today = { day: Math.floor(world.time / MINUTES_PER_DAY) + 1, changes: world.growthToday };
  return world.growthToday.length > 0 ? [...world.growth, today] : world.growth;
}

/** Whether any building changed on the days after `fromDay` up to `toDay`: something to replay. */
export function hasGrowth(world: World, fromDay: number, toDay: number): boolean {
  return growthDays(world).some((g) => g.day > fromDay && g.day <= toDay && g.changes.length > 0);
}

export class Replay {
  private readonly before: { of: Int32Array; level: Uint8Array; use: Uint8Array };
  /** The changes each step applies, SLICES to a day, in order. */
  private readonly steps: number[][] = [];
  private started = -1;
  private applied = 0;

  /** Puts the buildings back as they stood at the end of `fromDay`, ready to play to the end of `toDay`. */
  constructor(
    private readonly world: World,
    private readonly fromDay: number,
    toDay: number,
  ) {
    this.before = { of: world.buildingOf.slice(), level: world.buildingLevel.slice(), use: world.buildingUse.slice() };
    const days = growthDays(world);
    // Back to how the map stood: every change since, newest first.
    for (let i = days.length - 1; i >= 0; i--) if (days[i]!.day > fromDay) applyChanges(world, days[i]!.changes, false);
    for (let day = fromDay + 1; day <= toDay; day++) {
      const changes = days.find((g) => g.day === day)?.changes ?? [];
      const quads = changes.length / 4;
      for (let s = 0; s < SLICES; s++) {
        const start = Math.round((quads * s) / SLICES) * 4;
        const end = Math.round((quads * (s + 1)) / SLICES) * 4;
        this.steps.push(changes.slice(start, end));
      }
    }
    world.buildingsVersion++;
  }

  /** Applies the changes due by now (performance.now()); false once finished. */
  tick(now: number): boolean {
    if (this.started < 0) this.started = now;
    const due = Math.min(this.steps.length, Math.floor(((now - this.started) / REPLAY_MS) * this.steps.length));
    if (due > this.applied) {
      for (; this.applied < due; this.applied++) applyChanges(this.world, this.steps[this.applied]!, true);
      this.world.buildingsVersion++;
    }
    return this.applied < this.steps.length;
  }

  /** The day being played. */
  get day(): number {
    return this.fromDay + 1 + Math.floor(Math.min(this.applied, this.steps.length - 1) / SLICES);
  }

  /** Puts the buildings back exactly as they were and bumps buildingsVersion. */
  restore(): void {
    this.world.buildingOf.set(this.before.of);
    this.world.buildingLevel.set(this.before.level);
    this.world.buildingUse.set(this.before.use);
    this.world.buildingsVersion++;
  }
}
