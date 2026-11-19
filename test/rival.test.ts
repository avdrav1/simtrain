import { describe, expect, it } from "vitest";
import { CAMPAIGN, createCampaignLevel, createMission } from "../src/sim/campaign";
import { DIRS, E, N, S, W, bit } from "../src/sim/dir";
import { rollEvent } from "../src/sim/events";
import {
  RIVAL_CROSSING_GAP,
  RIVAL_LINE_EVERY_DAYS,
  RIVAL_RETRY_DAYS,
  RIVAL_SHARE,
  RIVAL_STATION_REACH,
  RIVAL_TRAIN_ID_BASE,
  type RivalLine,
  buildRivalLayer,
  choosePair,
  newRival,
  placeRivalTrain,
  planLine,
  rivalMaxLines,
  rivalShare,
  rivalTake,
  rivalTick,
  rivalTowns,
  rivalWalk,
} from "../src/sim/rival";
import { rivalNextText, rivalShareText } from "../src/ui/rival";
import { createRun } from "../src/sim/run";
import { DEFAULT_SCENARIO, MAP_SIZES, SHOWCASE_FUNDS, createMap, createScenario, createShowcase } from "../src/sim/scenario";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { createTrainAt } from "../src/sim/train";
import { type Station, type Town, World } from "../src/sim/world";

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

function run(world: World, minutes: number, dt = 0.5): void {
  const until = world.time + minutes;
  while (world.time < until - 1e-9) world.step(Math.min(dt, until - world.time));
}

/** Runs on through the coming midnight; the game day that begins there. */
function toMidnight(world: World): number {
  const day = Math.floor(world.time / MINUTES_PER_DAY) + 1;
  run(world, day * MINUTES_PER_DAY - world.time + 1);
  return day + 1;
}

/** The game day under way now. */
function today(world: World): number {
  return Math.floor(world.time / MINUTES_PER_DAY) + 1;
}

/** A town on a 5×5 block of three-storey homes round (x, y), with its people moved in. */
function town(world: World, name: string, x: number, y: number): Town {
  const tiles: number[] = [];
  for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) tiles.push(world.index(x + ox, y + oy));
  const t = world.addTown(name, x, y, tiles);
  for (const tile of tiles) world.buildingLevel[tile] = 3;
  t.residents = Math.round(world.capacity(t) * 0.82);
  return t;
}

/**
 * Four towns 20 to 45 tiles apart, a goal already won, and a passenger station of yours in each of the
 * first three on one line of track, with a train calling at all three (`linking`) or at the first two.
 */
function handWorld(linking: "two" | "three" = "two") {
  const world = new World(80, 40);
  const towns = [town(world, "Ashford", 10, 10), town(world, "Kingsbury", 34, 10), town(world, "Dunmore", 72, 10), town(world, "Pinehurst", 34, 30)];
  world.money = 50_000_000;
  world.goal = { deadlineDay: 99, startingFunds: 50_000_000, status: "won", connected: [], endedAt: 0, bankrupt: false };
  unwrap(world.layTrack(World.trackPath(6, 14, 76, 14)));
  const stations = [unwrap(world.placeStation(10, 14, "x")), unwrap(world.placeStation(34, 14, "x")), unwrap(world.placeStation(72, 14, "x"))];
  const train = unwrap(world.addTrain(stations[0]!.id, 2));
  const calls = linking === "three" ? stations : stations.slice(0, 2);
  unwrap(world.setTimetable(train.id, calls.map((s) => ({ stationId: s.id, dwell: 5, departures: [] }))));
  world.rival = newRival();
  return { world, towns, stations, train };
}

