import { z } from "zod";
import { CARD_IDS, MAX_HEAT } from "./cards";
import { DIRS, E, S, bit, edgesOf, opposite } from "./dir";
import { STATION_UPGRADES, emptyLedger, emptyTrainDay, emptyTrainYear } from "./economy";
import { freshEra, refreshEraMods, wornIron } from "./era";
import { MAX_LEVEL, USES } from "./growth";
import { MISSION_IDS } from "./mission";
import { MODELS, type ModelId, isModelId } from "./models";
import { CARGOES, type Cargo, FACTORY_KIND_IDS, FACTORY_MAX_LEVEL, STOCKPILE_CAPACITY, stockTotal } from "./industry";
import { RIVAL_TRAIN_ID_BASE, type Rival, buildRivalLayer, placeRivalTrain, rivalProblem } from "./rival";
import type { RouteStep, Seg } from "./route";
import type { Terrain } from "./terrain";
import { FIRST_START_YEAR, LAST_START_YEAR } from "./time";
import { MAX_CARS, type Train, cargoCapacity } from "./train";
import { nameEngine } from "./engines";
import { NAME_MAX, QUOTA_KINDS, type Result, STATION_LENGTH, type Station, World, axisOf, yardSides } from "./world";

/**
 * Save files are plain JSON. `version` changes whenever the shape does; older versions are refused
 * with a clear message rather than half-loaded, because a misread save silently corrupts a game.
 */
export const SAVE_FORMAT = "simtrain-save";
export const SAVE_VERSION = 8;

const TERRAIN_CODE: Record<Terrain, string> = { grass: "g", water: "w", forest: "f", hill: "h", mountain: "m", rock: "r", marsh: "s" };
const TERRAIN_BY_CODE: Record<string, Terrain> = Object.fromEntries(Object.entries(TERRAIN_CODE).map(([t, c]) => [c, t as Terrain]));

const dir = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const tile = z.number().int().nonnegative();
const seg = z.tuple([tile, dir, dir]);
const minutes = z.number().finite().nonnegative();
const tonnes = z.number().int().nonnegative();
const yardTonnes = tonnes.max(STOCKPILE_CAPACITY);
/** A yard's tonnes of each cargo. */
const stock = z.object(Object.fromEntries(CARGOES.map((c) => [c, yardTonnes])) as Record<Cargo, typeof yardTonnes>);
const name = z.string().min(1).max(80);
const count = z.number().int().nonnegative();
const money = z.number().int();
const trainDay = z.object({
  trips: count,
  departures: count,
  riders: count,
  boarded: count,
  waited: z.number().finite().nonnegative(),
  leftBehind: count,
  loaded: count,
  delivered: count,
  seatsFilled: count,
  seatsRun: count,
  earned: money,
  running: money,
  breakdowns: count.default(0),
  stops: z.record(z.string(), z.object({ on: count, off: count })),
});
// `business` is missing from games saved before businesses.
// `tax` is missing from games saved before the yearly close.
const ledger = z.object({
  fares: money,
  freight: money,
  running: money,
  upkeep: money,
  interest: money,
  building: money,
  business: money.default(0),
  // Missing from games saved before town requests.
  requests: money.default(0),
  tax: money.default(0),
});
const lineResult = z.object({ trainId: z.number().int().positive(), name, profit: money }).nullable();
const daySnapshot = z.object({
  day: z.number().int().positive(),
  money: z.number().nullable(),
  netWorth: z.number().nullable(),
  profit: z.number(),
  riders: count,
  tonnes: z.number().nonnegative(),
  population: z.record(z.string(), count),
  lines: z.record(z.string(), z.number()),
});
const hourSnapshot = z.object({
  hour: count,
  population: z.record(z.string(), count),
});

const yearReport = z.object({
  year: z.number().int().positive(),
  ledger,
  operatingProfit: money,
  tax: money,
  netWorth: money.nullable(),
  businessValue: money.nullable(),
  // Missing from years closed before land.
  landValue: money.nullable().default(null),
  population: count,
  populationBefore: count,
  riders: count,
  tonnes: count,
  best: lineResult,
  worst: lineResult,
  grew: z.object({ townId: z.number().int().positive(), name, from: count, to: count }).nullable(),
  // Missing from reports saved before yearly targets.
  targets: z.array(z.object({ name: z.string(), met: z.boolean() })).default([]),
});

