import { describe, expect, it } from "vitest";
import { S } from "../src/sim/dir";
import { emptyStock } from "../src/sim/industry";
import { jobLabel, materialUses, ordinal } from "../src/sim/materials";
import { World } from "../src/sim/world";
import { homesTitle, outlookLabel, useLabel } from "../src/ui/townbuild";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

describe("what a town builds with", () => {
  it("timber for houses and storeys 1–2, stone for 3–4, steel for skyscrapers, iron standing in for stone", () => {
    const uses = materialUses({ dateReached: true, bigEnough: true });
    expect(uses.map((u) => [u.cargo, u.from, u.to, u.standsInFor, u.locked])).toEqual([
      ["timber", 1, 2, [], null],
      ["stone", 3, 4, ["timber"], null],
      ["steel", 5, 8, [], null],
      ["iron", 0, 0, ["stone"], null],
    ]);
    expect(uses.map(useLabel)).toEqual([
      "houses, storeys 1–2",
      "storeys 3–4, or for timber when short",
      "skyscrapers, storeys 5–8",
      "for stone when short",
    ]);
  });

  it("says when skyscrapers come: from 1885, then once the town has homes for 2,000", () => {
    const early = materialUses({ dateReached: false, bigEnough: true }).find((u) => u.cargo === "steel")!;
    expect(early.locked).toBe("date");
    expect(useLabel(early)).toBe("skyscrapers from 1885");
    const small = materialUses({ dateReached: true, bigEnough: false }).find((u) => u.cargo === "steel")!;
    expect(small.locked).toBe("size");
    expect(useLabel(small)).toBe("skyscrapers at homes for 2,000");
  });

  it("names building jobs in a player's words", () => {
    expect(["1st", "2nd", "3rd", "4th", "11th", "21st"]).toEqual([1, 2, 3, 4, 11, 21].map(ordinal));
    expect(jobLabel({ level: 1, cost: 10, cargo: "timber" })).toBe("a new house");
    expect(jobLabel({ level: 3, cost: 30, cargo: "stone" })).toBe("a 3rd storey");
    expect(jobLabel({ level: 8, cost: 80, cargo: "steel" })).toBe("an 8th storey");
    expect(outlookLabel({ next: { level: 3, cost: 30, cargo: "stone" }, wanted: null }, 1)).toBe("Next: a 3rd storey · 30 t stone");
    expect(outlookLabel({ next: null, wanted: { level: 1, cost: 10, cargo: "timber" } }, 1)).toBe("Next: a new house, needs 10 t timber (or stone).");
    expect(outlookLabel({ next: null, wanted: null }, 1)).toBe("No room left to build.");
    expect(homesTitle(800)).toContain("Room for 800 people: 15 to each storey");
  });
});

describe("a town's building outlook", () => {
  it("plans the job its yards pay for, and what it waits for when they are short", () => {
    const world = new World(30, 20);
    const town = world.addTown("Hillby", 10, 10, [world.index(10, 10)]);
    const goods = unwrap(world.placeStation(10, 14, "x", S));
    expect(world.townYards(town)).toEqual([goods]);
    const empty = world.buildingOutlook(town);
    expect(empty.next).toBeNull();
    expect(empty.wanted).toMatchObject({ cargo: "timber", cost: 10 });

    goods.stock = { ...emptyStock(), timber: 25 };
    expect(world.yardStock(town).timber).toBe(25);
    const { next } = world.buildingOutlook(town);
    expect(next).toEqual(empty.wanted);
    // The town builds just that at the next quarter hour it builds.
    const before = town.buildings.reduce((sum, t) => sum + world.buildingLevel[t]!, 0);
    for (let t = 0; t < 30; t += 0.25) world.step(0.25);
    expect(goods.stock.timber).toBe(25 - next!.cost);
    expect(town.buildings.reduce((sum, t) => sum + world.buildingLevel[t]!, 0)).toBe(before + 1);
  });
});