/** Lines up a hand world's rival line now, between towns `a` and `b`, without the wait. */
function openNow(world: World, a: Town, b: Town): RivalLine {
  const plan = planLine(world, a.id, b.id)!;
  expect(plan).not.toBeNull();
  const rival = world.rival!;
  rival.name ??= `${a.name} & ${b.name}`;
  rival.short ??= `${a.name[0]}&${b.name[0]}`;
  const line: RivalLine = { id: rival.nextLineId++, fromTownId: a.id, toTownId: b.id, openedDay: today(world), path: plan.path };
  rival.lines.push(line);
  buildRivalLayer(world);
  placeRivalTrain(world, line);
  return line;
}

/** Forces a generated map's goal over, so the rival can come. */
function winGoal(world: World): void {
  world.goal!.status = "won";
  world.goal!.endedAt = world.time;
}

function chebyshev(world: World, t: number, town: Town): number {
  return Math.max(Math.abs((t % world.width) - town.x), Math.abs(Math.floor(t / world.width) - town.y));
}

/** Every rule a rival line keeps, checked against the map. */
function expectValidLine(world: World, line: RivalLine): void {
  const { path } = line;
  const layer = world.rivalLayer!;
  expect(path.length).toBeGreaterThanOrEqual(8);
  for (let i = 1; i < path.length; i++) expect(DIRS.some((d) => world.neighbor(path[i - 1]!, d) === path[i])).toBe(true);
  expect(new Set(path).size).toBe(path.length);
  const straight = (a: number, b: number, c: number) => DIRS.some((d) => world.neighbor(a, d) === b && world.neighbor(b, d) === c);
  expect(straight(path[0]!, path[1]!, path[2]!)).toBe(true);
  expect(straight(path.at(-3)!, path.at(-2)!, path.at(-1)!)).toBe(true);
  const from = world.towns.find((t) => t.id === line.fromTownId)!;
  const to = world.towns.find((t) => t.id === line.toTownId)!;
  expect(chebyshev(world, path[1]!, from)).toBeLessThanOrEqual(RIVAL_STATION_REACH);
  expect(chebyshev(world, path.at(-2)!, to)).toBeLessThanOrEqual(RIVAL_STATION_REACH);
  const crossings: number[] = [];
  for (const [i, t] of path.entries()) {
    expect([world.buildingOf[t], world.factoryOf[t], world.yardOf[t], world.businessOf[t], world.plotOf[t], world.stationOf[t]]).toEqual([-1, -1, -1, -1, -1, -1]);
    if (world.track[t] === 0) continue;
    crossings.push(i);
    const mask = layer.track[t]!;
    expect(mask === (bit(N) | bit(S)) || mask === (bit(E) | bit(W))).toBe(true);
    expect(world.track[t]).toBe(0b1111 & ~mask);
  }
  for (let k = 1; k < crossings.length; k++) expect(crossings[k]! - crossings[k - 1]!).toBeGreaterThanOrEqual(RIVAL_CROSSING_GAP);
  for (const i of crossings) {
    expect(i - 2).toBeGreaterThan(3);
    expect(path.length - 3 - i).toBeGreaterThan(3);
  }
}

