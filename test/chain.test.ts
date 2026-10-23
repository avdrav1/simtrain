import { describe, expect, it } from "vitest";
import { N } from "../src/sim/dir";
import { STOCKPILE_CAPACITY, emptyStock, factoryCargo } from "../src/sim/industry";
import { World } from "../src/sim/world";
import { dwellNote, stopRole } from "../src/ui/chain";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function runUntil(world: World, done: () => boolean, limit = 240): void {
  for (let t = 0; !done(); t += 0.25) {
    if (t > limit) throw new Error("condition not reached");
    world.step(0.25);
  }
}

/** A steel works and a colliery on one line, a yard at each, and a freight train told to load at the works and unload at the pit. */
function worksLine() {
  const world = new World(50, 16);
  const works = world.addFactory("steelWorks", "Braddock Steel Works", 10, 2);
  world.addFactory("colliery", "Pit Colliery", 20, 2);
  unwrap(world.layTrack(World.trackPath(1, 6, 30, 6)));
  const yard = unwrap(world.placeStation(11, 6, "x", N));
  const pit = unwrap(world.placeStation(21, 6, "x", N));
  const train = unwrap(world.addTrain(yard.id, 2, "freight", "american_freight"));
  unwrap(
    world.setTimetable(train.id, [
      { stationId: yard.id, dwell: 30, departures: [], freight: "load" },
      { stationId: pit.id, dwell: 30, departures: [], freight: "unload" },
    ]),
  );
  return { world, works, yard, pit, train, metal: factoryCargo(works, world) };
}

describe("what a freight train at a stop says it is doing", () => {
  it("at a works' yard: nothing to load until the works have made metal, and which inputs they lack", () => {
    const { world, yard, train, metal } = worksLine();
    runUntil(world, () => train.status === "dwelling" && train.stopIndex === 0);
    const waiting = dwellNote(world, train)!;
    expect(waiting).toMatch(/^nothing to load yet/);
    expect(waiting).toContain(`no ${metal}`);
    expect(waiting).toContain("coal and iron ore");

    yard.stock = { ...emptyStock(), coal: 40 };
    expect(dwellNote(world, train)).toContain("(they need iron ore)");

    yard.stock = { ...emptyStock(), [metal]: 30 };
    expect(dwellNote(world, train)).toBe(`loading ${metal}`);
  });

  it("can't load metal with another cargo aboard, as the simulation refuses it", () => {
    const { world, yard, train, metal } = worksLine();
    runUntil(world, () => train.status === "dwelling" && train.stopIndex === 0);
    train.cargo = 10;
    train.cargoKind = "coal";
    yard.stock = { ...emptyStock(), [metal]: 30 };
    expect(dwellNote(world, train)).toMatch(/^can't load, 10 t of coal still aboard/);
    world.step(0.25);
    expect([train.cargo, yard.stock[metal]]).toEqual([10, 30]);
  });

  it("at a full yard: what can't be unloaded stays aboard", () => {
    const { world, pit, train } = worksLine();
    train.cargo = 20;
    train.cargoKind = "coal";
    pit.stock = { ...emptyStock(), coal: STOCKPILE_CAPACITY };
    runUntil(world, () => train.status === "dwelling" && train.stopIndex === 1);
    expect(dwellNote(world, train)).toBe("the yard is full, so 20 t of coal stays aboard");
    expect(train.cargo).toBe(20);
  });
});

describe("what Load and Unload do at a station", () => {
  it("say what is ready to load, what the works lack, and who pays for an unload", () => {
    const { world, yard, pit } = worksLine();
    expect(stopRole(world, yard, "load")).toContain("the works need coal and iron ore first");
    expect(stopRole(world, yard, "unload")).toContain("for the works, which pay");
    pit.stock = { ...emptyStock(), coal: 60 };
    expect(stopRole(world, pit, "load")).toBe("Loads coal from Pit Colliery: 60 t ready");
    expect(stopRole(world, pit, "unload")).toContain("nobody here pays");
  });
});
