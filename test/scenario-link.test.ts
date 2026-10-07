import { describe, expect, it } from "vitest";
import { parseMoney, parseSeed, scenarioQuery } from "../src/ui/scenario";

describe("the New scenario dialog's links", () => {
  it("start a game, a showcase or a developed one, on the map and with the money chosen", () => {
    const dice = () => 42;
    expect(scenarioQuery({ mode: "game", seed: 7, money: 1_000_000 }, dice)).toBe("?seed=7");
    expect(scenarioQuery({ mode: "game", seed: null, money: "free" }, dice)).toBe("?seed=42");
    expect(scenarioQuery({ mode: "showcase", seed: 3, money: 250_000 }, dice)).toBe("?showcase&seed=3&money=250000");
    expect(scenarioQuery({ mode: "developed", seed: null, money: "free" }, dice)).toBe("?showcase=developed&seed=42&money=free");
  });

  it("ask for an island town on either kind of map", () => {
    const dice = () => 42;
    expect(scenarioQuery({ mode: "game", seed: 7, money: 1_000_000, islands: true }, dice)).toBe("?seed=7&islands");
    expect(scenarioQuery({ mode: "developed", seed: 3, money: "free", islands: true }, dice)).toBe("?showcase=developed&seed=3&money=free&islands");
  });

  it("turn on unlimited money on any kind of game", () => {
    const dice = () => 42;
    expect(scenarioQuery({ mode: "campaign", seed: null, money: "free", level: 2, cheat: true }, dice)).toBe("?campaign=3&cheat=money");
    expect(scenarioQuery({ mode: "game", seed: 7, money: 1_000_000, cheat: true }, dice)).toBe("?seed=7&cheat=money");
    expect(scenarioQuery({ mode: "showcase", seed: 3, money: 250_000, cheat: true }, dice)).toBe("?showcase&seed=3&money=250000&cheat=money");
    expect(scenarioQuery({ mode: "game", seed: 7, money: 1_000_000, cheat: false }, dice)).toBe("?seed=7");
  });

  it("read map numbers and sums the way people type them", () => {
    expect(parseSeed(" 12 ")).toBe(12);
    expect(parseSeed("")).toBeNull();
    expect(parseSeed("1.5")).toBeNull();
    expect(parseSeed("abc")).toBeNull();
    expect(parseMoney("750k")).toBe(750_000);
    expect(parseMoney("$1,250,000")).toBe(1_250_000);
    expect(parseMoney("2.5M")).toBe(2_500_000);
    expect(parseMoney("0")).toBe(0);
    expect(parseMoney("lots")).toBeNull();
  });
});