const saveSchema = z.object({
  format: z.literal(SAVE_FORMAT),
  version: z.number().int(),
  width: z.number().int().min(1).max(512),
  height: z.number().int().min(1).max(512),
  terrain: z.string().regex(/^[gwfhmrs]*$/),
  track: z.string().regex(/^[0-9a-f]*$/),
  mainLine: z.array(tile),
  // Missing from games saved before signals.
  signals: z.array(tile).default([]),
  // Tiles of iron rail, with the day each was laid.
  ironRails: z.array(z.tuple([tile, z.number().int()])),
  time: minutes,
  startYear: z.number().int().min(FIRST_START_YEAR).max(LAST_START_YEAR),
  nextStationId: z.number().int().positive(),
  nextTrainId: z.number().int().positive(),
  // Missing from games saved before businesses, along with the businesses themselves.
  nextBusinessId: z.number().int().positive().default(1),
  businesses: z
    .array(
      z.object({
        id: z.number().int().positive(),
        kind: z.enum(["shop", "hotel", "office"]),
        x: z.number().int().nonnegative(),
        y: z.number().int().nonnegative(),
        townId: z.number().int().positive(),
        boughtPopulation: count,
        lastHour: z.number().int(),
        earnedToday: z.number().int(),
        earnedYesterday: z.number().int(),
        earnedYear: z.number().int().default(0),
      }),
    )
    .default([]),
  // Missing from games saved before land, along with the plots themselves.
  nextPlotId: z.number().int().positive().default(1),
  plots: z
    .array(z.object({ id: z.number().int().positive(), tile, townId: z.number().int().positive(), boughtPopulation: count, paid: count }))
    .default([]),
  money: z.number().int().nullable(),
  loan: count,
  ledger: z.object({ today: ledger, yesterday: ledger }),
  // Missing from games saved before the yearly close: their first year counts from where they are.
  yearLedger: ledger.default(() => emptyLedger()),
  years: z.array(yearReport).default([]),
  // Missing from games saved before the charts: their history starts from where they are.
  history: z.array(daySnapshot).default([]),
  // Missing from games saved before the hourly population chart: it starts from the next hour.
  populationHours: z.array(hourSnapshot).default([]),
  yearTargets: z.object({ year: z.number().int().positive(), netWorth: money, riders: count }).nullable().default(null),
  yearStartPopulation: z.record(z.string(), count).default({}),
  // Missing from games saved before the campaign: they aren't campaign maps.
  campaign: z.object({ level: count }).nullable().default(null),
  // Missing from games saved before missions: they aren't missions.
  mission: z.enum(MISSION_IDS).nullable().default(null),
  // Missing from games saved before runs: they aren't runs.
  run: z
    .object({
      seed: z.number().int().nonnegative(),
      cards: z.array(z.enum(CARD_IDS)),
      offer: z.array(z.enum(CARD_IDS)).nullable(),
      status: z.enum(["playing", "won", "lost"]),
      reason: z.enum(["bankrupt", "targets", "goal"]).nullable(),
      endedAt: minutes.nullable(),
      score: money.nullable(),
      // Missing from runs saved before daily runs and heat: an ordinary run at heat 0.
      daily: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
      heat: z.number().int().min(0).max(MAX_HEAT).default(0),
    })
    .nullable()
    .default(null),
  // Missing from games saved before town requests and happenings on the map: none open.
  nextRequestId: z.number().int().positive().default(1),
  requests: z
    .array(
      z.object({
        id: z.number().int().positive(),
        kind: z.enum(["deliver", "link", "riders", "petition", "haul"]),
        // Null for a haul, which a factory offers.
        townId: z.number().int().positive().nullable(),
        // Missing from games saved before petitions and haulage.
        factoryId: z.number().int().positive().nullable().default(null),
        cargo: z.enum(CARGOES).nullable(),
        toTownId: z.number().int().positive().nullable(),
        amount: count,
        progress: count,
        reward: money,
        // Missing from games saved before contracts: every request then was under way.
        accepted: z.boolean().default(true),
        dueAt: minutes,
        rate: count.default(0),
      }),
    )
    .default([]),
  // Missing from games saved before the world's sandbox offers: no offer history.
  offerLog: z.record(z.string(), z.number().int()).default({}),
  nextEventId: z.number().int().positive().default(1),
  // Missing from games saved before engines had numbers: numbered from the trains' ids.
  nextEngineNo: z.number().int().positive().optional(),
  events: z
    .array(
      z.object({
        id: z.number().int().positive(),
        kind: z.enum(["festival", "coaches", "boom", "strike"]),
        townId: z.number().int().positive().nullable(),
        factoryId: z.number().int().positive().nullable(),
        until: minutes,
      }),
    )
    .default([]),
  // Missing from games saved before eras: nothing has come yet, and the first midnight in business starts the count.
  nextBeatId: z.number().int().positive().default(1),
  era: z
    .object({
      since: count.nullable(),
      lastBeatDay: count.nullable(),
      lastPanicDay: count.nullable(),
      beats: z.array(
        z.object({
          id: z.number().int().positive(),
          kind: z.enum(["panic", "loco", "rails"]),
          name: z.string().min(1).max(60),
          day: count,
          until: minutes.nullable(),
          choice: z.enum(["ride", "cut", "tradeIn", "keep", "relay", "wait"]).nullable(),
          // Checked against the models on load: an unknown one is damage.
          from: z.array(z.string().max(40)),
          to: z.string().max(40).nullable(),
          estimate: money,
          target: money.nullable().default(null),
        }),
      ),
      pending: z.number().int().positive().nullable(),
      railsAt: count.nullable(),
      offeredModels: z.array(z.string().max(40)),
    })
    .default(freshEra),
  // Missing from games saved before milestones: records begin at their next midnight.
  milestones: z
    .array(z.object({ id: z.string().max(80), day: count.nullable(), text: z.string().max(200) }))
    .nullable()
    .default(null),
  // Missing from games saved before the replay: nothing to replay yet.
  growth: z.array(z.object({ day: count, changes: z.array(count) })).default([]),
  growthToday: z.array(count).default([]),
  redMidnights: count,
  bankruptAt: minutes.nullable(),
  // Missing from games saved before the cheat: off.
  unlimitedMoney: z.boolean().default(false),
  // Missing from games saved before the rival railroad: none comes. Its track is worked out again on load.
  rival: z
    .object({
      name: z.string().max(80).nullable(),
      short: z.string().max(80).nullable(),
      nextSurveyDay: z.number().int().nullable(),
      survey: z
        .object({ fromTownId: z.number().int().positive(), toTownId: z.number().int().positive(), buildDay: z.number().int(), path: z.array(tile) })
        .nullable(),
      lines: z.array(
        z.object({ id: z.number().int().positive(), fromTownId: z.number().int().positive(), toTownId: z.number().int().positive(), openedDay: z.number().int(), path: z.array(tile) }),
      ),
      nextLineId: z.number().int().positive(),
      takenToday: z.record(z.string(), count).default({}),
      takenYesterday: z.record(z.string(), count).default({}),
      takenYear: count.default(0),
      takenLastYear: count.default(0),
      owed: z.record(z.string(), z.number().min(0).max(1)).default({}),
    })
    .nullable()
    .default(null),
  // Where each of its trains is on its line; missing from games saved before they were kept, whose
  // trains start again at their first platforms.
  rivalTrains: z
    .array(
      z.object({
        id: z.number().int().positive(),
        path: z.array(seg).min(1),
        progress: z.number().min(0).max(1),
        stopIndex: z.number().int().min(0).max(1),
        status: z.enum(["idle", "running", "dwelling", "blocked", "noRoute", "away"]),
        route: z.array(z.union([seg, z.literal("reverse")])),
        departAt: minutes,
        retryAt: minutes,
        blockedBy: z.number().int().positive().nullable(),
        lastTownId: z.number().int().positive().nullable(),
        builtAt: minutes,
        // Its engine's miles, so a reloaded rival train is the same one; 0 in games saved before they were kept.
        miles: z.number().min(0).default(0),
      }),
    )
    .optional(),
  towns: z.array(
    z.object({
      id: z.number().int().positive(),
      name,
      x: z.number().int().nonnegative(),
      y: z.number().int().nonnegative(),
      /** Building tiles with their storeys, in the order they were built. */
      buildings: z.array(z.tuple([tile, z.number().int().min(1).max(MAX_LEVEL)])),
      minStoreys: count,
      rating: z.number().min(0).max(1).nullable(),
      served: count,
      waited: z.number().finite().nonnegative(),
      lost: count,
      servedToday: count,
      lostToday: count,
      poorSince: minutes.nullable(),
      residents: count,
      // Missing from games saved before people moved between towns.
      movedIn: count.default(0),
      movedOut: count.default(0),
      // Missing from games saved before homes and jobs: worked out from the land on load. In the order of `buildings`.
      uses: z.array(z.enum(USES)).optional(),
    }),
  ),
  factories: z.array(
    z.object({
      id: z.number().int().positive(),
      name,
      kind: z.enum(FACTORY_KIND_IDS),
      x: z.number().int().nonnegative(),
      y: z.number().int().nonnegative(),
      closed: z.boolean().default(false),
      // Missing from games saved before factories grew: they start at level 1, with a fresh day.
      level: z.number().int().min(1).max(FACTORY_MAX_LEVEL).default(1),
      madeToday: count.default(0),
      lostToday: count.default(0),
      lossDays: count.default(0),
    }),
  ),
  goal: z
    .object({
      deadlineDay: z.number().int().positive(),
      startingFunds: z.number().int().nonnegative(),
      status: z.enum(["playing", "won", "lost"]),
      connected: z.array(z.number().int().positive()),
      endedAt: minutes.nullable(),
      bankrupt: z.boolean(),
      // Missing from goals saved before missions, and on the goal of connecting the towns.
      steel: z.object({ target: z.number().int().positive(), made: count }).optional(),
      // Missing from goals saved before counted goals, and on every other goal.
      quota: z.object({ kind: z.enum(QUOTA_KINDS), target: z.number().int().positive(), done: count }).optional(),
    })
    .nullable(),
  stations: z.array(
    z.object({
      id: z.number().int().positive(),
      name,
      kind: z.enum(["passenger", "freight", "exit"]),
      axis: z.enum(["x", "y"]),
      tiles: z.array(tile).length(STATION_LENGTH),
      yard: z.array(tile),
      townId: z.number().int().positive().nullable(),
      factoryId: z.number().int().positive().nullable(),
      stock,
      // `to` is missing from games saved before riders had destinations: they take any train to another town.
      waiting: z.array(
        z.object({ count, since: minutes, to: z.number().int().positive().nullable().default(null), via: z.number().int().positive().nullable().default(null) }),
      ),
      arrived: z.object({ riders: count, riderTiles: z.number().nonnegative() }).default(() => ({ riders: 0, riderTiles: 0 })),
      exit: dir.nullable(),
      // Missing from games saved before station upgrades: none built.
      level: z.number().int().min(0).max(STATION_UPGRADES.length).default(0),
      // Missing from games saved before yards were credited with what towns build: nothing yet.
      fed: z.object({ today: count, total: count }).default(() => ({ today: 0, total: 0 })),
    }),
  ),
  trains: z.array(
    z.object({
      id: z.number().int().positive(),
      name,
      color: z.number().int().min(0).max(0xffffff),
      cars: z.number().int().min(1).max(MAX_CARS),
      kind: z.enum(["passenger", "freight"]),
      model: z.string().refine(isModelId),
      cargo: tonnes,
      cargoKind: z.enum(CARGOES).nullable(),
      // Missing from games saved before freight paid by distance: their load pays the flat part only.
      cargoFrom: z.number().int().positive().nullable().default(null),
      passengers: z.array(
        z.object({
          count,
          from: z.number().int().positive(),
          to: z.number().int().positive().nullable().default(null),
          via: z.number().int().positive().nullable().default(null),
        }),
      ),
      // Missing from games saved before the Lines report; they start it from nothing.
      stats: z.object({ today: trainDay, yesterday: trainDay }).default(() => ({ today: emptyTrainDay(), yesterday: emptyTrainDay() })),
      year: z.object({ earned: money, running: money, riders: count, delivered: count }).default(() => emptyTrainYear()),
      // Missing from games saved before line milestones: counted from when they're loaded.
      carried: count.default(0),
      path: z.array(seg).min(1),
      progress: z.number().min(0).max(1),
      stops: z.array(
        z.object({
          stationId: z.number().int().positive(),
          dwell: minutes,
          departures: z.array(z.number().int().min(0).max(1439)),
          freight: z.enum(["none", "load", "unload"]),
        }),
      ),
      stopIndex: z.number().int().nonnegative(),
      status: z.enum(["idle", "running", "dwelling", "blocked", "noRoute", "away"]),
      route: z.array(z.union([seg, z.literal("reverse")])),
      departAt: minutes,
      retryAt: minutes,
      blockedBy: z.number().int().positive().nullable(),
      lastTownId: z.number().int().positive().nullable(),
      railway: z.boolean(),
      // Missing from games saved before trains wore out: they count as new when loaded.
      builtAt: minutes.optional(),
      brokenUntil: minutes.nullable().default(null),
      // Missing from games saved before engines had numbers and names: each gets one, with no miles yet.
      engine: z
        .object({
          no: z.number().int().positive(),
          name: z.string().min(1).max(NAME_MAX),
          since: minutes,
          home: z.number().int().positive().nullable(),
          miles: z.number().min(0),
        })
        .optional(),
      // Missing from games saved before lines paid for their trains: not tracked, rather than guessed.
      life: z.object({ earned: money, running: money, invested: money, paidAt: minutes.nullable() }).nullable().default(null),
    }),
  ),
});

