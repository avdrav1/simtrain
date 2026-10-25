import { describe, expect, it } from "vitest";
import { parseSeed, scenarioQuery } from "../src/ui/scenario";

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

  it("leave out the rival railroad on a game only when it is turned off", () => {
    const dice = () => 42;
    expect(scenarioQuery({ mode: "game", seed: 7, money: 1_000_000, rival: false }, dice)).toBe("?seed=7&rival=off");
    expect(scenarioQuery({ mode: "game", seed: 7, money: 1_000_000, rival: true }, dice)).toBe("?seed=7");
    expect(scenarioQuery({ mode: "game", seed: 7, money: 1_000_000 }, dice)).toBe("?seed=7");
    expect(scenarioQuery({ mode: "game", seed: 7, money: 1_000_000, islands: true, rival: false, cheat: true }, dice)).toBe("?seed=7&islands&rival=off&cheat=money");
    expect(scenarioQuery({ mode: "campaign", seed: null, money: "free", level: 1, rival: false }, dice)).toBe("?campaign=2");
    expect(scenarioQuery({ mode: "run", seed: 7, money: "free", rival: false }, dice)).toBe("?run&seed=7");
    expect(scenarioQuery({ mode: "daily", seed: null, money: "free", rival: false }, dice)).toBe("?daily");
    expect(scenarioQuery({ mode: "showcase", seed: 3, money: 250_000, rival: false }, dice)).toBe("?showcase&seed=3&money=250000");
  });

  it("read map numbers the way people type them", () => {
    expect(parseSeed(" 12 ")).toBe(12);
    expect(parseSeed("")).toBeNull();
    expect(parseSeed("1.5")).toBeNull();
    expect(parseSeed("abc")).toBeNull();
  });
});
