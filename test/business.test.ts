import { describe, expect, it } from "vitest";
import { emptyStock } from "../src/sim/industry";
import { BUSINESSES, saleValue } from "../src/sim/business";
import { operatingProfit } from "../src/sim/economy";
import { deserializeWorld, serializeWorld } from "../src/sim/save";
import { createShowcase } from "../src/sim/scenario";
import { World } from "../src/sim/world";

const SHOP = BUSINESSES.shop;
const HOTEL = BUSINESSES.hotel;
const OFFICE = BUSINESSES.office;

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  for (let t = 0; t < minutes; t += 0.25) world.step(0.25);
}

/** Runs to just past the next hour, when businesses are paid. */
function toNextHour(world: World): void {
  world.time = Math.ceil((world.time + 0.25) / 60) * 60 - 0.25;
  run(world, 0.25);
}

/**
 * Two towns on row 6, 30 tiles apart, each with a passenger station on a line along row 10
 * (x 3–5 and x 33–35). Open land lies between the towns and the line.
 */
function twoTowns(money: number | null = 5_000_000) {
  const world = new World(40, 16);
  const west = world.addTown("Westby", 4, 6, [world.index(4, 6), world.index(5, 6), world.index(3, 6)]);
  const east = world.addTown("Eastby", 34, 6, [world.index(34, 6)]);
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  world.money = money;
  return { world, west, east, a, b };
}

describe("placing businesses", () => {
  it("goes on open land near one of your passenger stations in a town, and costs its price", () => {
    const { world } = twoTowns();
    expect(world.checkBusiness(20, 2, "shop")).toMatch(/within 4 tiles/);
    expect(world.checkBusiness(4, 6, "shop")).toMatch(/houses/);
    expect(world.checkBusiness(6, 10, "shop")).toMatch(/Track/);
    world.terrain[world.index(6, 8)] = "water";
    expect(world.checkBusiness(6, 8, "shop")).toMatch(/water/);
    // A 2×2 office needs all four tiles open: here its north corner row runs into the houses.
    expect(world.checkBusiness(3, 5, "office")).toMatch(/houses/);
    expect(world.checkBusiness(2, 7, "office")).toBeNull();
    const before = world.money!;
    const shop = unwrap(world.placeBusiness(4, 8, "shop"));
    expect(before - world.money!).toBe(world.price(BUSINESSES.shop.price));
    expect(world.checkBusiness(4, 8, "hotel")).toMatch(/shop/);
    expect(world.checkTrack([[4, 8], [5, 8]])).toMatch(/shop/);
    expect(shop.townId).toBe(1);
    world.money = 1_000;
    expect(world.checkBusiness(5, 8, "shop")).toMatch(/Not enough money/);
  });

  it("is never built over by a growing town", () => {
    const { world, west } = twoTowns();
    const shop = unwrap(world.placeBusiness(4, 8, "shop"));
    const hotel = unwrap(world.placeBusiness(2, 7, "hotel"));
    unwrap(world.layTrack(World.trackPath(8, 2, 8, 9)));
    const goods = unwrap(world.placeStation(8, 4, "y", 1));
    goods.stock = { ...emptyStock(), timber: 200, stone: 200 };
    run(world, 12 * 60);
    expect(west.buildings.length).toBeGreaterThan(3);
    for (const b of [shop, hotel]) for (const t of b.tiles) expect([world.buildingOf[t], world.businessOf[t]]).toEqual([-1, b.id]);
  });
});

describe("business income", () => {
  it("follows the riders getting off at its station: shops by the rider, hotels by how far they came", () => {
    const { world, a } = twoTowns();
    const shop = unwrap(world.placeBusiness(4, 8, "shop"));
    const hotel = unwrap(world.placeBusiness(5, 8, "hotel"));
    a.arrived = { riders: 40, riderTiles: 1_200 };
    toNextHour(world);
    expect(shop.lastHour).toBe(40 * SHOP.perRider - world.price(SHOP.upkeep));
    expect(hotel.lastHour).toBe(1_200 * HOTEL.perRiderTile - world.price(HOTEL.upkeep));
    expect(world.ledger.today.business).toBe(shop.lastHour + hotel.lastHour);
    expect(a.arrived).toEqual({ riders: 0, riderTiles: 0 });
  });

  it("is shared between businesses of a kind at one station, and is only upkeep with nobody coming", () => {
    const { world, a } = twoTowns();
    const one = unwrap(world.placeBusiness(4, 8, "shop"));
    const two = unwrap(world.placeBusiness(5, 8, "shop"));
    a.arrived = { riders: 40, riderTiles: 0 };
    toNextHour(world);
    const upkeep = world.price(SHOP.upkeep);
    expect([one.lastHour, two.lastHour]).toEqual([20 * SHOP.perRider - upkeep, 20 * SHOP.perRider - upkeep]);
    toNextHour(world);
    expect(one.lastHour).toBe(-upkeep);
  });

  it("is better where the town is well served, and offices take rent from big towns", () => {
    const { world, west, a } = twoTowns();
    const shop = unwrap(world.placeBusiness(4, 8, "shop"));
    const office = unwrap(world.placeBusiness(2, 7, "office"));
    toNextHour(world);
    west.rating = 0.9;
    a.arrived = { riders: 40, riderTiles: 0 };
    toNextHour(world);
    expect(shop.lastHour).toBe(Math.round(40 * SHOP.perRider * 1.25) - world.price(SHOP.upkeep));
    expect(office.lastHour).toBe(Math.round((40 * OFFICE.perRider + OFFICE.perTenPeople * Math.floor(world.population(west) / 10)) * 1.25) - world.price(OFFICE.upkeep));
  });

  it("comes from riders your trains bring", () => {
    const { world, a, b } = twoTowns();
    const shop = unwrap(world.placeBusiness(34, 8, "shop"));
    a.waiting.push({ count: 40, since: world.time, to: null, via: null });
    const train = unwrap(world.addTrain(a.id, 1));
    unwrap(world.setTimetable(train.id, [{ stationId: a.id, dwell: 0, departures: [] }, { stationId: b.id, dwell: 0, departures: [] }]));
    for (let t = 0; t < 120 && world.ridersAboard(train) + world.waitingAt(a) > 0; t += 0.25) world.step(0.25);
    expect(b.arrived.riders).toBe(40);
    expect(b.arrived.riderTiles).toBe(40 * 30);
    toNextHour(world);
    expect(shop.lastHour).toBe(40 * SHOP.perRider - world.price(SHOP.upkeep));
  });

  it("counts in the day's operating profit, and is nothing where building is free", () => {
    const { world, a } = twoTowns();
    unwrap(world.placeBusiness(4, 8, "shop"));
    a.arrived = { riders: 100, riderTiles: 0 };
    toNextHour(world);
    expect(operatingProfit(world.ledger.today)).toBe(world.ledger.today.business - world.ledger.today.running - world.ledger.today.upkeep);
    expect(world.ledger.today.business).toBe(100 * SHOP.perRider - world.price(SHOP.upkeep));

    const free = twoTowns(null);
    const shop = unwrap(free.world.placeBusiness(4, 8, "shop"));
    free.a.arrived = { riders: 100, riderTiles: 0 };
    toNextHour(free.world);
    expect([free.world.money, shop.lastHour, free.world.ledger.today.business]).toEqual([null, 0, 0]);
  });
});

