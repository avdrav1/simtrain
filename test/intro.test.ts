import { describe, expect, it } from "vitest";
// Read as text rather than imported: intro.ts needs a browser.
import page from "../index.html?raw";
import introSource from "../src/ui/intro.ts?raw";
import { INTRO_SEEDS, JamWatch, createIntroWorld } from "../src/sim/intro";
import { MINUTES_PER_DAY } from "../src/sim/time";

/** Days the scenery is run for: a visitor would watch it for eighteen minutes at the intro's 2×. */
const TRIAL_DAYS = 3;

describe("the intro's scenery", () => {
  it.each(INTRO_SEEDS.map((seed) => [seed]))("on map %i is busy, and runs three days without a jam", (seed) => {
    const world = createIntroWorld(seed);
    const own = world.trains.filter((t) => !t.railway);
    // Three long passenger lines and a short one or more, two trains each, and a dozen freight trains or more.
    expect(own.filter((t) => t.kind === "passenger").length).toBeGreaterThanOrEqual(8);
    expect(own.filter((t) => t.kind === "freight").length).toBeGreaterThanOrEqual(12);
    for (const train of own) expect(train.stops.length).toBeGreaterThanOrEqual(2);
    // The intro's own jam watch (a train held 8 game hours, or two holding each other up 3) must never fire.
    const watch = new JamWatch();
    const end = world.time + TRIAL_DAYS * MINUTES_PER_DAY;
    while (world.time < end) {
      world.step(0.25);
      for (const train of world.trains) expect(train.status, `${train.name} on map ${seed}`).not.toBe("noRoute");
      expect(watch.check(world), `a jam on map ${seed} at ${world.formatDateTime(world.time)}`).toBeNull();
    }
  }, 60_000);

  it("is built without the page: no storage, document or window, so it can be built in a worker", () => {
    const names = ["localStorage", "sessionStorage", "document", "window"] as const;
    const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
    for (const name of names) {
      Object.defineProperty(globalThis, name, {
        configurable: true,
        get() {
          throw new Error(`${name} touched`);
        },
      });
    }
    try {
      expect(() => createIntroWorld(INTRO_SEEDS[0]!)).not.toThrow();
    } finally {
      names.forEach((name, i) => {
        const descriptor = before[i];
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete (globalThis as Record<string, unknown>)[name];
      });
    }
  }, 30_000);
});

describe("the intro's links", () => {
  /** The quoted words in the first `[...]` after `marker` in `source`. */
  const list = (source: string, marker: string) => {
    const at = source.indexOf(marker);
    expect(at).toBeGreaterThanOrEqual(0);
    const array = /\[([^\]]*)\]/.exec(source.slice(at))![1]!;
    return [...array.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  };

  it("are the same in index.html, which decides before anything paints, and in intro.ts", () => {
    const inline = list(page, "var p = new URLSearchParams(location.search);");
    const code = list(introSource, "export const INTRO_BLOCKING_PARAMS");
    expect(inline).toEqual(["campaign", "seed", "showcase", "run", "daily", "mission"]);
    expect(code).toEqual(inline);
  });
});
