import { describe, expect, it } from "vitest";
import { E, N, S, W } from "../src/sim/dir";
import { emptyStock } from "../src/sim/industry";
import { checkMilestones } from "../src/sim/milestones";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { type Train, createTrainAt, lineNet } from "../src/sim/train";
import { type MapMoment, PAID_OFF_TOASTS, type Station, World } from "../src/sim/world";
import { trailFits, walkersFor } from "../src/render/effects";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number): void {
  const end = world.time + minutes;
  while (world.time < end) world.step(0.25);
}

/**
 * Westby and Eastby, a thousand people each in 3-storey blocks, 30 tiles apart on a line on row 10,
 * with a passenger station in each and $5,000,000 in the bank. With `train`, a 2-car train runs
 * between them. Records begin before it runs.
 */
function twoTowns(train = true) {
  const world = new World(40, 16);
  const block = (cx: number) => {
    const tiles: number[] = [];
    for (let y = 4; y <= 8; y++) for (let x = cx - 2; x <= cx + 2; x++) tiles.push(world.index(x, y));
    return tiles;
  };
  const west = world.addTown("Westby", 4, 6, block(4));
  const east = world.addTown("Eastby", 34, 6, block(34));
  for (const t of [...west.buildings, ...east.buildings]) {
    world.buildingLevel[t] = 3;
    world.buildingUse[t] = 0;
  }
  west.residents = 1_000;
  east.residents = 1_000;
  world.money = 5_000_000;
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const a = unwrap(world.placeStation(4, 10, "x"));
  const b = unwrap(world.placeStation(34, 10, "x"));
  const line = train ? addLine(world, a, b) : null;
  world.beginRecords();
  return { world, a, b, line, west, east };
}

function addLine(world: World, a: Station, b: Station, cars = 2): Train {
  const train = unwrap(world.addTrain(a.id, cars));
  unwrap(world.setTimetable(train.id, [{ stationId: a.id, dwell: 0, departures: [] }, { stationId: b.id, dwell: 0, departures: [] }]));
  return train;
}

const of = <K extends MapMoment["kind"]>(world: World, kind: K) => world.moments.filter((m): m is Extract<MapMoment, { kind: K }> => m.kind === kind);

