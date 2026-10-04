import { describe, expect, it } from "vitest";
import { N, S } from "../src/sim/dir";
import { STOREY_COST } from "../src/sim/growth";
import { FACTORY_OUTPUT, factoryCargo, storeyCargo } from "../src/sim/industry";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { WAGON_CAPACITY } from "../src/sim/train";
import { World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/** A sawmill's station at x 10–12 and a plain yard at x 25–27, on an east–west line along row 6. Clock at 06:00. */
function sawmillLine() {
  const world = new World(30, 12);
  const mill = world.addFactory("Pine Sawmill", 10, 2);
  unwrap(world.layTrack(World.trackPath(1, 6, 28, 6)));
  const pit = unwrap(world.placeStation(11, 6, "x", N));
  const yard = unwrap(world.placeStation(26, 6, "x", N));
  return { world, mill, pit, yard };
}

describe("two cargoes", () => {
  it("sawmills and timber yards make Timber; quarries, brickworks and cement works make Stone", () => {
    expect(["Sawmill", "Timber Yard", "Quarry", "Brickworks", "Cement Works"].map((k) => factoryCargo(`Ashby ${k}`))).toEqual([
      "timber",
      "timber",
      "stone",
      "stone",
      "stone",
    ]);
    const { world, mill, pit } = sawmillLine();
    expect(mill.cargo).toBe("timber");
    run(world, 60);
    expect(pit.stock).toEqual({ timber: FACTORY_OUTPUT, stone: 0 });
  });

  it("a freight train carries one cargo at a time: the one its yard holds most of, and the rest waits", () => {
    const { world, pit, yard } = sawmillLine();
    pit.stock = { timber: 20, stone: 100 };
    const train = unwrap(world.addTrain(pit.id, 3, "freight"));
    unwrap(
      world.setTimetable(train.id, [
        { stationId: pit.id, dwell: 1, departures: [], freight: "load" },
        { stationId: yard.id, dwell: 1, departures: [], freight: "unload" },
      ]),
    );
    run(world, 5);
    expect(train.cargoKind).toBe("stone");
    expect(train.cargo).toBe(3 * WAGON_CAPACITY);
    expect(pit.stock).toEqual({ timber: 20, stone: 100 - 3 * WAGON_CAPACITY });
    run(world, 15);
    expect(train.cargo).toBe(0);
    expect(train.cargoKind).toBeNull();
    expect(yard.stock).toEqual({ timber: 0, stone: 3 * WAGON_CAPACITY });
  });

  it("houses and the first two storeys are Timber, taller storeys Stone", () => {
    expect([1, 2, 3, 4].map(storeyCargo)).toEqual(["timber", "timber", "stone", "stone"]);
    const world = new World(30, 20);
    const centre = world.index(10, 10);
    const town = world.addTown("Hillby", 10, 10, [centre]);
    const goods = unwrap(world.placeStation(10, 14, "x", S));
    // Timber alone builds houses and second storeys, but never a third.
    goods.stock = { timber: 1000, stone: 0 };
    run(world, 60 * 24);
    expect(Math.max(...town.buildings.map((t) => world.buildingLevel[t]!))).toBe(2);
    expect(goods.stock.timber).toBeLessThan(1000);
    // Stone then raises the centre.
    goods.stock = { timber: 1000, stone: 3 * STOREY_COST };
    run(world, 60);
    expect(world.buildingLevel[centre]).toBe(3);
    expect(goods.stock.stone).toBe(0);
  });

  it("builds low with Stone when a town has no Timber", () => {
    const world = new World(30, 20);
    const town = world.addTown("Hillby", 10, 10, [world.index(10, 10)]);
    const goods = unwrap(world.placeStation(10, 14, "x", S));
    goods.stock = { timber: 0, stone: STOREY_COST };
    run(world, 30);
    expect(town.buildings).toHaveLength(2);
    expect(goods.stock.stone).toBe(0);
  });

  it("loads games saved with one cargo: a yard's stock split half and half, and a train's load counted as Timber", () => {
    const { world, pit } = sawmillLine();
    const train = unwrap(world.addTrain(pit.id, 2, "freight"));
    train.cargo = 30;
    train.cargoKind = "timber";
    pit.stock = { timber: 45, stone: 0 };
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    for (const s of data.stations) s.stock = s.stock.timber + s.stock.stone;
    for (const t of data.trains) delete t.cargoKind;
    const loaded = unwrap(deserializeWorld(data));
    expect(loaded.stations.get(pit.id)!.stock).toEqual({ timber: 23, stone: 22 });
    expect(loaded.trains[0]!.cargoKind).toBe("timber");
    expect(loaded.trains[0]!.cargo).toBe(30);
  });
});