export type SaveData = z.infer<typeof saveSchema>;

type SegTuple = [number, Seg["entry"], Seg["exit"]];

function segToTuple(s: Seg): SegTuple {
  return [s.tile, s.entry, s.exit];
}

function tupleToSeg([t, entry, exit]: SegTuple): Seg {
  return { tile: t, entry, exit };
}

export function serializeWorld(world: World): SaveData {
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    width: world.width,
    height: world.height,
    terrain: world.terrain.map((t) => TERRAIN_CODE[t]).join(""),
    track: Array.from(world.track, (m) => m.toString(16)).join(""),
    mainLine: [...world.mainLine].sort((a, b) => a - b),
    signals: [...world.signals].sort((a, b) => a - b),
    ironRails: [...world.ironRails].sort((a, b) => a[0] - b[0]),
    time: world.time,
    startYear: world.startYear,
    nextStationId: world.nextStationId,
    nextTrainId: world.nextTrainId,
    nextBusinessId: world.nextBusinessId,
    businesses: world.businesses.map((b) => ({
      id: b.id,
      kind: b.kind,
      x: b.x,
      y: b.y,
      townId: b.townId,
      boughtPopulation: b.boughtPopulation,
      lastHour: b.lastHour,
      earnedToday: b.earnedToday,
      earnedYesterday: b.earnedYesterday,
      earnedYear: b.earnedYear,
    })),
    nextPlotId: world.nextPlotId,
    plots: world.plots.map((p) => ({ ...p })),
    money: world.money,
    loan: world.loan,
    ledger: { today: { ...world.ledger.today }, yesterday: { ...world.ledger.yesterday } },
    yearLedger: { ...world.yearLedger },
    years: structuredClone(world.years),
    history: structuredClone(world.history),
    populationHours: structuredClone(world.populationHours),
    yearTargets: world.yearTargets ? { ...world.yearTargets } : null,
    yearStartPopulation: Object.fromEntries(Object.entries(world.yearStartPopulation).map(([k, v]) => [k, v])),
    campaign: world.campaign ? { ...world.campaign } : null,
    mission: world.mission,
    run: world.run ? { ...world.run, cards: [...world.run.cards], offer: world.run.offer ? [...world.run.offer] : null } : null,
    nextRequestId: world.nextRequestId,
    requests: world.requests.map((r) => ({ ...r })),
    offerLog: { ...world.offerLog },
    nextEventId: world.nextEventId,
    nextEngineNo: world.nextEngineNo,
    events: world.events.map((e) => ({ ...e })),
    nextBeatId: world.nextBeatId,
    era: structuredClone(world.era),
    milestones: world.milestones ? world.milestones.map((m) => ({ ...m })) : null,
    growth: world.growth.map((g) => ({ day: g.day, changes: [...g.changes] })),
    growthToday: [...world.growthToday],
    redMidnights: world.redMidnights,
    bankruptAt: world.bankruptAt,
    unlimitedMoney: world.unlimitedMoney,
    rival: world.rival ? structuredClone(world.rival) : null,
    rivalTrains: world.rivalTrains.map((t) => ({
      id: t.id,
      path: t.path.map(segToTuple),
      progress: t.progress,
      stopIndex: t.stopIndex,
      status: t.status,
      route: t.route.map((step) => (step === "reverse" ? step : segToTuple(step))),
      departAt: t.departAt,
      retryAt: t.retryAt,
      blockedBy: t.blockedBy,
      lastTownId: t.lastTownId,
      builtAt: t.builtAt,
      miles: t.engine.miles,
    })),
    towns: world.towns.map((t) => ({
      id: t.id,
      name: t.name,
      x: t.x,
      y: t.y,
      buildings: t.buildings.map((b): [number, number] => [b, world.buildingLevel[b]!]),
      minStoreys: t.minStoreys,
      rating: t.rating,
      served: t.served,
      waited: t.waited,
      lost: t.lost,
      servedToday: t.servedToday,
      lostToday: t.lostToday,
      poorSince: t.poorSince,
      residents: t.residents,
      movedIn: t.movedIn,
      movedOut: t.movedOut,
      uses: t.buildings.map((b) => USES[world.buildingUse[b]!]!),
    })),
    factories: world.factories.map((f) => ({
      id: f.id,
      name: f.name,
      kind: f.kind,
      x: f.x,
      y: f.y,
      closed: f.closed,
      level: f.level,
      madeToday: f.madeToday,
      lostToday: f.lostToday,
      lossDays: f.lossDays,
    })),
    goal: world.goal
      ? {
          ...world.goal,
          connected: [...world.goal.connected],
          ...(world.goal.steel ? { steel: { ...world.goal.steel } } : {}),
          ...(world.goal.quota ? { quota: { ...world.goal.quota } } : {}),
        }
      : null,
    stations: [...world.stations.values()].map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      axis: s.axis,
      tiles: [...s.tiles],
      yard: [...s.yard],
      townId: s.townId,
      factoryId: s.factoryId,
      stock: { ...s.stock },
      waiting: s.waiting.map((g) => ({ ...g })),
      arrived: { ...s.arrived },
      exit: s.exit,
      level: s.level,
      fed: { ...s.fed },
    })),
    trains: world.trains.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      cars: t.cars,
      kind: t.kind,
      model: t.model,
      cargo: t.cargo,
      cargoKind: t.cargoKind,
      cargoFrom: t.cargoFrom,
      passengers: t.passengers.map((g) => ({ ...g })),
      stats: structuredClone(t.stats),
      year: { ...t.year },
      carried: t.carried,
      path: t.path.map(segToTuple),
      progress: t.progress,
      stops: t.stops.map((s) => ({ ...s, departures: [...s.departures] })),
      stopIndex: t.stopIndex,
      status: t.status,
      route: t.route.map((step) => (step === "reverse" ? step : segToTuple(step))),
      departAt: t.departAt,
      retryAt: t.retryAt,
      blockedBy: t.blockedBy,
      lastTownId: t.lastTownId,
      railway: t.railway,
      builtAt: t.builtAt,
      brokenUntil: t.brokenUntil,
      engine: { ...t.engine },
      life: t.life && { ...t.life },
    })),
  };
}