describe("the rival railroad", () => {
  it("is off unless a Sandbox game asks for it: never in the campaign, a mission, a run or a showcase", () => {
    expect(createScenario(3).rival).toBeNull();
    for (let i = 0; i < CAMPAIGN.length; i++) expect(createCampaignLevel(i).rival).toBeNull();
    expect(createMission("steel").rival).toBeNull();
    expect(createRun(5).rival).toBeNull();
    expect(createShowcase(4, DEFAULT_SCENARIO, false, SHOWCASE_FUNDS).world.rival).toBeNull();
    const world = createScenario(3);
    winGoal(world);
    run(world, 20 * MINUTES_PER_DAY, 5);
    expect(world.rival).toBeNull();
    expect(world.rivalLayer).toBeNull();
    expect(world.rivalTrains).toEqual([]);
  });

  it("comes at the first midnight after the goal: surveys a month, then opens its line", () => {
    const { world, towns } = handWorld();
    world.goal!.status = "playing";
    const trains = world.nextTrainId;
    run(world, 10 * MINUTES_PER_DAY, 1);
    expect(world.rival!.survey).toBeNull();
    expect(world.rival!.name).toBeNull();
    expect(world.goal!.status).toBe("playing");
    world.goal!.status = "won";
    const day = toMidnight(world);
    const survey = world.rival!.survey!;
    expect(survey).not.toBeNull();
    expect(survey.buildDay).toBe(day + 1);
    expect(world.rival!.name).toBe("Ashford & Kingsbury");
    expect(world.rival!.short).toBe("A&K");
    expect(world.news.map((n) => n.text)).toContain("A rival railroad is chartered: the Ashford & Kingsbury. It will open a line from Ashford to Kingsbury next month.");
    expect(world.rivalLayer).toBeNull();
    const opened = toMidnight(world);
    expect(opened).toBe(survey.buildDay);
    const rival = world.rival!;
    expect(rival.survey).toBeNull();
    expect(rival.lines).toHaveLength(1);
    expect(world.rivalLayer!.tiles.size).toBeGreaterThan(0);
    const platforms = [...world.rivalLayer!.stationOf].filter((s) => s >= 0);
    expect(new Set(platforms)).toEqual(new Set([2, 3]));
    expect(platforms).toHaveLength(6);
    expect(world.rivalTrains).toHaveLength(1);
    expect(world.rivalTrains[0]!.id).toBeGreaterThanOrEqual(RIVAL_TRAIN_ID_BASE);
    expect(rival.nextSurveyDay).toBe(opened + RIVAL_LINE_EVERY_DAYS);
    expect(world.news.at(-1)!.text).toBe("The A&K has opened Ashford ↔ Kingsbury: it takes a share of your riders between them.");
    expect(world.news.at(-1)!.tone).toBe("bad");
    expect(new Set([rival.lines[0]!.fromTownId, rival.lines[0]!.toTownId])).toEqual(new Set([towns[0]!.id, towns[1]!.id]));
    expect(world.nextTrainId).toBe(trains);
  });

  it("goes after a route you run first, the same way every time on the same map", () => {
    const { world, towns } = handWorld("three");
    const plan = choosePair(world)!;
    // Ashford, Kingsbury and Dunmore are all on your line; Ashford and Kingsbury are nearest.
    expect([plan.fromTownId, plan.toTownId]).toEqual([towns[0]!.id, towns[1]!.id]);
    const [a, b] = [createScenario(11, { ...DEFAULT_SCENARIO, rival: true }), createScenario(11, { ...DEFAULT_SCENARIO, rival: true })];
    for (const w of [a, b]) {
      winGoal(w);
      rivalTick(w, today(w) + 1);
    }
    expect(a.rival!.survey).not.toBeNull();
    expect(a.rival!.survey).toEqual(b.rival!.survey);
    expect(a.rival!.name).toEqual(b.rival!.name);
  });

  it("lays its lines on open land only, its platforms straight in town, crossing other track square on and well apart", () => {
    const { world } = handWorld();
    toMidnight(world);
    toMidnight(world);
    expect(world.rival!.lines).toHaveLength(1);
    expectValidLine(world, world.rival!.lines[0]!);
    let crossings = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const w = createScenario(seed, { ...DEFAULT_SCENARIO, rival: true });
      winGoal(w);
      const day = today(w);
      rivalTick(w, day + 1);
      rivalTick(w, day + 2);
      expect(w.rival!.lines.length, `seed ${seed}`).toBe(1);
      expectValidLine(w, w.rival!.lines[0]!);
      crossings += w.rival!.lines[0]!.path.filter((t) => w.track[t] !== 0).length;
    }
    // Generated maps have the main line between the towns: some lines cross it.
    expect(crossings).toBeGreaterThan(0);
  });

  it("plans a line on a Huge map quickly", () => {
    const world = createMap(7, MAP_SIZES.huge);
    world.money = 1_000_000;
    world.goal = { deadlineDay: 9, startingFunds: 1_000_000, status: "won", connected: [], endedAt: 0, bankrupt: false };
    world.rival = newRival();
    const start = performance.now();
    const plan = choosePair(world);
    const took = performance.now() - start;
    expect(plan).not.toBeNull();
    expect(took).toBeLessThan(200);
  });

  it("builds at most one line on a Small map and two on a Normal one, never two platforms in a town", () => {
    for (const [size, most] of [["small", 1], ["normal", 2]] as const) {
      const world = createScenario(2, { ...MAP_SIZES[size], rival: true });
      expect(rivalMaxLines(world)).toBe(most);
      winGoal(world);
      const day = today(world);
      for (let d = day + 1; d <= day + 40; d++) rivalTick(world, d);
      const rival = world.rival!;
      expect(rival.lines.length, size).toBeGreaterThan(0);
      expect(rival.lines.length, size).toBeLessThanOrEqual(most);
      expect(rivalTowns(world).size).toBe(rival.lines.length * 2);
      const tiles = rival.lines.flatMap((l) => l.path);
      expect(new Set(tiles).size).toBe(tiles.length);
    }
  });

  it("plans again when its platform site is built on, and gives up for a while when there is no room", () => {
    const { world } = handWorld();
    toMidnight(world);
    const survey = world.rival!.survey!;
    const [x, y] = [survey.path[1]! % world.width, Math.floor(survey.path[1]! / world.width)];
    unwrap(world.layTrack(World.trackPath(x - 2, y, x + 2, y)));
    const station = unwrap(world.placeStation(x, y, "x"));
    toMidnight(world);
    const line = world.rival!.lines[0]!;
    expect(line).toBeDefined();
    expect(line.path.some((t) => station.tiles.includes(t))).toBe(false);
    expectValidLine(world, line);

    const again = handWorld();
    const day = toMidnight(again.world) - 1;
    expect(again.world.rival!.survey).not.toBeNull();
    // Every bit of open land round Kingsbury becomes somebody's plot.
    const k = again.towns[1]!;
    for (let oy = -12; oy <= 12; oy++) {
      for (let ox = -12; ox <= 12; ox++) {
        const t = again.world.index(k.x + ox, k.y + oy);
        if (t >= 0 && again.world.isOpenLand(t)) again.world.plotOf[t] = 999;
      }
    }
    const buildDay = toMidnight(again.world);
    expect(buildDay).toBe(day + 2);
    const rival = again.world.rival!;
    expect(rival.survey).toBeNull();
    expect(rival.lines).toEqual([]);
    expect(rival.nextSurveyDay).toBe(buildDay + RIVAL_RETRY_DAYS);
    expect(again.world.news.at(-1)).toMatchObject({ text: "The A&K couldn't lay its line to Kingsbury: the way is built over. It will survey again.", tone: "info" });
  });

  it("can't be built over, bulldozed or joined, only crossed square on", () => {
    const { world, towns } = handWorld();
    const line = openNow(world, towns[0]!, towns[1]!);
    const layer = world.rivalLayer!;
    const w = world.width;
    const xy = (t: number): [number, number] => [t % w, Math.floor(t / w)];
    // A stretch of its line running straight along x, clear of other track, with open land either side.
    const i = line.path.findIndex((t, k) => {
      if (k < 4 || k > line.path.length - 5 || layer.track[t] !== (bit(E) | bit(W)) || world.track[t] !== 0) return false;
      const [x, y] = xy(t);
      return [-2, -1, 1, 2].every((oy) => world.isOpenLand(world.index(x, y + oy)));
    });
    expect(i).toBeGreaterThan(0);
    const tile = line.path[i]!;
    const [x, y] = xy(tile);
    const along = [xy(line.path[i - 1]!), xy(tile), xy(line.path[i + 1]!)];
    expect(world.checkTrack(along)).toBe("The A&K Railroad owns this line: your track can only cross it straight across");
    expect(world.checkTrack([[x, y - 1], [x, y]])).toBe("The A&K Railroad owns this line: your track can only cross it straight across");
    unwrap(world.layTrack(World.trackPath(x, y - 2, x, y + 2)));
    expect(world.track[tile]).toBe(bit(N) | bit(S));
    expect(layer.track[tile]).toBe(bit(E) | bit(W));
    // The Track tool's own route only ever crosses it.
    for (const [ax, ay, bx, by] of [[x - 3, y - 3, x + 3, y + 3], [x + 1, y - 4, x + 6, y + 4], [x - 6, y + 3, x + 2, y - 3]] as const) {
      const path = world.planTrack(ax, ay, bx, by);
      if (!path) continue;
      expect(world.checkTrack(path)).toBeNull();
      for (const [k, [px, py]] of path.entries()) {
        if (!world.rivalAt(world.index(px, py))) continue;
        expect(k).toBeGreaterThan(0);
        expect(k).toBeLessThan(path.length - 1);
        const [bxx, byy] = path[k - 1]!;
        const [cx, cy] = path[k + 1]!;
        expect(px - bxx).toBe(cx - px);
        expect(py - byy).toBe(cy - py);
      }
    }
    expect(world.planTrack(x, y, x + 3, y + 3)).toBeNull();
    const [mx, my] = xy(line.path[1]!);
    expect(world.checkStation(mx, my, "x")).toBe("The A&K Railroad owns this line: build your stations off it");
    expect(world.checkStation(x + 1, y, "x")).toBe("The A&K Railroad owns this line: build your stations off it");
    const [ox, oy] = xy(line.path[i + 2]!);
    expect(world.placeBusiness(ox, oy, "shop")).toEqual({ ok: false, reason: "The A&K Railroad's line is in the way" });
    expect(world.buyPlot(ox, oy)).toEqual({ ok: false, reason: "The A&K Railroad's line is in the way" });
    expect(world.bulldoze(ox, oy)).toEqual({ ok: false, reason: "This line belongs to the A&K Railroad" });
    expect(world.checkSignal(x, y)).not.toBeNull();
    // Bulldozing the crossing takes up only your piece.
    expect(unwrap(world.bulldoze(x, y))).toBe("track");
    expect(world.track[tile]).toBe(0);
    expect(world.rivalAt(tile)).toBe(true);
    for (const t of towns) world.developTown(t, 400);
    for (const t of layer.tiles) expect(world.buildingOf[t]).toBe(-1);
  });

  it("takes a share of the riders between its towns, by your service in the town they set out from", () => {
    for (const rating of [0.8, 0.5, 0.2]) {
      const make = (withRival: boolean) => {
        const hand = handWorld("three");
        const { world, towns, train } = hand;
        // The train stays put: the towns are linked, but nobody boards.
        train.status = "idle";
        if (withRival) {
          openNow(world, towns[0]!, towns[1]!);
          // One between Dunmore and Pinehurst, which you don't link: it takes nothing there.
          openNow(world, towns[2]!, towns[3]!);
          for (const t of world.rivalTrains) t.status = "idle";
        } else world.rival = null;
        for (const t of towns) t.rating = rating;
        world.time = 10 * 60;
        return hand;
      };
      const plain = make(false);
      const rivalled = make(true);
      run(plain.world, 120);
      run(rivalled.world, 120);
      const bound = (station: Station, to: Town) => station.waiting.filter((g) => g.to === to.id).reduce((s, g) => s + g.count, 0);
      const [a, k, d] = rivalled.towns;
      const share = rating >= 0.7 ? RIVAL_SHARE.good : rating >= 0.4 ? RIVAL_SHARE.fair : RIVAL_SHARE.poor;
      expect(rivalShare(rivalled.world, a!.id, k!.id)).toBe(share);
      const before = bound(plain.stations[0]!, plain.towns[1]!);
      const after = bound(rivalled.stations[0]!, k!);
      expect(before).toBeGreaterThan(10);
      expect(Math.abs(after - (1 - share) * before)).toBeLessThanOrEqual(2);
      expect(bound(rivalled.stations[0]!, d!)).toBe(bound(plain.stations[0]!, plain.towns[2]!));
      expect(bound(rivalled.stations[2]!, a!)).toBe(bound(plain.stations[2]!, plain.towns[0]!));
      expect(rivalled.world.rival!.takenToday[a!.id]).toBe(before - after);
      expect(rivalled.world.rival!.takenToday[d!.id] ?? 0).toBe(0);
      expect(rivalled.world.commutes()).toEqual(plain.world.commutes());
    }
  });

  it("keeps the coach company out of the towns it serves", () => {
    const { world, towns } = handWorld();
    openNow(world, towns[0]!, towns[1]!);
    for (const t of towns) t.rating = 0.3;
    let coaches = 0;
    for (let day = 1; day <= 200; day++) {
      world.events = [];
      rollEvent(world, day * MINUTES_PER_DAY);
      for (const e of world.events) {
        if (e.kind !== "coaches") continue;
        coaches++;
        expect([towns[0]!.id, towns[1]!.id]).not.toContain(e.townId);
      }
    }
    expect(coaches).toBeGreaterThan(0);
  });

  it("runs its train between its platforms, taking turns with yours at a crossing", () => {
    const world = new World(40, 20);
    world.addTown("Ashford", 4, 4, [world.index(4, 4)]);
    world.addTown("Kingsbury", 30, 4, [world.index(30, 4)]);
    world.rival = { ...newRival(), name: "Ashford & Kingsbury", short: "A&K" };
    // 20 tiles along y = 10, across your north–south line at x = 15.
    unwrap(world.layTrack(World.trackPath(15, 2, 15, 18)));
    const path = Array.from({ length: 20 }, (_, k) => world.index(5 + k, 10));
    const line: RivalLine = { id: 1, fromTownId: 1, toTownId: 2, openedDay: 1, path };
    world.rival.lines.push(line);
    world.rival.nextLineId = 2;
    buildRivalLayer(world);
    const rival = placeRivalTrain(world, line);
    const crossing = world.index(15, 10);
    expect(world.rivalAt(crossing)).toBe(true);
    // It reaches the far platform and comes back.
    const ends = new Set<number>();
    for (let m = 0; m < 120; m += 0.5) {
      world.step(0.5);
      if (rival.status === "dwelling") ends.add(rival.path[0]!.tile);
    }
    expect(ends).toEqual(new Set([path[0]!, path.at(-1)!]));

    // One of yours standing on the crossing holds it up until it clears.
    const yours = createTrainAt(world.nextTrainId++, 0xd8433b, 1, "passenger", [world.index(15, 9), crossing], S, "american");
    world.trains.push(yours);
    for (let m = 0; m < 120 && !(rival.status === "blocked"); m += 0.5) world.step(0.5);
    expect(rival.status).toBe("blocked");
    expect(rival.blockedBy).toBe(yours.id);
    world.trains.splice(world.trains.indexOf(yours), 1);
    world.step(1);
    expect(rival.status).not.toBe("blocked");

    // On the crossing itself, it holds up one of yours, which says who it is waiting for.
    world.addTown("Northby", 15, 1, [world.index(14, 1)]);
    const north = unwrap(world.placeStation(15, 3, "y"));
    const south = unwrap(world.placeStation(15, 17, "y"));
    const train = unwrap(world.addTrain(north.id, 1));
    unwrap(world.setTimetable(train.id, [{ stationId: south.id, dwell: 2, departures: [] }, { stationId: north.id, dwell: 2, departures: [] }]));
    // The two shuttle back and forth at their own pace, and only now and then reach the crossing together.
    let heldByRival = false;
    for (let m = 0; m < 600; m += 0.25) {
      world.step(0.25);
      const theirs = new Set(world.rivalTrains.flatMap((t) => t.path.map((s) => s.tile)));
      for (const t of world.trains) for (const s of t.path) expect(theirs.has(s.tile)).toBe(false);
      if (train.status === "blocked" && train.blockedBy === rival.id) {
        heldByRival = true;
        expect(world.rivalTrainById(train.blockedBy)!.name).toBe("A&K 1");
        // Its way round a hold-up, if any, ignores the rival's train.
        expect(() => world.suggestLoop(train.id)).not.toThrow();
        expect(world.jam(train)).toBeUndefined();
      }
    }
    expect(heldByRival).toBe(true);
  });

  it("takes its full share of a town's riders when only one or two set out an hour", () => {
    for (const [rating, share] of [[0.8, RIVAL_SHARE.good], [0.5, RIVAL_SHARE.fair], [0.2, RIVAL_SHARE.poor]] as const) {
      const { world, towns } = handWorld();
      const [a, k] = [towns[0]!, towns[1]!];
      openNow(world, a, k);
      a.rating = rating;
      let taken = 0;
      let sent = 0;
      // A day of the trickle a generated map's towns send: 1 or 2 riders an hour.
      for (let hour = 0; hour < 288; hour++) {
        const count = 1 + (hour % 3 === 0 ? 1 : 0);
        sent += count;
        const take = rivalTake(world, a.id, k.id, count);
        expect(take).toBeGreaterThanOrEqual(0);
        expect(take).toBeLessThanOrEqual(count);
        taken += take;
      }
      expect(Math.abs(taken - share * sent)).toBeLessThanOrEqual(1);
      expect(world.rival!.takenToday[a.id]).toBe(taken);
      expect(world.rival!.owed[a.id]).toBeLessThan(1);
      // None from a town it has no line from to there.
      expect(rivalTake(world, a.id, towns[2]!.id, 2)).toBe(0);
    }
  });

  it("takes its share across the hours on a world whose towns send riders a few at a time", () => {
    const make = (withRival: boolean) => {
      const world = new World(80, 40);
      // Two hamlets: one single-storey home each, so an hour sends a rider or two.
      const towns = [world.addTown("Ashford", 10, 10, [world.index(10, 10)]), world.addTown("Kingsbury", 40, 10, [world.index(40, 10)])];
      for (const t of towns) t.residents = Math.round(world.capacity(t) * 0.82);
      world.money = 50_000_000;
      world.goal = { deadlineDay: 99, startingFunds: 50_000_000, status: "won", connected: [], endedAt: 0, bankrupt: false };
      unwrap(world.layTrack(World.trackPath(6, 14, 44, 14)));
      const stations = [unwrap(world.placeStation(10, 14, "x")), unwrap(world.placeStation(40, 14, "x"))];
      const train = unwrap(world.addTrain(stations[0]!.id, 2));
      unwrap(world.setTimetable(train.id, stations.map((s) => ({ stationId: s.id, dwell: 5, departures: [] }))));
      train.status = "idle";
      world.rival = newRival();
      if (withRival) {
        openNow(world, towns[0]!, towns[1]!);
        for (const t of world.rivalTrains) t.status = "idle";
      } else world.rival = null;
      for (const t of towns) t.rating = 0.5;
      return { world, towns, stations };
    };
    const plain = make(false);
    const rivalled = make(true);
    run(plain.world, 20 * 60, 1);
    run(rivalled.world, 20 * 60, 1);
    const bound = (s: Station, to: Town) => s.waiting.filter((g) => g.to === to.id).reduce((n, g) => n + g.count, 0);
    const before = bound(plain.stations[0]!, plain.towns[1]!);
    const after = bound(rivalled.stations[0]!, rivalled.towns[1]!);
    expect(before).toBeGreaterThan(5);
    expect(before).toBeLessThan(60);
    expect(Math.abs(after - (1 - RIVAL_SHARE.fair) * before)).toBeLessThanOrEqual(1.5);
  });

  it("names the share from each town when their service differs", () => {
    const { world, towns } = handWorld();
    const [a, k] = [towns[0]!, towns[1]!];
    const line = openNow(world, a, k);
    a.rating = 0.9;
    k.rating = 0.1;
    expect(rivalShareText(world, line)).toBe("Takes 25% from Ashford (Good), 60% from Kingsbury (Poor)");
    k.rating = 0.8;
    expect(rivalShareText(world, line)).toBe("Takes 25% of riders between them · your service Good");
  });

  it("doesn't move in on a town where a coach company runs", () => {
    const { world, towns } = handWorld();
    for (const t of towns) t.rating = 0.5;
    expect(choosePair(world)).toMatchObject({ fromTownId: towns[0]!.id, toTownId: towns[1]!.id });
    world.events.push({ id: world.nextEventId++, kind: "coaches", townId: towns[0]!.id, factoryId: null, until: 99 * MINUTES_PER_DAY });
    const plan = choosePair(world);
    expect(plan).not.toBeNull();
    expect([plan!.fromTownId, plan!.toTownId]).not.toContain(towns[0]!.id);
    // Nor does a coach company come to a town it is surveying.
    world.events = [];
    world.rival!.survey = { fromTownId: towns[0]!.id, toTownId: towns[1]!.id, buildDay: 99, path: [] };
    for (let day = 1; day <= 200; day++) {
      world.events = [];
      rollEvent(world, day * MINUTES_PER_DAY);
      for (const e of world.events) if (e.kind === "coaches") expect([towns[0]!.id, towns[1]!.id]).not.toContain(e.townId);
    }
  });

  it("keeps crossings as far from the platform it leaves as from the one it reaches", () => {
    const world = new World(60, 30);
    world.addTown("Ashford", 4, 4, [world.index(4, 4)]);
    world.addTown("Kingsbury", 50, 4, [world.index(50, 4)]);
    unwrap(world.layTrack(World.trackPath(10, 0, 10, 29)));
    unwrap(world.layTrack(World.trackPath(36, 0, 36, 29)));
    const t = (x: number, y: number) => world.index(x, y);
    const from = { tiles: [t(5, 10), t(6, 10), t(7, 10)], beyond: t(8, 10), out: E };
    const to = { tiles: [t(42, 10), t(41, 10), t(40, 10)], beyond: t(39, 10), out: W };
    // Your line at x = 10 is just 2 tiles past the platform it leaves: the way must bend to keep clear.
    for (const [a, b] of [[from, to], [to, from]] as const) {
      const walk = rivalWalk(world, a, b)!;
      expect(walk).not.toBeNull();
      const path = [...a.tiles, ...walk, ...[...b.tiles].reverse()];
      const crossings = path.map((tile, i) => (world.track[tile] !== 0 ? i : -1)).filter((i) => i >= 0);
      expect(crossings).toHaveLength(2);
      expect(crossings[0]! - 2).toBeGreaterThan(3);
      expect(path.length - 3 - crossings.at(-1)!).toBeGreaterThan(3);
    }
  });

  it("says it is still looking for room rather than giving a date that never comes", () => {
    const { world, towns } = handWorld();
    const line = openNow(world, towns[0]!, towns[1]!);
    const rival = world.rival!;
    rival.nextSurveyDay = line.openedDay + RIVAL_LINE_EVERY_DAYS;
    expect(rivalNextText(world)).toMatch(/^Plans another line about /);
    // Its survey found no room: it tries again in a couple of months, with no date to promise.
    rival.nextSurveyDay = line.openedDay + RIVAL_LINE_EVERY_DAYS + RIVAL_RETRY_DAYS;
    expect(rivalNextText(world)).toBe("Looking for room for another line: none found yet");
    openNow(world, towns[2]!, towns[3]!);
    expect(rivalNextText(world)).toBe("No more lines planned");
  });
});
