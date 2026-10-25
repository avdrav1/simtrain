import { beforeEach, describe, expect, it } from "vitest";
import { CARDS, CARD_IDS, HEAT_TARGETS, NO_MODS, RUN_YEARS, cardMods, drawOffer } from "../src/sim/cards";
import { createRun } from "../src/sim/run";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { MINUTES_PER_DAY, YEAR_DAYS } from "../src/sim/time";
import { World } from "../src/sim/world";
import { bestRunScore, dailyEntry, recordDailyEnd, recordRunScore, unlockHeat, unlockedHeat } from "../src/ui/progress";
import { scenarioQuery } from "../src/ui/scenario";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function advance(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/** A run with its first card taken and the connect goal behind it, so its years are judged. */
function runUnderWay(): World {
  const world = createRun(5);
  unwrap(world.pickCard(world.run!.offer![0]!));
  world.goal!.status = "won";
  return world;
}

const HARD = { netWorth: 1e12, riders: 1e9 };
/** Meets net worth and riders; the served-towns target fails with no town served. */
const EASY = { netWorth: -1e12, riders: 0 };

describe("card modifiers", () => {
  it("change nothing without cards, multiply together, and switch on if any card does", () => {
    expect(cardMods([])).toEqual(NO_MODS);
    expect(cardMods(["season-tickets", "express-fares"]).fares).toBe(1.2 * 1.35);
    expect(cardMods(["boomtowns"]).fairFullPace).toBe(true);
  });

  it("add a combo's modifiers when both its cards are held", () => {
    expect(cardMods(["boomtowns"]).storeyCost).toBe(1);
    expect(cardMods(["boomtowns", "builders-merchant"]).storeyCost).toBe(0.6 * 0.8);
  });

  it("ask more of each year's targets at each heat", () => {
    expect(cardMods([], 2).targets).toBe(1 + 2 * HEAT_TARGETS);
    expect(cardMods(["bond-issue"], 1).targets).toBeCloseTo(1.3 * (1 + HEAT_TARGETS));
  });
});

describe("card offers", () => {
  it("are one of each kind, the same for the same seed and cards, and never a card already taken", () => {
    const offer = drawOffer(7, []);
    expect(drawOffer(7, [])).toEqual(offer);
    expect(offer.map((id) => CARDS[id].kind)).toEqual(["perk", "policy", "problem"]);
    const taken = [...offer];
    const next = drawOffer(7, taken);
    expect(next.map((id) => CARDS[id].kind)).toEqual(["perk", "policy", "problem"]);
    for (const id of next) expect(taken).not.toContain(id);
  });

  it("differ between maps", () => {
    const firsts = new Set(Array.from({ length: 20 }, (_, i) => drawOffer(i + 1, []).join(",")));
    expect(firsts.size).toBeGreaterThan(1);
  });

  it("offer rare cards less often than the rest", () => {
    const times = new Map<string, number>();
    for (let seed = 1; seed <= 2000; seed++) for (const id of drawOffer(seed, [])) times.set(id, (times.get(id) ?? 0) + 1);
    const perks = CARD_IDS.filter((id) => CARDS[id].kind === "perk");
    const rare = perks.filter((id) => CARDS[id].rare);
    const common = perks.filter((id) => !CARDS[id].rare);
    expect(rare.length).toBeGreaterThan(0);
    for (const r of rare) for (const c of common) expect(times.get(r) ?? 0).toBeLessThan(times.get(c) ?? 0);
  });
});

describe("a run", () => {
  it("stands still until a card is picked, and pays a deal's money in", () => {
    const world = createRun(5);
    const offer = world.run!.offer!;
    expect(offer).toHaveLength(3);
    const time = world.time;
    world.step(0.25);
    expect(world.time).toBe(time);
    const notOffered = CARD_IDS.find((id) => !offer.includes(id))!;
    expect(world.pickCard(notOffered).ok).toBe(false);
    const money = world.money!;
    const deal = offer[2]!;
    unwrap(world.pickCard(deal));
    expect(world.money).toBe(money + CARDS[deal].grant);
    expect(world.run!.offer).toBeNull();
    expect(world.run!.cards).toEqual([deal]);
    world.step(0.25);
    expect(world.time).toBe(time + 0.25);
  });

  it("is over when a year closes with fewer than two targets met", () => {
    const world = runUnderWay();
    world.time = YEAR_DAYS * MINUTES_PER_DAY - 0.25;
    world.yearTargets = { year: 1, ...HARD };
    world.step(0.25);
    expect(world.run!.status).toBe("lost");
    expect(world.run!.reason).toBe("targets");
    expect(world.run!.offer).toBeNull();
  });

  it("offers the next cards when a year closes with two targets met, and waits for the pick", () => {
    const world = runUnderWay();
    world.time = YEAR_DAYS * MINUTES_PER_DAY - 0.25;
    world.yearTargets = { year: 1, ...EASY };
    world.step(0.25);
    expect(world.run!.status).toBe("playing");
    expect(world.run!.offer).toHaveLength(3);
    const time = world.time;
    world.step(0.25);
    expect(world.time).toBe(time);
  });

  it("is complete at the close of its last year, scored by net worth", () => {
    const world = runUnderWay();
    world.time = RUN_YEARS * YEAR_DAYS * MINUTES_PER_DAY - 0.25;
    world.yearTargets = { year: RUN_YEARS, ...EASY };
    world.step(0.25);
    expect(world.run!.status).toBe("won");
    expect(world.run!.offer).toBeNull();
    expect(world.run!.score).toBe(Math.round(world.netWorth()!));
  });

  it("is over when the company goes bankrupt", () => {
    const world = runUnderWay();
    world.money = -1;
    world.time = MINUTES_PER_DAY - 0.25;
    advance(world, MINUTES_PER_DAY + 0.5);
    expect(world.run!.status).toBe("lost");
    expect(world.run!.reason).toBe("bankrupt");
    expect(world.run!.offer).toBeNull();
  });

  it("brings no panics, new-engine offers or steel rails cards, start to finish", () => {
    for (const world of [runUnderWay(), createRun(9, { daily: "2026-10-07" })]) {
      world.goal!.status = "won";
      while (world.run!.status === "playing") {
        if (world.run!.offer) unwrap(world.pickCard(world.run!.offer[0]!));
        world.yearTargets = { year: Math.floor(world.time / MINUTES_PER_DAY / YEAR_DAYS) + 1, ...EASY };
        world.step(60);
      }
      expect(world.run!.status).toBe("won");
      expect(world.era.beats).toEqual([]);
      expect(world.era.since).toBeNull();
    }
  });
});

describe("cards in play", () => {
  it("cut upkeep with Track gang, and raise tax with Boomtowns", () => {
    const upkeep = (cards: Array<(typeof CARD_IDS)[number]> | null) => {
      const world = new World(30, 12);
      world.money = 1_000_000;
      unwrap(world.layTrack(World.trackPath(2, 6, 20, 6)));
      if (cards) world.run = { seed: 1, cards, offer: null, status: "playing", reason: null, endedAt: null, score: null, daily: null, heat: 0 };
      world.time = MINUTES_PER_DAY - 0.25;
      advance(world, 0.5);
      return world.ledger.yesterday.upkeep;
    };
    const plain = upkeep(null);
    expect(plain).toBeGreaterThan(0);
    expect(upkeep(["track-gang"])).toBe(Math.round(plain * 0.7));

    const world = new World(20, 10);
    world.run = { seed: 1, cards: ["boomtowns"], offer: null, status: "playing", reason: null, endedAt: null, score: null, daily: null, heat: 0 };
    expect(world.taxRate()).toBeCloseTo(0.45);
  });
});

describe("saving a run", () => {
  it("keeps the run, and loads games saved before runs as no run", () => {
    const world = new World(20, 10);
    world.money = 5_000;
    world.run = {
      seed: 9,
      cards: ["investor"],
      offer: ["season-tickets", "boomtowns", "land-rent"],
      status: "playing",
      reason: null,
      endedAt: null,
      score: null,
      daily: null,
      heat: 2,
    };
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    expect(unwrap(deserializeWorld(data)).run).toEqual(world.run);
    delete data.run;
    expect(unwrap(deserializeWorld(data)).run).toBeNull();
  });
});

describe("run links and best score", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    } as Storage;
  });

  it("starts a run on its map alone, with no cheats, size or islands", () => {
    expect(scenarioQuery({ mode: "run", seed: 7, money: "free", cheat: true, size: "large", islands: true }, () => 42)).toBe("?run&seed=7");
  });

  it("keeps only the best score", () => {
    expect(bestRunScore()).toBeNull();
    expect(recordRunScore(100)).toBe(true);
    expect(recordRunScore(50)).toBe(false);
    expect(bestRunScore()).toBe(100);
  });

  it("keeps a best for each heat, reading a browser's best from before heat as heat 0's", () => {
    localStorage.setItem("simtrain.runs", JSON.stringify({ best: 100 }));
    expect(bestRunScore(0)).toBe(100);
    expect(bestRunScore(1)).toBeNull();
    expect(recordRunScore(80, 1)).toBe(true);
    expect(bestRunScore(0)).toBe(100);
    expect(bestRunScore(1)).toBe(80);
  });

  it("opens harder heats as runs are completed, never closing one", () => {
    expect(unlockedHeat()).toBe(0);
    unlockHeat(2);
    expect(unlockedHeat()).toBe(2);
    unlockHeat(1);
    expect(unlockedHeat()).toBe(2);
  });

  it("counts the first finished daily run of a day as its entry, and no other", () => {
    const end = { day: "2026-10-07", status: "won" as const, score: 5_000_000, year: 5, cards: [] };
    expect(recordDailyEnd(end)).toBe(true);
    expect(recordDailyEnd({ ...end, score: 9_000_000 })).toBe(false);
    expect(dailyEntry("2026-10-07")!.score).toBe(5_000_000);
    expect(dailyEntry("2026-10-08")).toBeNull();
    expect(recordDailyEnd({ ...end, day: "2026-10-08" })).toBe(true);
    // Yesterday's run finished today doesn't replace today's entry.
    expect(recordDailyEnd(end)).toBe(false);
  });

  it("links a run at its heat, and today's daily run", () => {
    expect(scenarioQuery({ mode: "run", seed: 7, money: "free", heat: 2 }, () => 42)).toBe("?run&seed=7&heat=2");
    expect(scenarioQuery({ mode: "daily", seed: 7, money: "free" }, () => 42)).toBe("?daily");
  });
});
