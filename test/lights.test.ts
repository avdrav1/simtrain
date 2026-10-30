import { describe, expect, it } from "vitest";
import { LIT, drawBuilding, drawBusiness, litPane, paneLit } from "../src/render/buildings";
import { NIGHT_TINT, daylight, duskShift, multiply } from "../src/render/daylight";
import { LightPlan, Lights, duskTimes, late, orderCode, wave } from "../src/render/lights";
import { hash32 } from "../src/render/people";
import { seasonAt } from "../src/render/seasons";
import { USES } from "../src/sim/growth";
import { MINUTES_PER_DAY, minuteOfDay } from "../src/sim/time";
// Read as text rather than imported: intro.ts needs a browser.
import introSource from "../src/ui/intro.ts?raw";
import { World } from "../src/sim/world";
import type { Graphics } from "pixi.js";

/** The intro's fixed scenery time, as intro.ts sets it. */
const INTRO_SCENERY_TIME = 9 * MINUTES_PER_DAY + 14 * 60;

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** Today's light before the season moved dusk: kept here to show the default is unchanged. */
function oldDaylight(minuteOfDay: number): number {
  const m = ((minuteOfDay % 1440) + 1440) % 1440;
  const ease = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;
  if (m < 300 || m >= 1260) return 0;
  if (m < 420) return ease((m - 300) / 120);
  if (m < 1020) return 1;
  return 1 - ease((m - 1020) / 240);
}

/** A Graphics that only remembers the colours it was filled with. */
function recorder(): { g: Graphics; fills: number[] } {
  const fills: number[] = [];
  const g: Record<string, unknown> = {};
  const self = new Proxy(g, {
    get: (_, key) =>
      key === "fill"
        ? (style: number | { color: number }) => {
            fills.push(typeof style === "number" ? style : style.color);
            return self;
          }
        : () => self,
  });
  return { g: self as unknown as Graphics, fills };
}

describe("dusk through the year", () => {
  it("comes up to 45 minutes earlier in winter and later in summer; dawn and the default stay as they were", () => {
    expect(duskShift(-1)).toBe(0);
    expect(duskShift(0)).toBe(-45);
    expect(duskShift(11)).toBe(-45);
    expect(duskShift(5)).toBe(45);
    expect(duskShift(6)).toBe(45);
    expect(duskShift(9)).toBe(-10);
    for (let m = 0; m < 12; m++) {
      expect(duskShift(m)).toBe(-duskShift((m + 6) % 12));
      expect(duskShift(m)).toBeGreaterThanOrEqual(duskShift(0));
    }
    for (let minute = 0; minute < 1440; minute += 0.5) {
      expect(daylight(minute)).toBe(oldDaylight(minute));
      // Mornings are the same all year.
      if (minute < 12 * 60) expect(daylight(minute, 0)).toBe(oldDaylight(minute));
    }
    expect(daylight(16 * 60 + 30, 0)).toBeLessThan(1);
    expect(daylight(17 * 60 + 30, 6)).toBe(1);
    expect(daylight(14 * 60, 9)).toBe(1);
  });

  it("leaves the intro's afternoon as it was: no lamps, no lit windows, no filter", () => {
    expect(introSource).toContain("INTRO_SCENERY_TIME = 9 * MINUTES_PER_DAY + 14 * 60;");
    const month = seasonAt(INTRO_SCENERY_TIME, true).month;
    expect(month).toBe(9);
    const minute = minuteOfDay(INTRO_SCENERY_TIME);
    expect(daylight(minute, month)).toBe(1);
    expect(wave(minute, month)).toBeLessThan(0);
    expect(late(minute, month)).toBeLessThan(0);
    expect(duskTimes(month).lampsOn).toBeGreaterThan(minute);
    const lights = new Lights(new World(8, 8));
    lights.setClock(minute, month);
    lights.update(daylight(minute, month), { left: -1e6, top: -1e6, right: 1e6, bottom: 1e6 }, 0.8);
    expect(lights.lampLayer.visible).toBe(false);
  });
});

describe("the first lights of the evening", () => {
  it("come on once the dusk is plain to see, the lamps a few minutes before the windows, all year", () => {
    for (let month = -1; month < 12; month++) {
      const { duskStart, lampsOn, lightsOn } = duskTimes(month);
      expect(duskStart).toBe(17 * 60 + duskShift(month));
      // About a quarter of the day's light gone: the street lights up against the dark, not over a daylit town.
      expect(daylight(lightsOn, month)).toBeGreaterThan(0.7);
      expect(daylight(lightsOn, month)).toBeLessThan(0.8);
      expect(lampsOn).toBeLessThan(lightsOn);
      expect(daylight(lampsOn, month)).toBeLessThan(0.85);
      // The whole wave, served and unserved, is over before full night.
      expect(late(lightsOn + 60, month)).toBeGreaterThanOrEqual(1);
      expect(daylight(lightsOn + 60, month)).toBeGreaterThan(0);
    }
  });
});