describe("a line paying for its train", () => {
  it("counts what its train cost: the price, a model change and an overhaul", () => {
    const { world, a, b } = twoTowns(false);
    const before = world.money!;
    const train = addLine(world, a, b);
    expect(train.life).toEqual({ earned: 0, running: 0, invested: before - world.money!, paidAt: null });
    expect(train.life!.invested).toBe(world.trainPrice(2, train.model));
    const copy = unwrap(world.copyTrain(train.id, true));
    expect(copy.life!.invested).toBe(world.trainPrice(2, copy.model));
    const change = unwrap(world.changeModel(train.id, "ten_wheeler"));
    expect(train.life!.invested).toBe(world.trainPrice(2, "american") + change);
    const overhaul = unwrap(world.overhaulTrain(train.id));
    expect(train.life!.invested).toBe(world.trainPrice(2, "american") + change + overhaul);
  });

  it("never counts below nothing when a model change pays money back", () => {
    const world = new World(40, 16);
    world.startYear = 1895;
    world.money = 5_000_000;
    unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
    const a = unwrap(world.placeStation(4, 10, "x"));
    const train = unwrap(world.addTrain(a.id, 1, "passenger", "atlantic"));
    train.life!.invested = 1_000;
    const refund = unwrap(world.changeModel(train.id, "american"));
    expect(refund).toBeLessThan(0);
    expect(train.life!.invested).toBe(0);
  });

  it("costs nothing where building is free, and the railway's trains aren't tracked", () => {
    const world = new World(40, 16);
    unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
    const a = unwrap(world.placeStation(6, 10, "x"));
    expect(unwrap(world.addTrain(a.id, 1)).life!.invested).toBe(0);
    const exit = unwrap(world.placeExit(1, 10, W, "West line"));
    const railway = unwrap(world.addRailwayTrain(exit.id, 1, "Main Line", [{ stationId: exit.id, dwell: 0, departures: [] }]));
    expect(railway.life).toBeNull();
  });

  it("adds each day's takings and running at midnight, as the year does", () => {
    const { world, line } = twoTowns();
    run(world, MINUTES_PER_DAY + 30);
    const train = line!;
    expect(train.life!.earned).toBeGreaterThan(0);
    expect(train.life!.earned).toBe(train.year.earned);
    expect(train.life!.running).toBe(train.year.running);
    expect(lineNet(train)).toBe(train.year.earned + train.stats.today.earned - train.year.running - train.stats.today.running);
  });

  it("pays off once: a gold Paid off! over the station, a milestone for the day and a gold toast with its chime", () => {
    const { world, line } = twoTowns();
    const train = line!;
    while (train.life!.paidAt === null && world.time < 4 * MINUTES_PER_DAY) world.step(0.25);
    expect(train.life!.paidAt).not.toBeNull();
    expect(lineNet(train)).toBeGreaterThanOrEqual(train.life!.invested);
    const day = Math.floor(train.life!.paidAt! / MINUTES_PER_DAY) + 1;
    expect(world.milestones!.filter((m) => m.id === `line-paid:${train.id}`)).toEqual([{ id: `line-paid:${train.id}`, day, text: "Train 1 has paid for its train" }]);
    const news = world.news.filter((n) => n.tone === "great");
    expect(news).toMatchObject([{ text: "★ Train 1 has paid for its train", cue: "payoff" }]);
    const cheers = of(world, "cheer");
    expect(cheers).toHaveLength(1);
    expect(train.stops.map((s) => s.stationId)).toContain(cheers[0]!.stationId);
    expect(cheers[0]!.text).toBe("Paid off!");
    const paidAt = train.life!.paidAt;
    run(world, MINUTES_PER_DAY);
    expect(train.life!.paidAt).toBe(paidAt);
    expect(world.milestones!.filter((m) => m.id.startsWith("line-paid:"))).toHaveLength(1);
    expect(world.news.filter((n) => n.text.includes("paid for its train"))).toHaveLength(1);
    expect(of(world, "cheer").filter((m) => m.text === "Paid off!")).toHaveLength(1);
  });

  it("hasn't paid off any more once a model change or overhaul costs more than it has made, and pays off again quietly", () => {
    const { world, a } = twoTowns(false);
    const train = createTrainAt(100, 0, 1, "passenger", a.tiles, E, "american");
    world.trains.push(train);
    train.life = { earned: 50_000, running: 0, invested: 50_000, paidAt: null };
    const check = world as unknown as { checkPaidOff(train: Train, station: Station): void };
    check.checkPaidOff(train, a);
    expect(train.life.paidAt).not.toBeNull();
    expect(world.news.filter((n) => n.text.includes("paid for its train"))).toHaveLength(1);

    unwrap(world.overhaulTrain(train.id));
    expect(train.life.invested).toBeGreaterThan(lineNet(train));
    expect(train.life.paidAt).toBeNull();
    train.life.earned = train.life.invested;
    check.checkPaidOff(train, a);
    expect(train.life.paidAt).not.toBeNull();

    train.status = "idle";
    unwrap(world.changeModel(train.id, "ten_wheeler"));
    expect(train.life.paidAt).toBeNull();
    train.life.earned = train.life.invested;
    check.checkPaidOff(train, a);
    expect(train.life.paidAt).not.toBeNull();
    expect(world.milestones!.filter((m) => m.id === `line-paid:${train.id}`)).toHaveLength(1);
    expect(world.news.filter((n) => n.text.includes("paid for its train"))).toHaveLength(1);

    // Still covered after spending: stays paid off.
    train.life.earned += 10_000_000;
    unwrap(world.overhaulTrain(train.id));
    expect(train.life.paidAt).not.toBeNull();
  });

  it("toasts only the first few lines to pay off; the rest still get their milestone", () => {
    const { world, a } = twoTowns(false);
    // Six lines each just short of paying off, their next takings tipping them over.
    const trains = Array.from({ length: PAID_OFF_TOASTS + 1 }, (_, i) => {
      const train = createTrainAt(100 + i, 0, 1, "passenger", a.tiles, E, "american");
      train.name = `Line ${i + 1}`;
      train.life = { earned: 50_000, running: 0, invested: 50_000, paidAt: null };
      return train;
    });
    const check = world as unknown as { checkPaidOff(train: Train, station: Station): void };
    for (const train of trains) check.checkPaidOff(train, a);
    expect(world.milestones!.filter((m) => m.id.startsWith("line-paid:"))).toHaveLength(PAID_OFF_TOASTS + 1);
    expect(world.news.filter((n) => n.tone === "great")).toHaveLength(PAID_OFF_TOASTS);
    expect(trains.every((t) => t.life!.paidAt !== null)).toBe(true);
  });

  it("caps the toasts as trains pay off by carrying riders, too", () => {
    // Six pairs of towns, each pair with its own line and train, as in twoTowns but one under another.
    const world = new World(40, 12 + 8 * (PAID_OFF_TOASTS + 1));
    world.money = 5_000_000;
    const trains = Array.from({ length: PAID_OFF_TOASTS + 1 }, (_, k) => {
      const dy = 8 * k;
      for (const cx of [4, 34]) {
        const tiles: number[] = [];
        for (let y = 4 + dy; y <= 8 + dy; y++) for (let x = cx - 2; x <= cx + 2; x++) tiles.push(world.index(x, y));
        const town = world.addTown(`Town ${k}-${cx}`, cx, 6 + dy, tiles);
        for (const t of town.buildings) {
          world.buildingLevel[t] = 3;
          world.buildingUse[t] = 0;
        }
        town.residents = 1_000;
      }
      unwrap(world.layTrack(World.trackPath(2, 10 + dy, 36, 10 + dy)));
      return addLine(world, unwrap(world.placeStation(4, 10 + dy, "x")), unwrap(world.placeStation(34, 10 + dy, "x")));
    });
    world.beginRecords();
    // Each a dollar short of paying for itself, so its next fares tip it over.
    for (const train of trains) train.life!.earned = train.life!.invested - 1;
    while (trains.some((t) => t.life!.paidAt === null) && world.time < 3 * MINUTES_PER_DAY) world.step(0.25);
    expect(trains.every((t) => t.life!.paidAt !== null)).toBe(true);
    expect(world.milestones!.filter((m) => m.id.startsWith("line-paid:"))).toHaveLength(PAID_OFF_TOASTS + 1);
    expect(world.news.filter((n) => n.tone === "great" && n.text.includes("paid for its train"))).toHaveLength(PAID_OFF_TOASTS);
    expect(of(world, "cheer").filter((m) => m.text === "Paid off!")).toHaveLength(PAID_OFF_TOASTS + 1);
  });

  it("never pays off for a line that loses money, or with unlimited money", () => {
    // Two hamlets of a house each: a big train between them costs more to run than its few riders pay.
    const quiet = new World(40, 16);
    quiet.money = 5_000_000;
    quiet.addTown("Westby", 4, 6, [quiet.index(4, 6)]);
    quiet.addTown("Eastby", 34, 6, [quiet.index(34, 6)]);
    unwrap(quiet.layTrack(World.trackPath(2, 10, 36, 10)));
    const train = addLine(quiet, unwrap(quiet.placeStation(4, 10, "x")), unwrap(quiet.placeStation(34, 10, "x")), 3);
    quiet.beginRecords();
    run(quiet, 2 * MINUTES_PER_DAY);
    expect(train.stats.yesterday.earned).toBeGreaterThan(0);
    expect(lineNet(train)).toBeLessThan(0);
    expect(train.life!.paidAt).toBeNull();

    const free = twoTowns();
    free.world.unlimitedMoney = true;
    run(free.world, 3 * MINUTES_PER_DAY);
    expect(lineNet(free.line!)).toBeGreaterThan(free.line!.life!.invested);
    expect(free.line!.life!.paidAt).toBeNull();
    expect(free.world.news.some((n) => n.tone === "great")).toBe(false);
  });

  it("isn't tracked for a train whose life is unknown", () => {
    const { world, line } = twoTowns();
    line!.life = null;
    run(world, 3 * MINUTES_PER_DAY);
    expect(world.milestones!.some((m) => m.id.startsWith("line-paid:"))).toBe(false);
  });
});

