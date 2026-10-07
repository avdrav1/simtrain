import { describe, expect, it } from "vitest";
import { type ScoreEntry, acceptableScore, dailySeed, scoreSchema } from "../src/leaderboard/shared";
import { createRun } from "../src/sim/run";
import { deserializeWorld, serializeWorld } from "../src/sim/save";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

const entry = (fields: Partial<ScoreEntry>): ScoreEntry => ({
  day: "2026-10-07",
  seed: dailySeed("2026-10-07"),
  status: "won",
  score: 4_200_000,
  year: 5,
  cards: ["investor"],
  build: "local",
  ...fields,
});

describe("the daily run", () => {
  it("is the same map for everyone on a day, and another the next day", () => {
    const seed = dailySeed("2026-10-07");
    expect(dailySeed("2026-10-07")).toBe(seed);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThan(1_000_000);
    expect(dailySeed("2026-10-08")).not.toBe(seed);
  });

  it("takes scores for today's and yesterday's map only", () => {
    expect(acceptableScore(entry({}), "2026-10-07")).toBe(true);
    expect(acceptableScore(entry({}), "2026-10-08")).toBe(true);
    expect(acceptableScore(entry({}), "2026-10-09")).toBe(false);
    expect(acceptableScore(entry({ seed: dailySeed("2026-10-07") + 1 }), "2026-10-07")).toBe(false);
    // Across a month's end.
    const firstOfMonth = entry({ day: "2026-10-31", seed: dailySeed("2026-10-31") });
    expect(acceptableScore(firstOfMonth, "2026-11-01")).toBe(true);
  });

  it("refuses a completed run without a score, and a lost one with one", () => {
    expect(scoreSchema.safeParse(entry({})).success).toBe(true);
    expect(scoreSchema.safeParse(entry({ score: null })).success).toBe(false);
    expect(scoreSchema.safeParse(entry({ status: "lost", score: 100 })).success).toBe(false);
    expect(scoreSchema.safeParse(entry({ status: "lost", score: null, year: 2 })).success).toBe(true);
  });

  it("is always at heat 0, and is saved as the day's run", () => {
    const world = createRun(9, { daily: "2026-10-07", heat: 3 });
    expect(world.run!.heat).toBe(0);
    expect(world.run!.daily).toBe("2026-10-07");
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    expect(unwrap(deserializeWorld(data)).run).toEqual(world.run);
    delete data.run.daily;
    delete data.run.heat;
    const old = unwrap(deserializeWorld(data)).run!;
    expect(old.daily).toBeNull();
    expect(old.heat).toBe(0);
  });
});