describe("land value", () => {
  it("sells for its price on the day, more as the town grows and is well served, less as it shrinks", () => {
    expect(saleValue("shop", 100, 100, "fair")).toBe(150_000);
    expect(saleValue("shop", 200, 100, "fair")).toBe(210_000);
    expect(saleValue("shop", 1_000, 100, "fair")).toBe(240_000);
    expect(saleValue("shop", 200, 100, "good")).toBeGreaterThan(210_000);
    expect(saleValue("shop", 50, 100, "poor")).toBeLessThan(150_000);
  });

  it("is paid out when sold, from the panel or by bulldozing, and frees the land", () => {
    const { world, west } = twoTowns();
    const shop = unwrap(world.placeBusiness(4, 8, "shop"));
    toNextHour(world);
    // As many people as when it was bought.
    west.residents = shop.boughtPopulation;
    expect(world.businessValue(shop)).toBe(world.price(150_000));
    for (const t of west.buildings) world.buildingLevel[t] = 2;
    west.residents = 2 * shop.boughtPopulation;
    const value = world.price(210_000);
    expect(world.businessValue(shop)).toBe(value);
    const before = world.money!;
    expect(unwrap(world.sellBusiness(shop.id))).toBe(value);
    expect(world.money! - before).toBe(value);
    expect(world.businessOf[world.index(4, 8)]).toBe(-1);
    unwrap(world.placeBusiness(4, 8, "hotel"));
    expect(unwrap(world.bulldoze(4, 8))).toBe("business");
    expect(world.businesses).toEqual([]);
  });
});

describe("saving businesses", () => {
  it("round-trips them, and older saves load with none", () => {
    const { world, a } = twoTowns();
    unwrap(world.placeBusiness(4, 8, "shop"));
    unwrap(world.placeBusiness(2, 7, "office"));
    a.arrived = { riders: 12, riderTiles: 300 };
    toNextHour(world);
    a.arrived = { riders: 3, riderTiles: 90 };
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    const loaded = unwrap(deserializeWorld(data));
    expect(loaded.businesses).toEqual(world.businesses);
    expect(loaded.businessOf[world.index(3, 8)]).toBe(world.businessOf[world.index(3, 8)]);
    expect(loaded.stations.get(a.id)!.arrived).toEqual({ riders: 3, riderTiles: 90 });
    expect(loaded.ledger.today.business).toBe(world.ledger.today.business);
    expect(loaded.nextBusinessId).toBe(3);

    delete data.businesses;
    delete data.nextBusinessId;
    delete data.ledger.today.business;
    delete data.ledger.yesterday.business;
    for (const s of data.stations) delete s.arrived;
    const old = unwrap(deserializeWorld(data));
    expect(old.businesses).toEqual([]);
    expect(old.ledger.today.business).toBe(0);
    expect(old.stations.get(a.id)!.arrived).toEqual({ riders: 0, riderTiles: 0 });
  });

  it("refuses a save with a business on top of something", () => {
    const { world } = twoTowns();
    unwrap(world.placeBusiness(4, 8, "shop"));
    const data = JSON.parse(JSON.stringify(serializeWorld(world)));
    data.businesses[0].y = 10;
    expect(deserializeWorld(data).ok).toBe(false);
  });
});

describe("showcase businesses", () => {
  it("a developed showcase owns a shop and a hotel by its biggest town's station, and they earn", () => {
    for (const seed of [1, 2]) {
      const { world } = createShowcase(seed, undefined, true);
      expect(world.businesses.map((b) => b.kind).sort()).toEqual(["hotel", "shop"]);
      run(world, 24 * 60);
      expect(world.ledger.yesterday.business).toBeGreaterThan(0);
    }
  });
});