describe("the railway paying for itself", () => {
  it("is recorded with a gold toast and the chime once running it has earned back all that was built", () => {
    const { world } = twoTowns(false);
    const built = world.lifetime().building;
    expect(built).toBeGreaterThan(0);
    world.ledger.today.fares = built - 1;
    checkMilestones(world, MINUTES_PER_DAY);
    expect(world.milestones!.some((m) => m.id === "paid-off")).toBe(false);
    world.ledger.today.fares = built;
    checkMilestones(world, 2 * MINUTES_PER_DAY);
    expect(world.milestones!.find((m) => m.id === "paid-off")).toEqual({ id: "paid-off", day: 2, text: "Your railway has paid for itself" });
    expect(world.news.at(-1)).toMatchObject({ text: "★ Your railway has paid for itself", tone: "great", cue: "payoff" });
  });

  it("isn't, with nothing built", () => {
    const world = new World(20, 10);
    world.money = 1_000_000;
    world.beginRecords();
    world.ledger.today.fares = 1_000;
    checkMilestones(world, MINUTES_PER_DAY);
    expect(world.milestones!.some((m) => m.id === "paid-off")).toBe(false);
  });

  it("is marked silently when records begin with it already paid for", () => {
    const { world } = twoTowns(false);
    world.milestones = null;
    world.ledger.today.fares = 10_000_000;
    world.beginRecords();
    expect(world.milestones!.find((m) => m.id === "paid-off")?.day).toBeNull();
    expect(world.news).toEqual([]);
  });

  it("adds up every year's books, so takings are what they always were", () => {
    const { world } = twoTowns();
    run(world, 2 * MINUTES_PER_DAY + 300);
    const old = (l: { fares: number; freight: number }) => l.fares + l.freight;
    expect(world.takings()).toBe(world.years.reduce((sum, y) => sum + old(y.ledger), 0) + old(world.yearLedger) + old(world.ledger.today));
    expect(world.takings()).toBeGreaterThan(0);
  });
});

