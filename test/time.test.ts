import { describe, expect, it } from "vitest";
import { MINUTES_PER_DAY, nextDeparture, parseDepartures, timeLeft } from "../src/sim/time";

describe("parseDepartures", () => {
  it("accepts commas or spaces, sorts and de-duplicates", () => {
    expect(parseDepartures("18:15, 6:30 06:00,06:00")).toEqual([360, 390, 1095]);
  });

  it("rejects anything that is not a clock time", () => {
    expect(parseDepartures("24:00")).toBeNull();
    expect(parseDepartures("06:60")).toBeNull();
    expect(parseDepartures("6pm")).toBeNull();
  });

  it("treats blank input as no fixed departures", () => {
    expect(parseDepartures("  ")).toEqual([]);
  });
});

describe("nextDeparture", () => {
  it("leaves at the earliest listed time not before the dwell ends", () => {
    expect(nextDeparture(1440 + 400, [360, 420, 480])).toBe(1440 + 420);
    expect(nextDeparture(1440 + 420, [360, 420, 480])).toBe(1440 + 420);
  });

  it("waits for tomorrow's first departure once today's have gone", () => {
    expect(nextDeparture(1440 + 500, [360, 420, 480])).toBe(2 * 1440 + 360);
  });

  it("leaves as soon as the dwell ends when no times are listed", () => {
    expect(nextDeparture(1234.5, [])).toBe(1234.5);
  });
});

describe("timeLeft", () => {
  it("counts whole months while two or more are left", () => {
    expect(timeLeft(4 * MINUTES_PER_DAY + 300)).toBe("4 months left");
    expect(timeLeft(2 * MINUTES_PER_DAY)).toBe("2 months left");
    expect(timeLeft(3 * MINUTES_PER_DAY + 59, true)).toBe("3 mo");
  });

  it("counts hours once under two months, as the clock does", () => {
    expect(timeLeft(2 * MINUTES_PER_DAY - 1)).toBe("47 h left");
    expect(timeLeft(9 * 60 + 30)).toBe("9 h left");
    expect(timeLeft(60, true)).toBe("1 h");
  });

  it("counts minutes in the last hour, and never goes below nothing", () => {
    expect(timeLeft(40.7)).toBe("40 min left");
    expect(timeLeft(-5)).toBe("0 min left");
    expect(timeLeft(12, true)).toBe("12 min");
  });
});