describe("the order windows light in", () => {
  it("runs out from the platforms for a served town, late and scattered for one with no service", () => {
    for (let d = 0; d <= 20; d++) {
      for (const jitter of [0, 0.3, 0.99]) {
        const q = orderCode(d, 12, jitter);
        expect(q).toBeGreaterThanOrEqual(0);
        expect(q).toBeLessThanOrEqual(47);
        expect(q).toBeGreaterThanOrEqual(orderCode(Math.max(0, d - 1), 12, jitter));
      }
    }
    const world = new World(40, 20);
    const homes = [world.index(10, 6), world.index(11, 6), world.index(12, 6), world.index(30, 6)];
    world.addTown("Westby", 11, 8, homes.slice(0, 3));
    world.addTown("Eastby", 30, 8, homes.slice(3));
    for (const t of homes) world.buildingLevel[t] = 2;
    unwrap(world.layTrack(World.trackPath(2, 10, 38, 10)));
    const plan = new LightPlan();
    const dirty: number[][] = [];
    plan.refresh(world, (...box) => dirty.push(box));
    // No station yet: dark, its windows late.
    for (const t of homes) {
      const lamp = plan.lampFor(t)!;
      expect(lamp.tier).toBe("dark");
      expect(lamp.code).toBeGreaterThanOrEqual(48);
      expect(lamp.code).toBeLessThanOrEqual(63);
    }
    dirty.length = 0;
    unwrap(world.placeStation(11, 10, "x"));
    plan.refresh(world, (...box) => dirty.push(box));
    // A station changes Westby's lighting even before a train calls, and its night drawing is redone over its houses.
    expect(dirty).toHaveLength(1);
    const [x0, y0, x1, y1] = dirty[0]!;
    expect(x0! <= 10 && x1! >= 13 && y0! <= 6 && y1! >= 7).toBe(true);
    const a = unwrap(world.placeStation(30, 10, "x"));
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: [...world.stations.values()][0]!.id, dwell: 1, departures: [] },
        { stationId: a.id, dwell: 1, departures: [] },
      ]),
    );
    plan.refresh(world, () => {});
    expect(plan.tierOf(1)).toBe("lit");
    expect(plan.lampFor(homes[0]!)!.code).toBeLessThanOrEqual(47);
  });

  it("lights about one window in six, three, two of three or three of four, by tier", () => {
    const shares = { dark: 1 / 6, dim: 1 / 3, lit: 2 / 3, bright: 3 / 4 } as const;
    for (const [tier, share] of Object.entries(shares) as Array<[keyof typeof shares, number]>) {
      let lit = 0;
      for (let i = 0; i < 10_000; i++) if (paneLit(hash32(i, 77), tier)) lit++;
      expect(Math.abs(lit / 10_000 - share)).toBeLessThan(0.02);
    }
  });

  it("writes its turn only into lit panes: nothing else at night is full red with a warm green", () => {
    const { g, fills } = recorder();
    const season = seasonAt(0, true);
    for (const tier of ["dark", "dim", "lit", "bright"] as const) {
      for (let tile = 0; tile < 300; tile++) {
        const lamp = { code: tile % 64, tier };
        for (const use of USES) for (let level = 1; level <= 7; level++) drawBuilding(g, 3, 4, tile, level, use, season, NIGHT_TINT, lamp);
        for (const kind of ["shop", "hotel", "office"] as const) drawBusiness(g, 3, 4, kind, season, NIGHT_TINT, lamp);
      }
    }
    const encoded = new Set<number>();
    for (const color of LIT) for (let code = 0; code < 64; code++) encoded.add(litPane(color, { code, tier: "lit" }));
    const red = (c: number) => (c >> 16) & 0xff;
    const green = (c: number) => (c >> 8) & 0xff;
    expect(fills.some((c) => encoded.has(c))).toBe(true);
    for (const c of fills) if (red(c) === 0xff && green(c) >= 0xc0) expect(encoded.has(c)).toBe(true);
    // Factories, trees, peaks and the rest of the night drawing are painted through the night's tint, whose red is far below full.
    expect(red(multiply(0xffffff, NIGHT_TINT))).toBeLessThan(0xff);
  });
});