/** Hillby on (10, 10), one house there, and two freight stations serving it, south then north. The clock starts at 06:00. */
function hillby() {
  const world = new World(30, 20);
  world.money = 1_000_000;
  const town = world.addTown("Hillby", 10, 10, [world.index(10, 10)]);
  const south = unwrap(world.placeStation(10, 14, "x", S));
  const north = unwrap(world.placeStation(10, 6, "x", N));
  world.beginRecords();
  return { world, town, south, north };
}

describe("towns growing with your freight", () => {
  it("credits the yard that gave most of a job's materials, the earlier on a tie", () => {
    for (const [s, n, from] of [
      [6, 6, "south"],
      [4, 6, "north"],
      [5, 5, "south"],
    ] as const) {
      const { world, south, north } = hillby();
      south.stock = { ...emptyStock(), timber: s };
      north.stock = { ...emptyStock(), timber: n };
      run(world, 30);
      const built = of(world, "built");
      expect(built).toHaveLength(1);
      expect(built[0]).toMatchObject({ from: (from === "south" ? south : north).id, cargo: "timber" });
    }
  });

  it("counts what each yard built today and in all, today starting again at midnight", () => {
    const { world, town, south, north } = hillby();
    south.stock = { ...emptyStock(), timber: 30 };
    run(world, 60);
    expect(south.fed).toEqual({ today: 2, total: 2 });
    expect(north.fed).toEqual({ today: 0, total: 0 });
    run(world, MINUTES_PER_DAY - 6 * 60 - 60 + 1);
    expect(south.fed).toEqual({ today: 0, total: 3 });
    // Said once, the first time the yard builds anything.
    const said = world.news.filter((n) => n.text.includes("is growing with"));
    expect(said).toMatchObject([{ text: `★ ${town.name} is growing with timber from ${south.name}`, tone: "good", cue: "bell" }]);
    expect(world.milestones!.filter((m) => m.id === `fed:${south.id}`)).toHaveLength(1);
  });

  it("isn't credited to any yard when a map's town is grown without materials", () => {
    const { world, town } = hillby();
    world.developTown(town, 3);
    const built = of(world, "built");
    expect(built).toHaveLength(3);
    expect(built.every((m) => m.from === null && m.cargo === null)).toBe(true);
  });
});