/**
 * Rebuilds a World from untrusted JSON. Beyond the schema it checks the cross-references the
 * simulation relies on (symmetric track, platforms on their own axis, stops naming real stations),
 * since a save that breaks them would fail later in confusing ways instead of now.
 */
export function deserializeWorld(json: unknown): Result<World> {
  const parsed = saveSchema.safeParse(json);
  if (!parsed.success) {
    const header = z.object({ format: z.literal(SAVE_FORMAT), version: z.number() }).safeParse(json);
    if (!header.success) return { ok: false, reason: "This is not a Carnegie save file" };
    if (header.data.version !== SAVE_VERSION) {
      return { ok: false, reason: `Save is version ${header.data.version}; this build reads version ${SAVE_VERSION}` };
    }
    const issue = parsed.error.issues[0];
    const where = issue && issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
    return { ok: false, reason: `Save file is damaged (${where}${issue?.message ?? "invalid"})` };
  }
  const data = parsed.data;
  if (data.version !== SAVE_VERSION) {
    return { ok: false, reason: `Save is version ${data.version}; this build reads version ${SAVE_VERSION}` };
  }
  const damaged = (why: string): Result<World> => ({ ok: false, reason: `Save file is damaged: ${why}` });
  const size = data.width * data.height;
  if (data.terrain.length !== size || data.track.length !== size) return damaged("map size mismatch");

  const world = new World(
    data.width,
    data.height,
    Array.from(data.terrain, (c) => TERRAIN_BY_CODE[c]!),
  );
  // The date first: what trains hold and cost depends on it.
  world.startYear = data.startYear;
  world.time = data.time;
  const inMap = (t: number) => t < size;

  for (let t = 0; t < size; t++) world.track[t] = parseInt(data.track[t]!, 16);
  for (let t = 0; t < size; t++) {
    for (const d of DIRS) {
      if ((world.track[t]! & bit(d)) === 0) continue;
      const n = world.neighbor(t, d);
      if (n < 0 || (world.track[n]! & bit(opposite(d))) === 0) return damaged("track does not join up");
    }
  }

  for (const [i, t] of data.towns.entries()) {
    if (t.id !== i + 1) return damaged(`town ids out of order`);
    if (world.index(t.x, t.y) < 0 || !t.buildings.every(([b]) => inMap(b))) return damaged(`${t.name} is off the map`);
    try {
      world.addTown(t.name, t.x, t.y, t.buildings.map(([b]) => b));
    } catch {
      return damaged(`${t.name} has overlapping houses`);
    }
    for (const [b, level] of t.buildings) world.buildingLevel[b] = level;
    if (t.uses) {
      if (t.uses.length !== t.buildings.length) return damaged(`${t.name} has damaged buildings`);
      for (const [j, [b]] of t.buildings.entries()) world.buildingUse[b] = USES.indexOf(t.uses[j]!);
    }
    const town = world.towns[i]!;
    town.minStoreys = t.minStoreys;
    town.rating = t.rating;
    town.served = t.served;
    town.waited = t.waited;
    town.lost = t.lost;
    town.servedToday = t.servedToday;
    town.lostToday = t.lostToday;
    town.poorSince = t.poorSince;
    // Games saved before homes and jobs housed people in every building; those left without a home move away.
    town.residents = t.uses ? t.residents : Math.min(t.residents, world.capacity(town));
    town.movedIn = t.movedIn;
    town.movedOut = t.movedOut;
    if (town.residents > world.capacity(town)) return damaged(`${t.name} has more people than homes`);
  }
  const townExists = (id: number | null) => id === null || world.towns.some((t) => t.id === id);

  for (const [i, f] of data.factories.entries()) {
    if (f.id !== i + 1) return damaged("factory ids out of order");
    try {
      Object.assign(world.addFactory(f.kind, f.name, f.x, f.y), { closed: f.closed, level: f.level, madeToday: f.madeToday, lostToday: f.lostToday, lossDays: f.lossDays });
    } catch {
      return damaged(`${f.name} is not on clear ground`);
    }
  }

  for (const s of data.stations) {
    if (world.stations.has(s.id) || s.id >= data.nextStationId) return damaged(`bad station id ${s.id}`);
    if (!s.tiles.every(inMap)) return damaged(`${s.name} is off the map`);
    const step = s.axis === "x" ? 1 : data.width;
    const aligned = s.tiles.every((t, i) => i === 0 || t - s.tiles[i - 1]! === step);
    const sameRow = s.axis === "y" || s.tiles.every((t) => Math.floor(t / data.width) === Math.floor(s.tiles[0]! / data.width));
    if (!aligned || !sameRow) return damaged(`${s.name} platform is not straight`);
    if (!townExists(s.townId)) return damaged(`${s.name} belongs to a missing town`);
    if (s.factoryId !== null && s.factoryId > world.factories.length) return damaged(`${s.name} collects from a missing factory`);
    if (
      (s.kind === "exit") !== (s.exit !== null) ||
      (s.kind !== "freight" && (s.yard.length > 0 || stockTotal(s.stock) !== 0 || s.factoryId !== null))
    ) {
      return damaged(`${s.name} is the wrong kind of station`);
    }
    if (s.kind === "freight") {
      const fits =
        s.yard.length === STATION_LENGTH &&
        yardSides(s.axis).some((d) => s.yard.every((y, i) => y === world.neighbor(s.tiles[i]!, d)));
      if (!fits) return damaged(`${s.name} has a bad yard`);
      const blocked = (y: number) =>
        world.yardOf[y] !== -1 ||
        world.stationOf[y] !== -1 ||
        world.buildingOf[y] !== -1 ||
        world.factoryOf[y] !== -1 ||
        world.track[y] !== 0;
      if (s.yard.some(blocked)) return damaged(`${s.name}'s yard overlaps something`);
    }
    if (s.exit !== null) {
      const outer = s.exit === E || s.exit === S ? s.tiles[s.tiles.length - 1]! : s.tiles[0]!;
      if (axisOf(s.exit) !== s.axis || world.neighbor(outer, s.exit) >= 0) return damaged(`${s.name} does not reach the map edge`);
    }
    if (s.kind !== "passenger" && s.waiting.length > 0) return damaged(`${s.name} has riders but is not a passenger station`);
    if (s.waiting.some((g) => g.to !== null && !townExists(g.to))) return damaged(`${s.name} has riders bound for a missing town`);
    if (s.waiting.some((g) => g.via !== null && !data.stations.some((o) => o.id === g.via))) return damaged(`${s.name} has riders changing at a missing station`);
    const station: Station = {
      ...s,
      stock: { ...s.stock },
      tiles: [...s.tiles],
      yard: [...s.yard],
      waiting: s.waiting.map((g) => ({ ...g })),
      arrived: { ...s.arrived },
      fed: { ...s.fed },
    };
    for (const t of station.tiles) {
      if (world.stationOf[t] !== -1 || world.yardOf[t] !== -1) return damaged(`${s.name} overlaps another station`);
      if (edgesOf(world.track[t]!).some((d) => axisOf(d) !== s.axis)) return damaged(`${s.name} has track branching off it`);
      world.stationOf[t] = s.id;
    }
    for (const y of station.yard) world.yardOf[y] = s.id;
    world.stations.set(s.id, station);
  }

  for (const t of data.trains) {
    if (world.trains.some((o) => o.id === t.id) || t.id >= data.nextTrainId) return damaged(`bad train id ${t.id}`);
    const segs = [...t.path, ...t.route.filter((r) => r !== "reverse")];
    if (!segs.every(([tl]) => inMap(tl))) return damaged(`${t.name} is off the map`);
    if (!t.stops.every((s) => world.stations.has(s.stationId))) return damaged(`${t.name} calls at a missing station`);
    if (
      t.stops.some((s) => {
        const kind = world.stations.get(s.stationId)!.kind;
        return kind !== "exit" && kind !== t.kind;
      })
    ) {
      return damaged(`${t.name} stops at the wrong kind of station`);
    }
    if (t.stops.length > 0 ? t.stopIndex >= t.stops.length : t.stopIndex !== 0) return damaged(`${t.name} timetable`);
    if (!townExists(t.lastTownId)) return damaged(`${t.name} came from a missing town`);
    const model = t.model as ModelId;
    if (MODELS[model].kind !== t.kind) return damaged(`${t.name} is an unknown kind of train`);
    if (t.cargo > cargoCapacity({ ...t, model }, world.freightCarFactor())) return damaged(`${t.name} carries more than it holds`);
    if (t.kind !== "passenger" && t.passengers.length > 0) return damaged(`${t.name} has riders but is not a passenger train`);
    if (t.passengers.some((g) => !data.stations.some((s) => s.id === g.from))) return damaged(`${t.name}'s riders came from a missing station`);
    if (t.passengers.some((g) => g.to !== null && !townExists(g.to))) return damaged(`${t.name}'s riders are bound for a missing town`);
    if (t.passengers.some((g) => g.via !== null && !data.stations.some((o) => o.id === g.via))) return damaged(`${t.name}'s riders change at a missing station`);
    if (t.kind !== "freight" && t.stops.some((s) => s.freight !== "none")) return damaged(`${t.name} is not a freight train`);
    if (t.stops.some((s) => s.freight !== "none" && world.stations.get(s.stationId)!.exit !== null)) {
      return damaged(`${t.name} loads or unloads at a map exit`);
    }
    const train: Train = {
      id: t.id,
      name: t.name,
      color: t.color,
      cars: t.cars,
      kind: t.kind,
      model,
      cargo: t.cargo,
      cargoKind: t.cargoKind,
      cargoFrom: t.cargoFrom,
      passengers: t.passengers.map((g) => ({ ...g })),
      stats: structuredClone(t.stats),
      year: { ...t.year },
      carried: t.carried,
      path: t.path.map(tupleToSeg),
      progress: t.progress,
      stops: t.stops.map((s) => ({ ...s, departures: [...s.departures] })),
      stopIndex: t.stopIndex,
      status: t.status,
      route: t.route.map((r): RouteStep => (r === "reverse" ? r : tupleToSeg(r))),
      departAt: t.departAt,
      retryAt: t.retryAt,
      blockedBy: t.blockedBy,
      lastTownId: t.lastTownId,
      railway: t.railway,
      builtAt: t.builtAt ?? data.time,
      brokenUntil: t.brokenUntil,
      // Given one below if the save has none.
      engine: t.engine ? { ...t.engine } : { no: 0, name: "", since: 0, home: null, miles: 0 },
      life: t.railway || !t.life ? null : { ...t.life },
    };
    world.trains.push(train);
  }

  if (!data.mainLine.every((t) => inMap(t) && world.track[t] !== 0)) return damaged("the main line has no track");
  for (const t of data.mainLine) world.mainLine.add(t);
  if (!data.signals.every((t) => inMap(t) && world.track[t] !== 0 && world.stationOf[t] === -1)) return damaged("a signal is off the track");
  for (const t of data.signals) world.signals.add(t);
  if (!data.ironRails.every(([t]) => inMap(t) && world.track[t] !== 0)) return damaged("iron rails are off the track");
  for (const [t, laid] of data.ironRails) world.ironRails.set(t, laid);
  if (data.goal && !data.goal.connected.every((id) => townExists(id))) return damaged("goal names a missing town");
  for (const b of data.businesses) {
    const tiles = world.businessTiles(b.x, b.y, b.kind);
    if (!tiles) return damaged("a business is off the map");
    if (!townExists(b.townId)) return damaged("a business stands in a missing town");
    if (world.businesses.some((o) => o.id === b.id) || b.id >= data.nextBusinessId) return damaged("business ids are mixed up");
    for (const t of tiles) {
      if (world.businessOf[t] !== -1 || world.buildingOf[t] !== -1 || world.factoryOf[t] !== -1 || world.stationOf[t] !== -1 || world.yardOf[t] !== -1 || world.track[t] !== 0) {
        return damaged("a business overlaps something else");
      }
      world.businessOf[t] = b.id;
    }
    world.businesses.push({ ...b, tiles });
  }
  world.nextBusinessId = data.nextBusinessId;
  for (const p of data.plots) {
    if (p.tile >= world.width * world.height) return damaged("a plot is off the map");
    if (!townExists(p.townId)) return damaged("a plot is in a missing town");
    if (world.plots.some((o) => o.id === p.id) || p.id >= data.nextPlotId) return damaged("plot ids are mixed up");
    const t = p.tile;
    if (
      world.plotOf[t] !== -1 ||
      world.businessOf[t] !== -1 ||
      world.buildingOf[t] !== -1 ||
      world.factoryOf[t] !== -1 ||
      world.stationOf[t] !== -1 ||
      world.yardOf[t] !== -1 ||
      world.track[t] !== 0
    ) {
      return damaged("a plot overlaps something else");
    }
    world.plotOf[t] = p.id;
    world.plots.push({ ...p });
  }
  world.nextPlotId = data.nextPlotId;
  if (data.rival) {
    const rival: Rival = {
      ...data.rival,
      survey: data.rival.survey ? { ...data.rival.survey, path: [...data.rival.survey.path] } : null,
      lines: data.rival.lines.map((l) => ({ ...l, path: [...l.path] })),
      takenToday: Object.fromEntries(Object.entries(data.rival.takenToday).map(([k, v]) => [Number(k), v])),
      takenYesterday: Object.fromEntries(Object.entries(data.rival.takenYesterday).map(([k, v]) => [Number(k), v])),
      owed: Object.fromEntries(Object.entries(data.rival.owed).map(([k, v]) => [Number(k), v])),
    };
    const why = rivalProblem(world, rival);
    if (why) return damaged(why);
    world.rival = rival;
    buildRivalLayer(world);
    for (const line of rival.lines) placeRivalTrain(world, line);
    // Each saved train back where it was on its line; a save without them leaves them at their first platforms.
    const layer = world.rivalLayer!;
    for (const t of data.rivalTrains ?? []) {
      const train = world.rivalTrainById(t.id);
      const segs = [...t.path, ...t.route.filter((r) => r !== "reverse")];
      if (!train || !segs.every(([tl]) => inMap(tl) && layer.tiles.has(tl)) || !townExists(t.lastTownId)) return damaged("the rival's train is mixed up");
      Object.assign(train, {
        path: t.path.map(tupleToSeg),
        progress: t.progress,
        stopIndex: t.stopIndex,
        status: t.status,
        route: t.route.map((r): RouteStep => (r === "reverse" ? r : tupleToSeg(r))),
        departAt: t.departAt,
        retryAt: t.retryAt,
        blockedBy: t.blockedBy,
        lastTownId: t.lastTownId,
        builtAt: t.builtAt,
      });
      train.engine.miles = t.miles;
    }
  } else if (data.rivalTrains?.length) {
    return damaged("the rival's train is mixed up");
  }
  // Saved without the rival's trains: one of yours held by one of them waits for nothing.
  if (!data.rivalTrains) for (const t of world.trains) if (t.blockedBy !== null && t.blockedBy >= RIVAL_TRAIN_ID_BASE) t.blockedBy = null;
  world.money = data.money;
  world.loan = data.loan;
  world.ledger = { today: { ...data.ledger.today }, yesterday: { ...data.ledger.yesterday } };
  world.yearLedger = { ...data.yearLedger };
  world.years = structuredClone(data.years);
  world.history = data.history.map((d) => ({
    ...d,
    population: Object.fromEntries(Object.entries(d.population).map(([k, v]) => [Number(k), v])),
    lines: Object.fromEntries(Object.entries(d.lines).map(([k, v]) => [Number(k), v])),
  }));
  world.populationHours = data.populationHours.map((h) => ({
    hour: h.hour,
    population: Object.fromEntries(Object.entries(h.population).map(([k, v]) => [Number(k), v])),
  }));
  world.yearTargets = data.yearTargets ? { ...data.yearTargets } : null;
  world.yearStartPopulation = {};
  for (const [id, people] of Object.entries(data.yearStartPopulation)) {
    if (!townExists(Number(id))) return damaged("a year's tally names a missing town");
    world.yearStartPopulation[Number(id)] = people;
  }
  world.campaign = data.campaign ? { ...data.campaign } : null;
  world.mission = data.mission;
  world.run = data.run ? { ...data.run, cards: [...data.run.cards], offer: data.run.offer ? [...data.run.offer] : null } : null;
  if (data.requests.some((r) => !townExists(r.townId) || !townExists(r.toTownId) || r.id >= data.nextRequestId)) return damaged("a town request is mixed up");
  // A haul names a factory there is and its cargo, and no town; a delivery names its cargo; every other kind names a town.
  const offerMixedUp = (r: (typeof data.requests)[number]) =>
    (r.kind === "haul" ? r.townId !== null || !world.factories.some((f) => f.id === r.factoryId) : r.townId === null) ||
    ((r.kind === "haul" || r.kind === "deliver") && r.cargo === null);
  if (data.requests.some(offerMixedUp)) return damaged("a contract names something missing");
  const factoryMissing = data.events.some((e) => e.factoryId !== null && !world.factories.some((f) => f.id === e.factoryId));
  if (factoryMissing || data.events.some((e) => !townExists(e.townId) || e.id >= data.nextEventId)) return damaged("a happening names something missing");
  world.requests = data.requests.map((r) => ({ ...r }));
  world.offerLog = { ...data.offerLog };
  world.nextRequestId = data.nextRequestId;
  world.events = data.events.map((e) => ({ ...e }));
  world.milestones = data.milestones ? data.milestones.map((m) => ({ ...m })) : null;
  world.growth = data.growth.map((g) => ({ day: g.day, changes: [...g.changes] }));
  world.growthToday = [...data.growthToday];
  world.nextEventId = data.nextEventId;
  const era = data.era;
  const models = [...era.offeredModels, ...era.beats.flatMap((b) => [...b.from, ...(b.to === null ? [] : [b.to])])];
  if (!models.every(isModelId)) return damaged("an era card names an unknown engine");
  if (era.beats.some((b) => b.id >= data.nextBeatId) || (era.pending !== null && !era.beats.some((b) => b.id === era.pending))) return damaged("an era card is mixed up");
  world.era = structuredClone(era) as World["era"];
  world.nextBeatId = data.nextBeatId;
  world.redMidnights = data.redMidnights;
  world.bankruptAt = data.bankruptAt;
  world.unlimitedMoney = data.unlimitedMoney;
  if (data.goal) {
    const { steel, quota, ...goal } = data.goal;
    world.goal = { ...goal, connected: [...goal.connected], ...(steel ? { steel: { ...steel } } : {}), ...(quota ? { quota: { ...quota } } : {}) };
  } else {
    world.goal = null;
  }
  world.nextStationId = data.nextStationId;
  world.nextTrainId = data.nextTrainId;
  restoreEngines(world, data);
  refreshEraMods(world);
  world.wornCount = wornIron(world).length;
  // Squares follow the towns' buildings, so a save from before they grew gets them now: a spare station
  // a town has grown out to serves it from the start.
  world.adoptStations(false);
  world.version++;
  return { ok: true, value: world };
}

/**
 * Engines are flavour, so an odd one is put right rather than refused: a train saved without one gets
 * one numbered by its id, built when the train was, and an engine whose number repeats an earlier
 * one's gets a number above all the others.
 */
function restoreEngines(world: World, data: SaveData): void {
  const byId = [...world.trains].sort((a, b) => a.id - b.id);
  for (const t of byId) {
    if (t.engine.no > 0) continue;
    t.engine = { no: t.id, name: nameEngine(world, t.id, t.lastTownId), since: t.builtAt, home: t.lastTownId, miles: 0 };
  }
  // Fresh numbers come from above every number ever issued, not just the live ones, so a repeat never
  // takes a retired engine's number (and with it that engine's Veteran milestone).
  let next = Math.max(data.nextEngineNo ?? data.nextTrainId, 1, ...world.trains.map((t) => t.engine.no + 1));
  const seen = new Set<number>();
  for (const t of byId) {
    if (seen.has(t.engine.no)) t.engine.no = next++;
    seen.add(t.engine.no);
  }
  world.nextEngineNo = next;
}
