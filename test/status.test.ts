import { describe, expect, it } from "vitest";
import { N } from "../src/sim/dir";
import { STOCKPILE_CAPACITY, emptyStock } from "../src/sim/industry";
import { buildFirstLine, createScenario } from "../src/sim/scenario";
import { mapIssues } from "../src/sim/status";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

describe("map status markers", () => {
  it("say what keeps a town from Good service: no station, then no train", () => {
    const world = createScenario(1);
    const issues = mapIssues(world);
    for (const town of world.towns) expect(issues.towns.get(town.id)?.kind).toBe("noStation");
    const line = unwrap(buildFirstLine(world));
    const served = line.stationIds.map((id) => world.stations.get(id)!.townId!);
    run(world, 60);
    for (const id of served) expect(mapIssues(world).towns.get(id)?.kind ?? "good").not.toMatch(/noStation|noTrain|noLink/);
    unwrap(world.removeTrain(line.trainId));
    const after = mapIssues(world);
    for (const id of served) expect(after.towns.get(id)?.kind).toBe("noTrain");
    // The town says it; its platform need not say it again.
    for (const id of line.stationIds) expect(after.stations.has(id)).toBe(false);
  });

  it("say what a steel works waits for, and which stations no train serves", () => {
    const world = new World(50, 16);
    const works = world.addFactory("steelWorks", "Braddock Steel Works", 10, 2);
    const colliery = world.addFactory("colliery", "Pit Colliery", 20, 2);
    const idle = world.addFactory("colliery", "Far Colliery", 34, 2);
    unwrap(world.layTrack(World.trackPath(1, 6, 30, 6)));
    const yard = unwrap(world.placeStation(11, 6, "x", N));
    const pit = unwrap(world.placeStation(21, 6, "x", N));
    let issues = mapIssues(world);
    expect(issues.factories.get(works.id)?.text).toBe("Waiting for coal and ore");
    expect(issues.factories.get(idle.id)?.kind).toBe("noStation");
    expect(issues.factories.has(colliery.id)).toBe(false);
    expect(issues.stations.get(yard.id)?.kind).toBe("noTrain");
    expect(issues.stations.get(pit.id)?.kind).toBe("noTrain");

    yard.stock = { ...emptyStock(), coal: 30 };
    expect(mapIssues(world).factories.get(works.id)?.kind).toBe("needsOre");
    yard.stock = { ...emptyStock(), coal: 30, ore: 20 };
    expect(mapIssues(world).factories.has(works.id)).toBe(false);

    const train = unwrap(world.addTrain(pit.id, 2, "freight", "american_freight"));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: pit.id, dwell: 5, departures: [], freight: "load" },
        { stationId: yard.id, dwell: 5, departures: [], freight: "unload" },
      ]),
    );
    issues = mapIssues(world);
    expect(issues.stations.has(pit.id)).toBe(false);
    expect(issues.stations.has(yard.id)).toBe(false);
    pit.stock = { ...emptyStock(), coal: STOCKPILE_CAPACITY };
    expect(mapIssues(world).stations.get(pit.id)?.kind).toBe("yardFull");
  });
});