/** A steel works with its yard at x 10–12 on a line on row 6, a main line on row 12 with its depot, and an interchange by it at x 39–41. */
function steelLine() {
  const world = new World(50, 16);
  world.money = 1_000_000;
  const works = world.addFactory("steelWorks", "Braddock Steel Works", 10, 2);
  unwrap(world.layTrack(World.trackPath(1, 6, 48, 6)));
  unwrap(world.layTrack(World.trackPath(2, 12, 48, 12)));
  unwrap(world.placeExit(1, 12, W, "West line"));
  for (let x = 0; x <= 48; x++) world.mainLine.add(world.index(x, 12));
  unwrap(world.placeStation(40, 12, "x", S, true));
  const yard = unwrap(world.placeStation(11, 6, "x", N));
  const interchange = unwrap(world.placeStation(40, 6, "x", N));
  return { world, works, yard, interchange };
}

function unloading(world: World, station: Station, kind: Train["cargoKind"], tonnes: number, from: Station): Train {
  const train = unwrap(world.addTrain(station.id, 2, "freight", "american_freight"));
  train.cargo = tonnes;
  train.cargoKind = kind;
  train.cargoFrom = from.id;
  unwrap(world.setTimetable(train.id, [{ stationId: station.id, dwell: 5, departures: [], freight: "unload" }]));
  return train;
}

describe("the freight chain's firsts", () => {
  it("cheer the first coal at the works, the works' first steel and the first steel sold, once each and in that order", () => {
    const { world, works, yard, interchange } = steelLine();
    world.beginRecords();
    yard.stock.ore = 40;
    const coal = unloading(world, yard, "coal", 30, interchange);
    run(world, 2);
    expect(world.milestones!.map((m) => m.id)).toEqual(["first:works-input"]);
    unwrap(world.removeTrain(coal.id));
    run(world, 60);
    expect(world.milestones!.map((m) => m.id)).toEqual(["first:works-input", `works-made:${works.id}`]);
    expect(world.news.map((n) => n.text)).toEqual(["★ Coal for Braddock Steel Works", "★ Braddock Steel Works makes its first steel"]);
    const sell = unloading(world, interchange, "steel", 20, yard);
    run(world, 2);
    expect(world.milestones!.map((m) => m.id)).toEqual(["first:works-input", `works-made:${works.id}`, "first:metal-sold"]);
    const sold = world.news.at(-1)!;
    expect(sold.text).toMatch(/^★ First steel sold: \$[\d,]+$/);
    expect(sold.cue).toBe("payoff");
    expect(of(world, "cheer").map((c) => [c.stationId, c.text])).toEqual([
      [yard.id, "For the works!"],
      [yard.id, "First steel!"],
      [interchange.id, "Steel sold!"],
    ]);
    // Again: nothing new.
    unwrap(world.removeTrain(sell.id));
    unloading(world, yard, "ore", 20, interchange);
    unloading(world, interchange, "steel", 20, yard);
    run(world, 120);
    expect(world.milestones).toHaveLength(3);
    expect(of(world, "cheer")).toHaveLength(3);
  });

  it("say nothing before records begin", () => {
    const { world, yard, interchange } = steelLine();
    yard.stock.ore = 40;
    unloading(world, yard, "coal", 30, interchange);
    run(world, 62);
    expect(world.news).toEqual([]);
    expect(of(world, "cheer")).toEqual([]);
  });
});

describe("moments for the map", () => {
  it("say how many riders stepped aboard, and what a freight delivery brought", () => {
    const { world, line } = twoTowns();
    run(world, 120);
    const boarded = of(world, "boarded");
    expect(boarded.length).toBeGreaterThan(0);
    const total = boarded.reduce((sum, m) => sum + m.riders, 0);
    expect(total).toBe(line!.stats.today.boarded);

    const steel = steelLine();
    unloading(steel.world, steel.yard, "coal", 30, steel.interchange);
    run(steel.world, 2);
    expect(of(steel.world, "earned")).toMatchObject([{ freight: true, tonnes: 30, cargo: "coal" }]);
  });

  it("send a few riders aboard for a crowd, and draw trails only to buildings near their yard", () => {
    expect([1, 10, 11, 30, 31, 500].map(walkersFor)).toEqual([1, 1, 2, 3, 4, 4]);
    expect(trailFits(16, -16)).toBe(true);
    expect(trailFits(17, 0)).toBe(false);
    expect(trailFits(0, -17)).toBe(false);
  });
});
