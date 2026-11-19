import { type Dir, DIRS, E, N, S, W, bit, dirBetween, dx, dy, edgesOf, opposite } from "./dir";
import type { MissionId } from "./mission";
import { type FactoryKind, CARGO_INFO, STANDS_IN, stockTotal } from "./industry";
import type { PlannedJob } from "./materials";
import {
  freightPay,
  LOAN_INTEREST_PER_DAY,
  LOAN_LIMIT,
  LOAN_STEP,
  type Ledger,
  MAX_WAITING,
  PATIENCE,
  STATION_UPGRADES,
  PEOPLE_PER_STOREY,
  OCCUPANCY_UNSERVED_BASE,
  OCCUPANCY_EMPLOYMENT,
  JOBS_PER_STOREY,
  WORKER_SHARE,
  FACTORY_JOBS,
  occupancyTarget,
  residentStep,
  MIGRATION_RATE,
  MIGRATION_DEADBAND,
  OCCUPANCY_FLOOR,
  RATING_SHRINK,
  RATING_SMOOTHING,
  RATING_START,
  RED_MIDNIGHTS_TO_BANKRUPTCY,
  RIDERS_PER_PERSON_HOUR,
  TRANSFER_APPEAL,
  TRANSFER_WALK,
  travellers,
  leisureFactor,
  COMMUTE_OUT,
  COMMUTE_BACK,
  commuteRiders,
  SHRINK_AFTER,
  SHRINK_EVERY,
  UPKEEP_PER_PLOT,
  UPKEEP_PER_STATION,
  UPKEEP_PER_TRACK_TILE,
  UPKEEP_PER_BRIDGE_TILE,
  UPKEEP_PER_TUNNEL_TILE,
  UPKEEP_MARSH_EXTRA,
  emptyLedger,
  emptyTrainDay,
  fare,
  type TrainDay,
  runningCost,
  serviceOf,
  CORPORATE_TAX,
  RATING_FAIR,
  TARGET_GROWTH,
  TARGET_MIN_GAIN,
  TARGET_PACE,
  TARGET_RIDER_GROWTH,
  type Service,
  type YearReport,
  type DaySnapshot,
  HISTORY_DAYS,
  type HourSnapshot,
  POPULATION_HOURS,
  type YearTargets,
  addLedger,
  emptyTrainYear,
  operatingProfit,
} from "./economy";
import {
  AIR_BRAKE_SPEED,
  type HistDate,
  IRON_RAILS_OFF_SALE,
  SAFETY_BREAKDOWN,
  SKYSCRAPERS,
  STEEL_BRIDGES,
  STEEL_CAR_CAPACITY,
  STEEL_RAILS_ON_SALE,
  TECH,
  ironRailPrice,
  priceLevel,
  steelRailPrice,
  techDate,
  worksEra,
} from "./history";
import {
  BUILD_INTERVAL,
  DISTRICT_RADIUS,
  GROWTH_RADIUS,
  STOREY_COST,
  type BuildingUse,
  USES,
  districtLevel,
  districtReach,
  growthJitter,
  heightLimit,
  SKYSCRAPER_PEOPLE,
  steelHeightLimit,
  isPark,
  landUse,
  townReach,
} from "./growth";
import {
  FACTORY_CATCHMENT,
  FACTORY_OUTPUT,
  FACTORY_SIZE,
  type Factory,
  OFF_MAP_MINUTES,
  STOCKPILE_CAPACITY,
  type Cargo,
  CARGOES,
  type Stock,
  distanceToFactory,
  emptyStock,
  factoryCargo,
  factoryLevelFor,
  nextFactoryLevel,
  storeyCargo,
} from "./industry";
import { MODELS, type ModelId, defaultModel, isModelId } from "./models";
import { BREAKDOWN_MINUTES, OVERHAUL_SHARE, REPAIR_SHARE, ageYears, breakdownChance, roll, wearFactor } from "./wear";
import { type MapEvent, endEvents, factoryOutput, rollEvent, townRiderFactor } from "./events";
import { type Choice, type EraState, WORN_IRON_EXTRA, chooseBeat, endBeats, eraMods, freshEra, hardTimes, ironLand, refundShare, relayCost, relayModifier, rollBeat, tradeInTrains, wornIron } from "./era";
import { type TownRequest, acceptRequest, declineRequest, offerRequest, recordDelivery, recordHaul, recordRun, settleRequests } from "./requests";
import { type Milestone, checkMilestones, seedMilestones } from "./milestones";
import { type Engine, engineLabel, formatMiles, isVeteran, issueEngine } from "./engines";
import type { GrowthDay } from "./growthlog";
import { type Arrivals, BUSINESSES, BUSINESS_REACH, type BusinessKind, LAND_PRICE, hourlyIncome, landValue, saleValue } from "./business";
import { type RouteStep, type Seg, findClearing, findRoute, flip } from "./route";
import { MinHeap } from "./heap";
import { type Rival, type RivalLayer, rivalTake, rivalTick, rivalView } from "./rival";
import type { Terrain } from "./terrain";
import { DEFAULT_START_YEAR, MINUTES_PER_DAY, YEAR_DAYS, calendarYear, dayName, dayOfDate, formatDateTime, minuteOfDay, nextDeparture, yearOf } from "./time";
import {
  CARDS,
  NO_MODS,
  RUN_TARGETS_NEEDED,
  RUN_YEARS,
  type CardId,
  type CardMods,
  type Run,
  type RunEnd,
  cardMods,
  drawOffer,
} from "./cards";
import {
  type FreightAction,
  MAX_CARS,
  type Stop,
  type Train,
  type TrainKind,
  type TrainWorld,
  cargoCapacity,
  createTrainAt,
  lineNet,
  planRoute,
  reversed,
  trainBody,
  type RiderGroup,
  stepTrain,
} from "./train";

/** Steps along its route a train looks, through junctions and crossings, for single track it must wait to enter. */
const LINE_LOOK_AHEAD = 3;
/** A passing loop the game suggests (see World.suggestLoop): the drag that lays it, the track it lays and what that costs. */
export interface LoopSuggestion {
  from: { x: number; y: number };
  to: { x: number; y: number };
  path: Array<[number, number]>;
  cost: number;
}

/** Junction to junction, the shortest passing loop: each side then holds the longest train with room to spare. */
export const LOOP_MIN_SPAN = MAX_CARS + 3;
/** How long trains must have been held up, each by the next round a ring, before they count as jammed. */
const JAM_MINUTES = 3;

/**
 * A freight station with a platform tile within this many tiles of a depot's platform takes its
 * materials: a wider reach than a new town's catchment (World.catchment) or a factory's (FACTORY_CATCHMENT).
 */
export const INTERCHANGE_REACH = 6;
/** Metal sold at an interchange is paid as if carried this many tiles further, on to the eastern market. */
export const EAST_HAUL_TILES = 20;
/** Who buys a works' metal at an interchange, as a factory's customer. */
export const EASTERN_MARKET = "the eastern market";
/** What the railway's Main Line train brings onto the map, by turns. */
export const MAIN_LINE_CARGOES = ["timber", "stone", "coal", "ore"] as const satisfies readonly Cargo[];
/** What a steel works' yard lets trains load: its metal. */
const WORKS_OUTPUT: readonly Cargo[] = ["iron", "steel"];

/** What the main line is for, after a refusal to build on it. */
const MAIN_LINE_USE = `Its depot supplies freight stations within ${INTERCHANGE_REACH} tiles`;
const MAIN_LINE_TRACK = `The main line belongs to the railway: your track can only cross it, straight across. ${MAIN_LINE_USE}`;
const MAIN_LINE_STATION = `The main line belongs to the railway: build your stations off it. ${MAIN_LINE_USE}`;
const MAIN_LINE_STOP = "belongs to the railway: your trains can't use the main line";

export type Result<T = void> = { ok: true; value: T } | { ok: false; reason: string };

export type Axis = "x" | "y";

export type StationKind = "passenger" | "freight" | "exit";

/** The two sides a freight yard can lie on beside a platform along `axis`; the first is the far side from the viewer. */
export function yardSides(axis: Axis): [Dir, Dir] {
  return axis === "x" ? [N, S] : [W, E];
}

/** Platform length in tiles. */
export const STATION_LENGTH = 3;
/**
 * A station serves a town when any platform tile is within the town's catchment (World.catchment) of
 * its centre, Chebyshev: a square. This is the least it is, a new town's (9 tiles across).
 */
export const CATCHMENT = 4;
/** How far past most of a town's houses its catchment reaches, so a station at the edge of a grown town still serves it. */
export const CATCHMENT_MARGIN = 2;
/** The most a catchment reaches: a town never builds further than GROWTH_RADIUS out, and its edge houses are the ragged last few. */
export const CATCHMENT_MAX = GROWTH_RADIUS - 2;
/** Percentage of a town's buildings its catchment takes in before the margin: past the stragglers, round the bulk of the town. */
const CATCHMENT_PERCENT = 90;
/**
 * Generated towns keep their centres at least this many tiles (Chebyshev) clear of the reach of a
 * factory or a depot: about as far as an average town grows, so a town doesn't grow into either.
 */
const TOWN_CLEARANCE = 8;
/** Factories keep this far (Chebyshev) from town centres, so no station both serves a town and collects from a factory. */
export const FACTORY_TOWN_GAP = FACTORY_CATCHMENT + TOWN_CLEARANCE;
/** Depots keep this far (Chebyshev) from town centres, so no interchange also serves a town. */
export const DEPOT_TOWN_GAP = INTERCHANGE_REACH + TOWN_CLEARANCE;

/** A train sold this soon after it was bought (or changed model), before it has left, gives back all it cost. */
export const FULL_REFUND_MINUTES = 30;

/** Construction list prices, in whole dollars: what they cost is these at the year's price level (World.price). */
export const COSTS = {
  /** Per wooded tile cleared to make way for track. */
  clearing: 2_000,
  station: 50_000,
  /** A freight station with its yard; woods under the yard are cleared free. */
  freightStation: 70_000,
  /** Share of a train's price returned when it is removed (all of it within FULL_REFUND_MINUTES of buying, see World.fullRefund). */
  trainRefund: 0.5,
  /** Share of the price of track, bridge or tunnel returned when it is bulldozed (clearing and rough ground aren't). */
  trackRefund: 0.5,
  signal: 10_000,
  /** Per new connection into or through a mountain tile: a length of tunnel, instead of track's price. */
  tunnel: 60_000,
} as const;

/**
 * A new tile-to-tile connection of track costs grading and ties at the year's price level, and the
 * rails at that year's market price a ton; re-laying existing track is free.
 */
export const TRACK_WORK = 2_000;
export const RAIL_TONNES = 20;
/** A new connection onto or across a water tile, a span of bridge: the work at the year's prices, and the metal at its market price. */
export const BRIDGE_WORK = 25_000;
export const BRIDGE_METAL_TONNES = 100;
/** Iron rails wear out after this many days (years of months) and are relaid at midnight. */
export const IRON_RAIL_LIFE_DAYS = 36;
/** An iron bridge costs this many times a steel one's upkeep. */
export const IRON_BRIDGE_UPKEEP = 2;
/** What the Track tool's route search weighs each new connection at: the old fixed prices, so routes come out as they always did. */
export const ROUTE_WEIGHT = { track: 5_000, bridge: 40_000 } as const;
/** What Level track weighs a new step onto a hill at, on top of its price, so the route goes round where it can: a weight only, never charged. */
export const HILL_LEVEL_WEIGHT = 25_000;
/** What a train's speed is multiplied by on a hill, off the platforms: every kind of train, loaded or not. 0.75 rather than 0.7 keeps the reference networks' trips under 12% slower (see test/hills.test.ts). */
export const HILL_SPEED = 0.75;

/** What laying a stretch of track costs and what it runs over (see World.trackQuote). */
export interface TrackQuote {
  cost: number;
  bridge: number;
  tunnel: number;
  upkeep: number;
  track: number;
  hills: number;
  ground: number;
  bridgeSpans: number;
  tunnelTiles: number;
  hillTiles: number;
  newHillTiles: number;
}

/** What rails are made of: wrought iron, or Bessemer steel from 1867. */
export type RailKind = "iron" | "steel";

/** Extra per tile of track laid over rough ground: a cutting through a hill, rock blasted, marsh drained. */
export const ROUGH_GROUND: Partial<Record<Terrain, number>> = { hill: 4_000, rock: 3_000, marsh: 3_000 };
/** What each of the spans that need a straight run of their own is called. */
const SPAN: Partial<Record<Terrain, "bridge" | "tunnel">> = { water: "bridge", mountain: "tunnel" };
/** Track masks of a straight piece, north–south and east–west. */
const STRAIGHT_NS = bit(N) | bit(S);
const STRAIGHT_EW = bit(E) | bit(W);
/** How far beyond the corners of a drag the Track tool's route may go to find a cheaper way (World.planTrack). */
export const ROUTE_MARGIN = 4;
/** Why a Track drag has no route when nothing in particular is in the way. */
const NO_TRACK_WAY = `No way for track within ${ROUTE_MARGIN} tiles of this drag: go round in shorter drags`;
/** What a turn adds to a route's weight, in dollars: of routes that cost the same, the straightest. */
const TURN_WEIGHT = 1;
/** Divides a route's cost into a tie-break smaller than a dollar, for routes no dearer than this many dollars. */
const RANK_SCALE = 1e9;

/** List price of a train of `cars` cars of `model` (a Local unless said); what it costs is this at the year's price level (World.trainPrice). */
export function trainCost(cars: number, model: ModelId = "american"): number {
  const m = MODELS[model];
  return m.price + m.pricePerCar * cars;
}

export interface Station {
  id: number;
  name: string;
  kind: StationKind;
  axis: Axis;
  /** Platform tiles ordered west→east (axis x) or north→south (axis y). */
  tiles: number[];
  /**
   * Yard tiles of a freight station, in the same order as `tiles`, each beside the platform tile at
   * the same index. Empty for other kinds.
   */
  yard: number[];
  /** Town this station serves, fixed when it is built. */
  townId: number | null;
  /** Factory whose output this station collects, fixed when it is built. Only set on freight stations. */
  factoryId: number | null;
  /** Tonnes of materials in the station's yard, at most STOCKPILE_CAPACITY. Only ever non-zero on freight stations. */
  stock: Stock;
  /** Riders waiting on a passenger station's platform, oldest first, by the time they arrived. */
  waiting: WaitingGroup[];
  /** Riders who got off here so far this hour, and the tiles they rode: what businesses beside it earn from. */
  arrived: Arrivals;
  /**
   * Set exactly on exits (kind "exit"), the stations where a line runs off the map: the direction it
   * leaves by. Trains that berth here leave the map and come back OFF_MAP_MINUTES later, freight
   * trains fully loaded.
   */
  exit: Dir | null;
  /** Upgrades built: 0 to STATION_UPGRADES.length. */
  level: number;
  /** Buildings and storeys its town put up mostly with materials from this yard: today, and since it was built. */
  fed: { today: number; total: number };
}

/** A timetable stop as given to setTimetable; freight defaults to "none". */
export type StopInput = Omit<Stop, "freight"> & { freight?: FreightAction };

/** People who live in `from` and work in `to`, riding there each morning and back each evening. */
export interface Commute {
  from: number;
  to: number;
  /** Where the morning ride changes trains (see World.routes), and the evening one. */
  via: number | null;
  back: number | null;
  count: number;
}

export interface Town {
  id: number;
  name: string;
  /** Centre tile. */
  x: number;
  y: number;
  /** Tiles covered by the town's buildings, in the order they were built; their heights are in World.buildingLevel. */
  buildings: number[];
  /** Storeys in all the town started with: it never shrinks below this many. */
  minStoreys: number;
  /** Service rating from 0 to 1, or null while it has no passenger station (see economy.ts). */
  rating: number | null;
  /** This hour so far: riders who boarded, the minutes they had waited in all, and riders who gave up. */
  served: number;
  waited: number;
  lost: number;
  /** Today: riders who boarded and riders who gave up. */
  servedToday: number;
  lostToday: number;
  /** When its rating last fell below RATING_SHRINK, while it stays there. */
  poorSince: number | null;
  /** People living in the town; at most `World.capacity(town)`. */
  residents: number;
  /** People who moved in from and out to linked towns at the last midnight. */
  movedIn: number;
  movedOut: number;
}

/** Game minutes after building something during which Undo can still take it back. */
export const UNDO_MINUTES = 120;
/** How many recent things Undo remembers. */
const UNDO_DEPTH = 20;

/** Something just done that Undo can take back: what it was, what it gives back, and how to take it away. */
interface UndoEntry {
  at: number;
  label: string;
  /** Money Undo gives back: what it cost to build, or, for a bulldozing, less than nothing: what it brought in. */
  cost: number;
  /** Why it can't be taken back now, or null if it can. */
  check(): string | null;
  /** Whether what it built has gone some other way (sold, bulldozed), leaving nothing to undo. */
  gone?(): boolean;
  revert(): void;
  /** For a bulldozing: what it took away, which the rest of the same drag adds to. */
  demolition?: Demolition;
}

/** Puts tiles' track and ground back as they were (see World.tileRestorer). */
interface TileRestorer {
  /** Remembers how more tiles are now; tiles it already holds keep how they were first. */
  add(tiles: readonly number[]): void;
  snapshot(): void;
  check(): string | null;
  restore(): void;
}

/** What one bulldozing, a click or a whole drag, took away, so Undo can put it all back. */
interface Demolition {
  /** The track and ground of every tile it touched, as they were before. */
  tiles: TileRestorer;
  /** Stations removed, in order, with the timetables they were taken out of: as they were, and as that left them. */
  stations: Array<{ station: Station; timetables: Array<{ train: Train; stops: Stop[]; left: Stop[] }> }>;
  signals: number[];
  businesses: Business[];
  plots: Plot[];
  /** Tiles of track taken up, besides stations' platforms. */
  track: number;
  /** What it brought in: track refunds and sales. */
  received: number;
}

/** A business the player owns beside one of their passenger stations (see business.ts). */
export interface Business {
  id: number;
  kind: BusinessKind;
  /** North corner of its footprint. */
  x: number;
  y: number;
  tiles: number[];
  /** Town whose land it stands on, fixed when it is bought. */
  townId: number;
  /** That town's people when it was bought; its sale value follows the town from there. */
  boughtPopulation: number;
  /** Earned less upkeep: in the last full hour, today so far, yesterday, and this year so far. */
  lastHour: number;
  earnedToday: number;
  earnedYesterday: number;
  earnedYear: number;
}

/** A plot of land the company owns: one open tile, held to sell on as its town grows. */
export interface Plot {
  id: number;
  tile: number;
  /** The town whose growth sets its value: the one its nearest passenger station of yours served when bought. */
  townId: number;
  /** That town's population when it was bought. */
  boughtPopulation: number;
  /** What it cost (0 where building is free). */
  paid: number;
}

/** Riders who came to a station together, bound for town `to` (null: any other town, from older saves). */
export interface WaitingGroup {
  count: number;
  since: number;
  to: number | null;
  /** The station they change trains at on the way, or null to go straight there. */
  via: number | null;
}

/** The railway's own trains are a sober grey, so they stand apart from the player's. */
const RAILWAY_COLOR = 0x8a96a3;

export type GoalStatus = "playing" | "won" | "lost";

/**
 * What a counted goal counts: riders carried to their town, tonnes of timber and stone delivered to
 * towns, or riders who got a train soon after reaching the platform (within PROMPT_WAIT).
 */
export const QUOTA_KINDS = ["riders", "materials", "prompt"] as const;
/** Minutes a rider may wait on the platform and still count towards a "prompt" goal. */
export const PROMPT_WAIT = 30;
export type QuotaKind = (typeof QUOTA_KINDS)[number];
/** Cargoes that count as building materials for a materials goal. */
export const QUOTA_MATERIALS: readonly Cargo[] = ["timber", "stone"];

export interface Goal {
  /** The goal must be met before the end of this day. */
  deadlineDay: number;
  startingFunds: number;
  status: GoalStatus;
  /** Ids of towns a train has run to or from, sorted. Not kept on a mission, whose goal is something else. */
  connected: number[];
  /** Game time the goal was won or lost. */
  endedAt: number | null;
  /** Lost by going bankrupt rather than by running out of time. */
  bankrupt: boolean;
  /**
   * A mission's goal of making steel: tonnes to make, and made so far (counted as the works make it into
   * a yard; what a full yard loses doesn't count). Absent: the goal is to connect every town.
   */
  steel?: { target: number; made: number };
  /** A campaign map's counted goal: riders or tonnes to reach, and how many so far. Absent: another goal. */
  quota?: { kind: QuotaKind; target: number; done: number };
}

/** Something the player should hear about: a town's request made, met or missed, or a happening on the map. */
export interface News {
  id: number;
  at: number;
  text: string;
  /** "great": a gold toast, for a line or the railway paying for itself. */
  tone: "good" | "bad" | "info" | "great";
  /** A sound of its own instead of the usual one for its tone. */
  cue?: NewsCue;
}

/** The chime of something paying off, or the station bell. */
export type NewsCue = "payoff" | "bell";

/** Lines paying for their trains get a toast each up to this many; after that the milestone and the day's summary say it. */
export const PAID_OFF_TOASTS = 5;

/** How much news is kept; the HUD shows each as it comes. */
const NEWS_KEPT = 20;

/** Something the map shows for a moment: takings at a station, riders giving up, a town building. */
export type MomentInput =
  | { kind: "earned"; stationId: number; trainId: number; amount: number; freight: boolean; first: boolean; tonnes?: number; cargo?: Cargo; hard?: boolean }
  /** Riders who gave up waiting; `full`: riders turned away at a full platform, who never stood on it. */
  | { kind: "lost"; stationId: number; riders: number; full?: true }
  /** `from`: the freight station whose materials paid for most of it, and what they were; null for a town built without them. */
  | { kind: "built"; tile: number; from: number | null; cargo: Cargo | null }
  | { kind: "land"; tile: number; amount: number }
  /** A gold word over a station: "Paid off!", "First steel!" and the like. */
  | { kind: "cheer"; stationId: number; text: string }
  /** Riders who stepped aboard a train at a station just now. */
  | { kind: "boarded"; stationId: number; riders: number }
  /** Riders who got off a train here, bound for this town (riders changing trains are not counted). */
  | { kind: "alighted"; stationId: number; trainId: number; riders: number };
/** Something the map shows for a moment. Not saved. */
export type MapMoment = MomentInput & { id: number };

/** How many moments are kept for the map to pick up; it reads them every frame. */
const MOMENTS_KEPT = 200;

/** The colours a player's line can be: new trains take them in turn, and a train's panel picks one. */
export const TRAIN_COLORS = [0xd8433b, 0x2f7fd8, 0xe8a33a, 0x3aa865, 0x9b59b6, 0x1abc9c, 0xe67e22, 0xecf0f1];

/** Longest name a station or train can be given. */
export const NAME_MAX = 40;
const NAME_TOO_LONG = `Names can be at most ${NAME_MAX} characters`;

/** The day's tally for a station, made on first use. */
function tally(day: TrainDay, stationId: number) {
  return (day.stops[stationId] ??= { on: 0, off: 0 });
}

function formatDollars(amount: number): string {
  return `${amount < 0 ? "-" : ""}$${Math.abs(amount).toLocaleString("en-US")}`;
}

/** Trains by name, as a reader would list them: "Train 3", "Train 3 and Train 6", "Train 3, Train 6 and Train 7". */
export function listNames(trains: readonly { name: string }[]): string {
  const names = trains.map((t) => t.name);
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

function fail<T>(reason: string): Result<T> {
  return { ok: false, reason };
}

/**
 * All mutable game state. UI and rendering only read it and call its commands; commands validate
 * and return a Result instead of throwing, so a rejected click is an ordinary outcome.
 */
export class World implements TrainWorld {
  readonly width: number;
  readonly height: number;
  readonly terrain: Terrain[];
  /** Per-tile bitmask of connected edges (see dir.ts). Always symmetric between neighbours. */
  readonly track: Uint8Array;
  /** Station id per tile, -1 when none. */
  readonly stationOf: Int32Array;
  /** Town id per tile covered by a house, -1 when none. */
  readonly buildingOf: Int32Array;
  /** Factory id per tile it covers, -1 when none. */
  readonly factoryOf: Int32Array;
  /** Freight station id per tile of its yard, -1 when none. */
  readonly yardOf: Int32Array;
  /** Business id per tile it covers, -1 when none. */
  readonly businessOf: Int32Array;
  /** Plot id per tile, -1 when none. */
  readonly plotOf: Int32Array;
  /** Storeys of the building on each tile, 0 where there is none. */
  readonly buildingLevel: Uint8Array;
  /** What each town building is for: an index into USES (0 home, 1 shop, 2 work); 0 where there is none. */
  readonly buildingUse: Uint8Array;
  readonly stations = new Map<number, Station>();
  readonly towns: Town[] = [];
  readonly factories: Factory[] = [];
  readonly trains: Train[] = [];
  readonly businesses: Business[] = [];
  readonly plots: Plot[] = [];
  /** Tiles of the railway's main line; their track cannot be bulldozed, though it can be built onto. */
  readonly mainLine = new Set<number>();
  /** Tiles with a signal on them: straight pieces of the player's track. */
  readonly signals = new Set<number>();
  /** Tiles of the player's track laid with iron rails (or an iron bridge), by the day they were laid; railed tiles not in it are steel. */
  readonly ironRails = new Map<number, number>();
  /**
   * Blocks a train has been given a clear signal into and not yet passed through, by block: the
   * train's id. Not saved; a loaded game hands them out afresh.
   */
  private readonly claims = new Map<number, number>();
  /** Blocks of track between signals, worked out again whenever the network changes (see blocks()). */
  private blockCache: { version: number; of: Int32Array; guarded: Set<number> } | null = null;
  /** Single-track sections, worked out again whenever the network changes (see sections()). */
  private sectionCache: { version: number; of: Int32Array; signalled: ReadonlySet<number> } | null = null;
  /** Sections trains have been let into and not yet entered, by section: their ids, until their heads are in. Not saved; a loaded game hands them out afresh. */
  private readonly sectionClaims = new Map<number, Set<number>>();
  /** Where a train will go after its next stop, kept while nothing changes (see nextLeg). */
  private readonly nextRoutes = new Map<number, { key: string; route: RouteStep[] | null }>();
  /** Sections on a ring of track (see ringedSections), worked out again whenever the network changes. */
  private ringCache: { version: number; sections: ReadonlySet<number> } | null = null;
  /** When each train now held up was first held, by train id. Not saved: a loaded game starts counting afresh. */
  private readonly heldSince = new Map<number, number>();
  /** Each train's sections ahead (see sectionsAhead), kept while it stands where it was when they were worked out. */
  private readonly aheadCache = new Map<number, { key: string; route: readonly RouteStep[]; ahead: { sections: number[]; forks: Set<number> } }>();
  time = 6 * 60;
  /** The calendar year day 1 falls in: dates, prices and technology follow history from there. */
  startYear: number = DEFAULT_START_YEAR;
  /** Cash in hand. null: building is free and nothing earns or costs money (showcases and tests). */
  money: number | null = null;
  /** Borrowed and not yet repaid. */
  loan = 0;
  /** Takings and spending today, and all of yesterday's. */
  ledger: { today: Ledger; yesterday: Ledger } = { today: emptyLedger(), yesterday: emptyLedger() };
  /** This year's books so far, added up from each day's at midnight. */
  yearLedger: Ledger = emptyLedger();
  /** Every closed year, oldest first. */
  years: YearReport[] = [];
  /** The last HISTORY_DAYS days' numbers, oldest first, for the charts. */
  history: DaySnapshot[] = [];
  /** Each town's people at the top of each of the last POPULATION_HOURS hours, oldest first, for the Population chart. */
  populationHours: HourSnapshot[] = [];
  /** This year's targets, once the goal is behind the company (or from the start in a showcase with money). */
  yearTargets: YearTargets | null = null;
  /** Each town's people when this year began, by town id, to measure its growth over the year. */
  yearStartPopulation: Record<number, number> = {};
  /** Midnights in a row the company has been in the red. */
  redMidnights = 0;
  /** When the company went bankrupt, if it has; with no goal in play (a showcase) it carries on regardless. */
  bankruptAt: number | null = null;
  /** The Unlimited money cheat: nothing is refused for want of money, and the company can't go bankrupt. Money is still counted. */
  unlimitedMoney = false;
  goal: Goal | null = null;
  /** Which campaign map this is, if it is one (src/sim/campaign.ts). */
  campaign: { level: number } | null = null;
  /** Which mission this is, if it is one (src/sim/mission.ts). */
  mission: MissionId | null = null;
  /** The run this game is, if it is one (src/sim/cards.ts). */
  run: Run | null = null;
  /** What towns have asked for and not yet had or missed (see requests.ts). */
  requests: TownRequest[] = [];
  /**
   * What the world's sandbox offers remember (see requests.ts): "town:ID" and "factory:ID", the day it
   * was told Not now; "last", the day of the last offer; "owed:ID", a factory owed a haulage offer.
   */
  offerLog: Record<string, number> = {};
  /** Happenings on the map still going on: fairs, booms, stoppages (see events.ts). */
  events: MapEvent[] = [];
  /** The rival railroad, on a Sandbox map that has one (see rival.ts); null on every other. */
  rival: Rival | null = null;
  /** Where the rival's lines lie, worked out from them (see buildRivalLayer); null while it has none. Not saved. */
  rivalLayer: RivalLayer | null = null;
  /** The rival's trains, one a line, stepped beside the player's. Not saved: a loaded game puts them back at their first platforms. */
  rivalTrains: Train[] = [];
  /** Milestones reached, oldest first; null until records begin (see milestones.ts). */
  milestones: Milestone[] | null = null;
  /** Building changes by day for the last HISTORY_DAYS days, oldest first, for the replay (see growthlog.ts). */
  growth: GrowthDay[] = [];
  /** Today's building changes so far, filed in `growth` at midnight. */
  growthToday: number[] = [];
  /** The latest news, oldest first. Not saved. */
  news: News[] = [];
  /** The latest map moments, oldest first (see MapMoment). Not saved. */
  moments: MapMoment[] = [];
  nextMomentId = 1;
  private nextNewsId = 1;
  /** Each town's catchment by id, and the counts it was worked out at (see catchment). Not saved: it follows from what is. */
  private catchmentCache: { buildings: number; factories: number; towns: number; stations: number; held: number; radius: Map<number, number> } = {
    buildings: -1,
    factories: -1,
    towns: -1,
    stations: -1,
    held: -1,
    radius: new Map(),
  };
  /**
   * The reach each town's catchment holds, by id (see holdCatchments): it steps in only once the town has
   * pulled back two tiles, so houses being rebuilt at its edge don't move the square to and fro. Not saved:
   * a loaded game starts each square where its buildings put it.
   */
  private catchmentHeld = new Map<number, number>();
  private catchmentHeldVersion = 0;
  /**
   * Bumped on every change views draw from cached layers (terrain, track, stations, towns, factories,
   * trains, goal). Stockpiles and cargo change without bumping it; views read those every frame.
   */
  version = 0;
  /** Bumped whenever a town builds; only the map drawing depends on it, so panels are not rebuilt mid-edit. */
  buildingsVersion = 0;
  /** Recent things built, newest last, that Undo can take back (see undo()). Not saved. */
  private undoStack: UndoEntry[] = [];
  /** Next ids to hand out. Public only so save.ts can restore them; ids are never reused. */
  nextStationId = 1;
  nextTrainId = 1;
  nextBusinessId = 1;
  nextPlotId = 1;
  nextRequestId = 1;
  nextEventId = 1;
  /** Engine numbers, apart from train ids: a new model is a new engine (see engines.ts). */
  nextEngineNo = 1;
  /** Panics, new engines and steel rails as they come (see era.ts). */
  era: EraState = freshEra();
  nextBeatId = 1;
  /** What the era has in force (see eraMods), worked out again only as beats change: mods() is read everywhere. Not saved. */
  eraModsCache: CardMods = NO_MODS;
  /** Worn iron tiles as of the last midnight, for the map to redraw by. Not saved. */
  wornCount = 0;

  constructor(width: number, height: number, terrain?: Terrain[]) {
    this.width = width;
    this.height = height;
    this.terrain = terrain ?? Array.from({ length: width * height }, () => "grass" as const);
    if (this.terrain.length !== width * height) throw new Error("terrain size does not match map");
    this.track = new Uint8Array(width * height);
    this.stationOf = new Int32Array(width * height).fill(-1);
    this.buildingOf = new Int32Array(width * height).fill(-1);
    this.factoryOf = new Int32Array(width * height).fill(-1);
    this.yardOf = new Int32Array(width * height).fill(-1);
    this.businessOf = new Int32Array(width * height).fill(-1);
    this.plotOf = new Int32Array(width * height).fill(-1);
    this.buildingLevel = new Uint8Array(width * height);
    this.buildingUse = new Uint8Array(width * height);
  }

  index(x: number, y: number): number {
    return x >= 0 && y >= 0 && x < this.width && y < this.height ? y * this.width + x : -1;
  }

  neighbor(tile: number, d: Dir): number {
    return this.index((tile % this.width) + dx(d), Math.floor(tile / this.width) + dy(d));
  }

  // ---- calendar ----

  /** The calendar year this game's day 1 falls in. */
  calendarYear(at = this.time): number {
    return calendarYear(this.startYear, at);
  }

  /** Today's game day, from 1. */
  today(): number {
    return Math.floor(this.time / MINUTES_PER_DAY) + 1;
  }

  /** Whether month `date` has come. */
  reached(date: HistDate): boolean {
    return this.today() >= dayOfDate(this.startYear, date);
  }

  /** "September 1875" for game day `day`; "Sep 1875" when `short`. */
  dayName(day: number, short = false): string {
    return dayName(day, this.startYear, short);
  }

  /** "Mar 1875 08:00" for game time `time`. */
  formatDateTime(time: number): string {
    return formatDateTime(time, this.startYear);
  }

  /** How much faster trains run for the technology of the day: the air brake from April 1869. */
  speedFactor(): number {
    return this.reached(techDate("airBrake")) ? AIR_BRAKE_SPEED : 1;
  }

  /** What `train`'s speed is multiplied by on `tile`: slower up a hill, but platforms are level and the railway keeps its timings. */
  gradeFactor(train: Train, tile: number): number {
    return this.terrain[tile] === "hill" && this.stationOf[tile] === -1 && !train.railway ? HILL_SPEED : 1;
  }

  /** Game minutes `hillTiles` tiles of hill add to a run by a `model` train, against the same run on the flat. */
  hillDelay(hillTiles: number, model: ModelId = this.defaultModel("passenger")): number {
    return (hillTiles * (1 / HILL_SPEED - 1)) / (MODELS[model].speed * this.speedFactor());
  }

  /**
   * The hill tiles off the platforms on the way between each of a train's stops and the next, a leg at a
   * time (so an out-and-back line counts its hills twice), and what they add to a round of its timetable;
   * `length` is all the tiles of those legs, hill or not.
   */
  lineHills(train: Train): { tiles: number; minutes: number; length: number } {
    const stations = train.stops.map((s) => this.stations.get(s.stationId)).filter((s): s is Station => s !== undefined);
    if (train.railway || new Set(stations).size < 2) return { tiles: 0, minutes: 0, length: 0 };
    let tiles = 0;
    let length = 0;
    for (const [i, from] of stations.entries()) {
      const to = stations[(i + 1) % stations.length]!;
      if (to === from) continue;
      for (const t of this.trackPath(from.tiles, to.tiles)) {
        length++;
        if (this.terrain[t] === "hill" && this.stationOf[t] === -1) tiles++;
      }
    }
    return { tiles, minutes: this.hillDelay(tiles, train.model), length };
  }

  /** How much more a freight car carries: pressed-steel cars from 1897. */
  freightCarFactor(): number {
    return this.reached(techDate("steelCars")) ? STEEL_CAR_CAPACITY : 1;
  }

  /** How likely breakdowns are against their usual odds: less once the Safety Appliance Act's deadline passes in 1900. */
  breakdownFactor(): number {
    return this.reached(techDate("safetyAct")) ? SAFETY_BREAKDOWN : 1;
  }

  // ---- money ----

  /** The share of list prices everything the company pays costs now (see priceLevel): it follows the historical market each January. */
  priceLevel(): number {
    return priceLevel(this.calendarYear());
  }

  /** A list price at this year's price level, in whole dollars. */
  price(list: number): number {
    return Math.round(list * this.priceLevel());
  }

  /** What a new train of `cars` cars of `model` costs this year. */
  trainPrice(cars: number, model: ModelId = "american"): number {
    return this.price(trainCost(cars, model));
  }

  /** What a train of `cars` cars of `model` sells back for this year: COSTS.trainRefund of a new one's price. */
  trainResale(cars: number, model: ModelId = "american"): number {
    return Math.floor(this.trainPrice(cars, model) * COSTS.trainRefund);
  }

  /** What a new train of `cars` cars of `model` costs an hour to run this year, with the run's cards. */
  runningPrice(cars: number, model: ModelId = "american"): number {
    return Math.round(runningCost(cars, model) * this.mods().running * this.priceLevel());
  }

  /** What `train` costs an hour to run now (or at price `level`): its runningPrice, more as it wears (see wear.ts). */
  trainRunning(train: Train, level = this.priceLevel()): number {
    return Math.round(runningCost(train.cars, train.model) * wearFactor(ageYears(train.builtAt, this.time)) * this.mods().running * level);
  }

  /** Why `cost` cannot be paid, or null if it can. */
  private unaffordable(cost: number): string | null {
    if (this.money === null || this.unlimitedMoney || cost <= this.money) return null;
    return `Not enough money: that costs ${formatDollars(cost)}, you have ${formatDollars(this.money)}`;
  }

  private spend(cost: number): void {
    if (this.money === null) return;
    this.money -= cost;
    this.ledger.today.building += cost;
  }

  /** Borrows another LOAN_STEP, up to LOAN_LIMIT. */
  takeLoan(): Result<number> {
    if (this.money === null) return fail("There is no money to borrow here");
    if (this.loan + LOAN_STEP > LOAN_LIMIT) return fail(`You can borrow at most ${formatDollars(LOAN_LIMIT)}`);
    this.loan += LOAN_STEP;
    this.money += LOAN_STEP;
    this.version++;
    return ok(LOAN_STEP);
  }

  /** Pays back LOAN_STEP, or what is left of the loan if less. */
  repayLoan(): Result<number> {
    if (this.money === null || this.loan === 0) return fail("You have no loan to repay");
    const amount = Math.min(LOAN_STEP, this.loan);
    if (this.money < amount) return fail(`Repaying ${formatDollars(amount)} needs that much in hand`);
    this.loan -= amount;
    this.money -= amount;
    this.version++;
    return ok(amount);
  }

  /** Credits takings; returns what was credited, nothing where there is no money. */
  private earn(kind: "fares" | "freight", amount: number): number {
    if (this.money === null || amount === 0) return 0;
    this.money += amount;
    this.ledger.today[kind] += amount;
    return amount;
  }

  private charge(kind: "running" | "upkeep" | "interest", amount: number): void {
    if (this.money === null || amount === 0) return;
    this.money -= amount;
    this.ledger.today[kind] += amount;
  }

  /** Credits a contract's bonus, or charges its forfeit (negative). */
  payRequest(amount: number): void {
    if (this.money === null) return;
    this.money += amount;
    this.ledger.today.requests += amount;
  }

  /** Passes on news for the player. */
  announce(text: string, tone: News["tone"], cue?: NewsCue): void {
    this.news.push({ id: this.nextNewsId++, at: this.time, text, tone, ...(cue ? { cue } : {}) });
    if (this.news.length > NEWS_KEPT) this.news.shift();
  }

  /** Passes on something the map shows for a moment. */
  private moment(m: MomentInput): void {
    this.moments.push({ ...m, id: this.nextMomentId++ });
    if (this.moments.length > MOMENTS_KEPT) this.moments.shift();
  }

  /** Takes on a contract a town has on offer. */
  acceptRequest(id: number): Result {
    return acceptRequest(this, id, this.time) ? ok(undefined) : fail("That contract is no longer on offer");
  }

  /** Turns down an offer, at no cost. */
  declineRequest(id: number): Result {
    return declineRequest(this, id, this.time) ? ok(undefined) : fail("That offer is no longer open");
  }

  // ---- towns ----

  addTown(name: string, x: number, y: number, buildings: number[]): Town {
    if (this.index(x, y) < 0) throw new Error(`town ${name} is off the map`);
    const town: Town = {
      id: this.towns.length + 1,
      name,
      x,
      y,
      buildings: [...buildings],
      minStoreys: buildings.length,
      rating: null,
      served: 0,
      waited: 0,
      lost: 0,
      servedToday: 0,
      lostToday: 0,
      poorSince: null,
      residents: 0,
      movedIn: 0,
      movedOut: 0,
    };
    for (const tile of town.buildings) {
      if (tile < 0 || tile >= this.buildingOf.length || this.buildingOf[tile] !== -1) {
        throw new Error(`town ${name} has a bad building tile ${tile}`);
      }
      this.buildingOf[tile] = town.id;
      this.buildingLevel[tile] = 1;
      this.buildingUse[tile] = USES.indexOf(landUse(town, tile, this.index(x, y), townReach(town, tile % this.width, Math.floor(tile / this.width))));
      if (this.terrain[tile] === "forest") this.terrain[tile] = "grass";
    }
    // Every worker is taken to have a job at the start.
    town.residents = Math.round(this.capacity(town) * (OCCUPANCY_UNSERVED_BASE + OCCUPANCY_EMPLOYMENT));
    this.towns.push(town);
    this.version++;
    return town;
  }

  /**
   * The town whose centre is nearest any of `tiles`, if one is within its catchment square (catchment).
   * A platform reaches into two squares only between two towns held at CATCHMENT (catchmentCap), where
   * the nearer centre takes it, as it always did.
   */
  townNear(tiles: readonly number[]): Town | undefined {
    let best: { town: Town; dist: number } | undefined;
    for (const town of this.towns) {
      const reach = this.catchment(town);
      for (const tile of tiles) {
        const dist = Math.max(Math.abs((tile % this.width) - town.x), Math.abs(Math.floor(tile / this.width) - town.y));
        if (dist <= reach && (!best || dist < best.dist)) best = { town, dist };
      }
    }
    return best?.town;
  }

  /**
   * How far (Chebyshev) from its centre a station's platform serves `town`: CATCHMENT_MARGIN past most
   * of its buildings (catchmentWanted), so the square grows with the town and pulls back, a tile behind,
   * as it shrinks (holdCatchments), but never under CATCHMENT and never past catchmentCap. Read every
   * frame by the outline and many times over by site searches, so it is kept until the buildings,
   * factories, towns, stations or held reaches change.
   */
  catchment(town: Town): number {
    const cache = this.catchmentCache;
    if (
      cache.buildings !== this.buildingsVersion ||
      cache.factories !== this.factories.length ||
      cache.towns !== this.towns.length ||
      cache.stations !== this.nextStationId ||
      cache.held !== this.catchmentHeldVersion
    ) {
      // A new station may be a depot, which moves a cap; it is a cheap recompute either way.
      this.catchmentCache = {
        buildings: this.buildingsVersion,
        factories: this.factories.length,
        towns: this.towns.length,
        stations: this.nextStationId,
        held: this.catchmentHeldVersion,
        radius: new Map(),
      };
    }
    let reach = this.catchmentCache.radius.get(town.id);
    if (reach === undefined) {
      const wanted = Math.max(this.catchmentWanted(town), this.catchmentHeld.get(town.id) ?? 0);
      reach = Math.max(CATCHMENT, Math.min(wanted, this.catchmentCap(town)));
      this.catchmentCache.radius.set(town.id, reach);
    }
    return reach;
  }

  /**
   * How far a town's catchment would reach left to grow: CATCHMENT_MARGIN past CATCHMENT_PERCENT of its
   * buildings, so the ragged last few houses at its edge don't stretch it. Before the floor and the cap.
   */
  catchmentWanted(town: Town): number {
    const n = town.buildings.length;
    if (n === 0) return CATCHMENT_MARGIN;
    const dists = town.buildings.map((b) => Math.max(Math.abs((b % this.width) - town.x), Math.abs(Math.floor(b / this.width) - town.y)));
    dists.sort((a, b) => a - b);
    return dists[Math.ceil((n * CATCHMENT_PERCENT) / 100) - 1]! + CATCHMENT_MARGIN;
  }

  /**
   * Moves each town's held reach to its wanted one (catchmentWanted), keeping it while the town is at most
   * one tile further in: so a square grows as soon as the town does, but steps back only once the town
   * has pulled back two tiles, and then to a tile past it. Run as towns grow, every quarter hour, so it
   * follows the game and not how often anything looks at a square.
   */
  private holdCatchments(): void {
    let changed = false;
    for (const town of this.towns) {
      const wanted = this.catchmentWanted(town);
      const held = this.catchmentHeld.get(town.id);
      const next = held === undefined ? wanted : Math.min(Math.max(held, wanted), wanted + 1);
      if (next !== held) {
        this.catchmentHeld.set(town.id, next);
        changed = true;
      }
    }
    if (changed) this.catchmentHeldVersion++;
  }

  /**
   * The furthest a town's catchment may reach. A platform's tiles are within STATION_LENGTH - 1 of each
   * other, so one tile serving a town and another collecting from a factory need the factory within
   * reach + FACTORY_CATCHMENT + STATION_LENGTH - 1 of the centre. The cap keeps every factory one tile
   * further than that, open or closed (its old yards are still its own, and a square shouldn't jump
   * when one shuts), and every depot tile likewise past INTERCHANGE_REACH: so no station both serves a
   * town and collects from a factory or takes from a depot, as the generator's FACTORY_TOWN_GAP and
   * DEPOT_TOWN_GAP promise. Two towns' squares keep STATION_LENGTH - 1 tiles between them, so no
   * platform reaches into both. Generated maps leave every factory's and depot's term at CATCHMENT or
   * more (test/catchment-generation.test.ts), so the floor never overrides those. The floor does
   * override the town term for two towns 10 or fewer tiles apart: both stay at CATCHMENT, as squares
   * always were, and a platform between them serves the town whose centre is nearer (townNear).
   */
  catchmentCap(town: Town): number {
    let cap = CATCHMENT_MAX;
    for (const f of this.factories) cap = Math.min(cap, distanceToFactory(f.x, f.y, town.x, town.y) - FACTORY_CATCHMENT - STATION_LENGTH);
    for (const depot of this.depots()) {
      for (const d of depot.tiles) {
        const dist = Math.max(Math.abs((d % this.width) - town.x), Math.abs(Math.floor(d / this.width) - town.y));
        cap = Math.min(cap, dist - INTERCHANGE_REACH - STATION_LENGTH);
      }
    }
    for (const other of this.towns) {
      if (other !== town) cap = Math.min(cap, Math.floor((Math.max(Math.abs(other.x - town.x), Math.abs(other.y - town.y)) - STATION_LENGTH) / 2));
    }
    return cap;
  }

  // ---- factories ----

  /** Adds a factory of `kind` whose footprint has its north corner at (x, y). Throws if the ground is not clear. */
  addFactory(kind: FactoryKind, name: string, x: number, y: number): Factory {
    const tiles: number[] = [];
    for (let oy = 0; oy < FACTORY_SIZE; oy++) {
      for (let ox = 0; ox < FACTORY_SIZE; ox++) {
        const tile = this.index(x + ox, y + oy);
        if (tile < 0) throw new Error(`factory ${name} is off the map`);
        if (!this.buildable(tile) || this.buildingOf[tile] !== -1 || this.factoryOf[tile] !== -1 || this.businessOf[tile] !== -1) {
          throw new Error(`factory ${name} is not on clear ground`);
        }
        tiles.push(tile);
      }
    }
    const factory: Factory = { id: this.factories.length + 1, name, kind, x, y, tiles, closed: false, level: 1, madeToday: 0, lostToday: 0, lossDays: 0 };
    for (const tile of tiles) {
      this.factoryOf[tile] = factory.id;
      if (this.terrain[tile] === "forest") this.terrain[tile] = "grass";
    }
    this.factories.push(factory);
    this.version++;
    return factory;
  }

  /** The working factory nearest any of `tiles`, if one is within its catchment. */
  factoryNear(tiles: readonly number[]): Factory | undefined {
    let best: { factory: Factory; dist: number } | undefined;
    for (const factory of this.factories) {
      if (factory.closed) continue;
      for (const tile of tiles) {
        const dist = distanceToFactory(factory.x, factory.y, tile % this.width, Math.floor(tile / this.width));
        if (dist <= FACTORY_CATCHMENT && (!best || dist < best.dist)) best = { factory, dist };
      }
    }
    return best?.factory;
  }

  /** The steel works whose output a freight station collects, if it collects from one. */
  worksOf(station: Station): Factory | undefined {
    const factory = station.factoryId === null ? undefined : this.factories[station.factoryId - 1];
    return factory?.kind === "steelWorks" ? factory : undefined;
  }

  /** Whether a freight station is an interchange: by a depot, serving no town and collecting from no factory. */
  isInterchange(station: Station): boolean {
    return station.kind === "freight" && station.townId === null && station.factoryId === null && this.depotNear(station.tiles) !== undefined;
  }

  /**
   * Whom your freight trains take a factory's output to and are paid by: towns, through an Unload stop
   * at a town's freight station; a steel works, for a mine's coal or ore unloaded in its yard; and "the
   * eastern market", for a works' metal unloaded at an interchange. Only trains with a Load stop at a
   * yard collecting from the factory count. Its level grows toward how many there are (see nextFactoryLevel).
   */
  factoryCustomers(factory: Factory): string[] {
    const cargo = factoryCargo(factory, this);
    const reached = new Set<string>();
    for (const train of this.trains) {
      if (train.railway || train.kind !== "freight") continue;
      if (!train.stops.some((s) => s.freight === "load" && this.stations.get(s.stationId)?.factoryId === factory.id)) continue;
      for (const stop of train.stops) {
        const station = stop.freight === "unload" ? this.stations.get(stop.stationId) : undefined;
        if (!station) continue;
        const town = station.townId === null ? undefined : this.towns.find((t) => t.id === station.townId);
        const works = this.worksOf(station);
        if (town) reached.add(town.name);
        else if (works && (cargo === "coal" || cargo === "ore")) reached.add(works.name);
        else if (factory.kind === "steelWorks" && this.isInterchange(station)) reached.add(EASTERN_MARKET);
      }
    }
    return [...reached];
  }

  /** Whether a freight station could go somewhere within the catchment of a factory at (x, y), clear of its footprint. */
  factoryStationSite(x: number, y: number): boolean {
    const reach = FACTORY_CATCHMENT + 1;
    for (let gy = y - reach; gy < y + FACTORY_SIZE + reach; gy++) {
      for (let gx = x - reach; gx < x + FACTORY_SIZE + reach; gx++) {
        for (const axis of ["x", "y"] as const) {
          const tiles = this.stationTiles(gx, gy, axis);
          if (!tiles || !yardSides(axis).some((d) => this.stationSiteReason(gx, gy, axis, d, false) === null)) continue;
          const dists = tiles.map((t) => distanceToFactory(x, y, t % this.width, Math.floor(t / this.width)));
          if (Math.min(...dists) > 0 && dists.some((d) => d <= FACTORY_CATCHMENT)) return true;
        }
      }
    }
    return false;
  }

  /** The railway's depots: its freight stations on the main line, where the Main Line train unloads. */
  depots(): Station[] {
    return [...this.stations.values()].filter((s) => s.kind === "freight" && this.onMainLine(s));
  }

  /** The depot a freight station on `tiles` would take materials from: the nearest within reach, if any. */
  depotNear(tiles: readonly number[]): Station | undefined {
    if (tiles.some((t) => this.mainLine.has(t))) return undefined;
    let best: { depot: Station; dist: number } | undefined;
    for (const depot of this.depots()) {
      for (const tile of tiles) {
        for (const d of depot.tiles) {
          const dist = Math.max(Math.abs((tile % this.width) - (d % this.width)), Math.abs(Math.floor(tile / this.width) - Math.floor(d / this.width)));
          if (dist <= INTERCHANGE_REACH && (!best || dist < best.dist)) best = { depot, dist };
        }
      }
    }
    return best?.depot;
  }

  /** The player's freight stations that take materials from `depot`. */
  interchangesOf(depot: Station): Station[] {
    return [...this.stations.values()].filter((s) => s.kind === "freight" && this.depotNear(s.tiles)?.id === depot.id);
  }

  /**
   * Materials the railway has unloaded at a depot go on to the player's freight stations beside it,
   * shared out evenly as far as their yards have room. A depot with none keeps them.
   */
  private transferFromDepots(): void {
    for (const depot of this.depots()) {
      for (const cargo of CARGOES) {
        if (depot.stock[cargo] === 0) continue;
        let open = this.interchangesOf(depot).filter((s) => s.stock[cargo] < STOCKPILE_CAPACITY);
        while (depot.stock[cargo] > 0 && open.length > 0) {
          const share = Math.ceil(depot.stock[cargo] / open.length);
          for (const s of open) {
            const moved = Math.min(share, STOCKPILE_CAPACITY - s.stock[cargo], depot.stock[cargo]);
            s.stock[cargo] += moved;
            depot.stock[cargo] -= moved;
          }
          open = open.filter((s) => s.stock[cargo] < STOCKPILE_CAPACITY);
        }
      }
    }
  }

  /** Whether the rival railroad's track or a platform of its is on `tile`. */
  rivalAt(tile: number): boolean {
    return this.rivalLayer?.tiles.has(tile) ?? false;
  }

  /** "the A&K Railroad" (with `capital`, "The A&K Railroad"), for messages. */
  rivalName(capital = false): string {
    return `${capital ? "The" : "the"} ${this.rival?.short ? `${this.rival.short} Railroad` : "rival railroad"}`;
  }

  rivalTrainById(id: number | null): Train | undefined {
    return this.rivalTrains.find((t) => t.id === id);
  }

  /** What is in the way of building on `tile`; `crossing` when it is track laid square across the rival's line there. */
  private buildingReason(tile: number, crossing = false): string | null {
    if (this.rivalAt(tile) && !crossing) return `${this.rivalName(true)}'s line is in the way`;
    const townId = this.buildingOf[tile]!;
    if (townId >= 0) return `Cannot build over houses in ${this.towns.find((t) => t.id === townId)?.name ?? "town"}`;
    const factoryId = this.factoryOf[tile]!;
    if (factoryId >= 0) return `Cannot build over ${this.factories.find((f) => f.id === factoryId)?.name ?? "a factory"}`;
    const yardId = this.yardOf[tile]!;
    if (yardId >= 0) return `Cannot build over the yard of ${this.stations.get(yardId)?.name ?? "a station"}`;
    const business = this.businesses.find((b) => b.id === this.businessOf[tile]);
    if (business) return `Cannot build over your ${BUSINESSES[business.kind].name.toLowerCase()}; bulldoze it to sell it first`;
    if (this.plotOf[tile]! >= 0) return "Cannot build on your land; bulldoze it to sell it first";
    return null;
  }

  // ---- undo ----

  private remember<T extends Omit<UndoEntry, "at">>(entry: T): T & { at: number } {
    const stored = { ...entry, at: this.time };
    this.undoStack.push(stored);
    if (this.undoStack.length > UNDO_DEPTH) this.undoStack.shift();
    return stored;
  }

  /** Forgets everything Undo could take back; for a map just generated or loaded. */
  clearUndo(): void {
    this.undoStack = [];
  }

  /** Starts the records a new game keeps (milestones, the growth log) from where the map stands now. */
  beginRecords(): void {
    seedMilestones(this);
    this.growth = [];
    this.growthToday = [];
  }

  /** What Undo would take back next, or null with nothing to undo. Older entries than UNDO_MINUTES drop off. */
  nextUndo(): { label: string; cost: number; reason: string | null } | null {
    this.undoStack = this.undoStack.filter((e) => this.time - e.at <= UNDO_MINUTES && !e.gone?.());
    const last = this.undoStack.at(-1);
    if (!last) return null;
    // Undoing a bulldozing pays back what it brought in.
    return { label: last.label, cost: last.cost, reason: last.check() ?? (last.cost < 0 ? this.unaffordable(-last.cost) : null) };
  }

  /** Takes back the last thing built or bulldozed, refunding what it cost or paying back what it brought in. Returns what was undone. */
  undo(): Result<{ label: string; refund: number }> {
    const next = this.nextUndo();
    if (!next) return fail("Nothing to undo");
    if (next.reason) return fail(next.reason);
    const entry = this.undoStack.pop()!;
    entry.revert();
    const refund = this.money === null ? 0 : entry.cost;
    if (refund !== 0) this.spend(-refund);
    this.version++;
    this.buildingsVersion++;
    return ok({ label: entry.label, refund });
  }

  /**
   * Remembers how `tiles` are now, so Undo can put them back: their track and ground. It can, while
   * the track on them is still as `after` leaves it, with no train, platform or signal brought onto
   * a tile whose track would change.
   */
  private tileRestorer(tiles: readonly number[]): TileRestorer {
    const before: Array<{ t: number; mask: number; ground: Terrain; iron: number | undefined }> = [];
    const held = new Set<number>();
    const add = (more: readonly number[]) => {
      for (const t of more) {
        if (held.has(t)) continue;
        held.add(t);
        before.push({ t, mask: this.track[t]!, ground: this.terrain[t]!, iron: this.ironRails.get(t) });
      }
    };
    add(tiles);
    let after: Array<{ mask: number; station: number }> = [];
    return {
      add,
      snapshot: () => (after = before.map(({ t }) => ({ mask: this.track[t]!, station: this.stationOf[t]! }))),
      check: () => {
        for (const [i, { t, mask }] of before.entries()) {
          if (this.stationOf[t] !== after[i]!.station) return "A station has been built or removed there since";
          if (this.track[t] !== after[i]!.mask) return "The track there has changed since";
          if (mask === after[i]!.mask) continue;
          // The rival may have laid its line there since: track goes back only square across it.
          const rival = this.rivalLayer;
          if (rival?.tiles.has(t) && mask !== 0 && (rival.stationOf[t] !== -1 || mask !== (0b1111 & ~rival.track[t]!))) return `${this.rivalName(true)}'s line is in the way`;
          if (this.trainOnTile(t)) return "A train is on that track";
          if (this.signals.has(t)) return "A signal stands on that track; undo or bulldoze it first";
        }
        return null;
      },
      restore: () => {
        for (const { t, mask, ground, iron } of before) {
          this.track[t] = mask;
          this.terrain[t] = ground;
          if (iron === undefined) this.ironRails.delete(t);
          else this.ironRails.set(t, iron);
        }
      },
    };
  }

  // ---- businesses ----

  /** Footprint of a business of `kind` with its north corner at (x, y), or null off the map. */
  businessTiles(x: number, y: number, kind: BusinessKind): number[] | null {
    const size = BUSINESSES[kind].size;
    const tiles: number[] = [];
    for (let oy = 0; oy < size; oy++) {
      for (let ox = 0; ox < size; ox++) {
        const tile = this.index(x + ox, y + oy);
        if (tile < 0) return null;
        tiles.push(tile);
      }
    }
    return tiles;
  }

  /** The player's passenger station a business on `tiles` would serve: the nearest within reach, if any. */
  businessStation(tiles: readonly number[]): Station | undefined {
    let best: { station: Station; dist: number } | undefined;
    for (const station of this.stations.values()) {
      if (station.kind !== "passenger" || this.onMainLine(station)) continue;
      for (const a of tiles) {
        for (const b of station.tiles) {
          const dist = Math.hypot((a % this.width) - (b % this.width), Math.floor(a / this.width) - Math.floor(b / this.width));
          if (dist <= BUSINESS_REACH && (!best || dist < best.dist)) best = { station, dist };
        }
      }
    }
    return best?.station;
  }

  /** Why a business of `kind` can't go at (x, y), or null if it can. */
  checkBusiness(x: number, y: number, kind: BusinessKind): string | null {
    const tiles = this.businessTiles(x, y, kind);
    if (!tiles) return "It must fit on the map";
    for (const tile of tiles) {
      if (!this.buildable(tile)) return `Cannot build on ${this.terrain[tile]}`;
      const reason = this.buildingReason(tile);
      if (reason) return reason;
      if (this.stationOf[tile] !== -1) return "A station is in the way";
      if (this.track[tile] !== 0) return "Track is in the way";
    }
    const station = this.businessStation(tiles);
    if (!station || station.townId === null) return `Businesses go within ${BUSINESS_REACH} tiles of one of your passenger stations in a town`;
    return this.unaffordable(this.price(BUSINESSES[kind].price));
  }

  placeBusiness(x: number, y: number, kind: BusinessKind): Result<Business> {
    const reason = this.checkBusiness(x, y, kind);
    if (reason) return fail(reason);
    const tiles = this.businessTiles(x, y, kind)!;
    const town = this.towns.find((t) => t.id === this.businessStation(tiles)!.townId)!;
    const business: Business = {
      id: this.nextBusinessId++,
      kind,
      x,
      y,
      tiles,
      townId: town.id,
      boughtPopulation: this.population(town),
      lastHour: 0,
      earnedToday: 0,
      earnedYesterday: 0,
      earnedYear: 0,
    };
    for (const tile of tiles) {
      this.businessOf[tile] = business.id;
      if (this.terrain[tile] === "forest") this.terrain[tile] = "grass";
    }
    this.businesses.push(business);
    const price = this.price(BUSINESSES[kind].price);
    this.spend(price);
    this.version++;
    this.buildingsVersion++;
    this.remember({
      label: `the ${BUSINESSES[kind].name.toLowerCase()}`,
      cost: price,
      gone: () => !this.businesses.includes(business),
      check: () => null,
      revert: () => {
        for (const tile of business.tiles) this.businessOf[tile] = -1;
        this.businesses.splice(this.businesses.indexOf(business), 1);
      },
    });
    return ok(business);
  }

  /** What a business would sell for now: its price at this year's prices, by how its town has grown and is served since. */
  businessValue(business: Business): number {
    const town = this.towns.find((t) => t.id === business.townId);
    if (!town) return this.price(BUSINESSES[business.kind].price * 0.6);
    return this.price(saleValue(business.kind, this.population(town), business.boughtPopulation, serviceOf(town.rating)));
  }

  /** Sells a business for its value and clears its land. Returns what it fetched (nothing where there is no money). */
  sellBusiness(id: number): Result<number> {
    const business = this.businesses.find((b) => b.id === id);
    if (!business) return fail("No such business");
    const value = this.money === null ? 0 : this.businessValue(business);
    for (const tile of business.tiles) this.businessOf[tile] = -1;
    this.businesses.splice(this.businesses.indexOf(business), 1);
    if (this.money !== null) {
      this.money += value;
      this.ledger.today.building -= value;
    }
    this.version++;
    this.buildingsVersion++;
    return ok(value);
  }

  /** Why a plot of land can't be bought at (x, y), or null if it can. */
  checkPlot(x: number, y: number): string | null {
    const tile = this.index(x, y);
    if (tile < 0) return "Land must be on the map";
    if (!this.buildable(tile)) return `Cannot build on ${this.terrain[tile]}`;
    if (this.plotOf[tile] !== -1) return "That land is yours already";
    const reason = this.buildingReason(tile);
    if (reason) return reason;
    if (this.stationOf[tile] !== -1) return "A station is in the way";
    if (this.track[tile] !== 0) return "Track is in the way";
    const station = this.businessStation([tile]);
    if (!station || station.townId === null) return `Land goes within ${BUSINESS_REACH} tiles of one of your passenger stations in a town`;
    return this.unaffordable(this.price(LAND_PRICE));
  }

  /** Buys the plot of land at (x, y). Its woods stay until the town builds there. */
  buyPlot(x: number, y: number): Result<Plot> {
    const reason = this.checkPlot(x, y);
    if (reason) return fail(reason);
    const tile = this.index(x, y);
    const town = this.plotTown(tile)!;
    const price = this.price(LAND_PRICE);
    const plot: Plot = {
      id: this.nextPlotId++,
      tile,
      townId: town.id,
      boughtPopulation: this.population(town),
      paid: this.money === null ? 0 : price,
    };
    this.plotOf[tile] = plot.id;
    this.plots.push(plot);
    this.spend(price);
    this.version++;
    this.remember({
      label: "the plot",
      cost: price,
      gone: () => !this.plots.includes(plot),
      check: () => null,
      revert: () => {
        this.plotOf[plot.tile] = -1;
        this.plots.splice(this.plots.indexOf(plot), 1);
      },
    });
    return ok(plot);
  }

  /** The town a plot on `tile` would belong to: the one its nearest passenger station serves. */
  private plotTown(tile: number): Town | undefined {
    const townId = this.businessStation([tile])?.townId;
    return this.towns.find((t) => t.id === townId);
  }

  /** What the plot at (x, y) costs now, what it would sell for straight after, what it adds to the upkeep, and its town; null where no town would have it. */
  plotQuote(x: number, y: number): { price: number; resale: number; upkeep: number; townName: string } | null {
    const tile = this.index(x, y);
    const town = tile < 0 ? undefined : this.plotTown(tile);
    if (!town) return null;
    const pop = this.population(town);
    return {
      price: this.price(LAND_PRICE),
      resale: this.price(landValue(LAND_PRICE, pop, pop, serviceOf(town.rating))),
      upkeep: this.upkeepPrice(UPKEEP_PER_PLOT),
      townName: town.name,
    };
  }

  /** What a plot would sell for now: the land price at this year's prices, by how its town has grown and is served since. */
  plotValue(plot: Plot): number {
    const town = this.towns.find((t) => t.id === plot.townId);
    if (!town) return this.price(LAND_PRICE * 0.6);
    return this.price(landValue(LAND_PRICE, this.population(town), plot.boughtPopulation, serviceOf(town.rating)));
  }

  /** Sells a plot for its value. Returns what it fetched (nothing where there is no money). */
  sellPlot(id: number): Result<number> {
    const plot = this.plots.find((p) => p.id === id);
    if (!plot) return fail("No such plot");
    const value = this.money === null ? 0 : this.plotValue(plot);
    this.plotOf[plot.tile] = -1;
    this.plots.splice(this.plots.indexOf(plot), 1);
    if (this.money !== null) {
      this.money += value;
      this.ledger.today.building -= value;
    }
    this.version++;
    return ok(value);
  }

  /** A town building on the player's plot buys it first, at what it is worth. */
  private townBuysPlot(plot: Plot): void {
    const sold = this.sellPlot(plot.id);
    if (sold.ok && sold.value > 0) this.moment({ kind: "land", tile: plot.tile, amount: sold.value });
  }

  /**
   * On the hour: each business earns from its station's arrivals in the hour just gone (shared with
   * others of its kind there) and its town, less upkeep; then the stations start counting afresh.
   */
  private payBusinesses(): void {
    const servedBy = new Map<number, Station | undefined>();
    const sharing = new Map<string, number>();
    for (const business of this.businesses) {
      const station = this.businessStation(business.tiles);
      servedBy.set(business.id, station);
      if (station) sharing.set(`${station.id}:${business.kind}`, (sharing.get(`${station.id}:${business.kind}`) ?? 0) + 1);
    }
    for (const business of this.businesses) {
      const station = servedBy.get(business.id);
      const town = this.towns.find((t) => t.id === business.townId);
      const income = hourlyIncome(
        business.kind,
        station ? station.arrived : null,
        town ? this.population(town) : 0,
        serviceOf(town?.rating ?? null),
        station ? sharing.get(`${station.id}:${business.kind}`) : 1,
      );
      const net = this.money === null ? 0 : income - this.price(BUSINESSES[business.kind].upkeep);
      if (this.money !== null) {
        this.money += net;
        this.ledger.today.business += net;
      }
      business.lastHour = net;
      business.earnedToday += net;
      business.earnedYear += net;
    }
    for (const station of this.stations.values()) station.arrived = { riders: 0, riderTiles: 0 };
  }

  // ---- track ----

  /** Tiles a drag from (ax,ay) to (bx,by) lays: along x first, then along y. */
  static trackPath(ax: number, ay: number, bx: number, by: number): Array<[number, number]> {
    const path: Array<[number, number]> = [[ax, ay]];
    let x = ax;
    let y = ay;
    while (x !== bx) {
      x += Math.sign(bx - x);
      path.push([x, y]);
    }
    while (y !== by) {
      y += Math.sign(by - y);
      path.push([x, y]);
    }
    return path;
  }

  /**
   * The platform end a Track drag ending at (x, y) should join: an end tile (tiles[0] or tiles.at(-1)) of a
   * station that isn't an exit or on the main line, within one tile (Chebyshev) of (x, y), the nearest by
   * straight-line distance (ties: lower tile index). Null when (x, y) is off the map, has track, is a station
   * tile, or no platform end is that close.
   */
  platformEndNear(x: number, y: number): { x: number; y: number } | null {
    const t = this.index(x, y);
    if (t < 0 || this.track[t] !== 0 || this.stationOf[t] !== -1) return null;
    let best = -1;
    let bestScore = Infinity;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const n = this.index(x + dx, y + dy);
        if (n < 0) continue;
        const s = this.stations.get(this.stationOf[n]!);
        if (!s || s.kind === "exit" || this.onMainLine(s) || (n !== s.tiles[0] && n !== s.tiles.at(-1))) continue;
        const score = Math.hypot(dx, dy);
        if (score < bestScore || (score === bestScore && n < best)) {
          best = n;
          bestScore = score;
        }
      }
    }
    return best < 0 ? null : { x: best % this.width, y: Math.floor(best / this.width) };
  }

  /**
   * The cheapest way to lay track from (ax,ay) to (bx,by), which the Track tool lays, or null when
   * there is none within ROUTE_MARGIN tiles of the drag. It goes round houses, factories, yards and
   * businesses, weighs woods, rough ground, bridges and tunnels at their prices, and of routes that
   * cost the same takes the one with the fewest turns. It joins other track only where the drag
   * starts and ends: on the way it only runs straight over straight pieces and crossings, so it
   * never makes a junction nobody dragged to. Whatever it gives passes checkTrack, money aside.
   * With `level`, a new step onto or across a hill off the platforms weighs HILL_LEVEL_WEIGHT more, so it goes
   * round hills where it can, at a price, and over them only where there is no way round nearby.
   */
  planTrack(ax: number, ay: number, bx: number, by: number, opts: { level?: boolean } = {}): Array<[number, number]> | null {
    const from = this.index(ax, ay);
    const to = this.index(bx, by);
    if (from < 0 || to < 0 || !this.trackGround(from) || !this.trackGround(to)) return null;
    return this.searchTrack(ax, ay, bx, by, opts, false);
  }

  /**
   * planTrack's route, or, with none, why: what is on an end that can't take track; or, where there would be a way if the
   * main line could be joined or crossed anywhere, that it belongs to the railway; else the first thing other than the main
   * line in the way of track laid straight along x then y, or that there is no way nearby.
   */
  trackPlan(ax: number, ay: number, bx: number, by: number, opts: { level?: boolean } = {}): { path: Array<[number, number]> } | { reason: string } {
    for (const [x, y] of [[ax, ay], [bx, by]] as const) {
      const reason = this.trackEndReason(this.index(x, y));
      if (reason) return { reason };
    }
    const path = this.searchTrack(ax, ay, bx, by, opts, false);
    if (path) return { path };
    if (this.searchTrack(ax, ay, bx, by, opts, true)) return { reason: MAIN_LINE_TRACK };
    return { reason: this.trackProblem(World.trackPath(ax, ay, bx, by), true) ?? NO_TRACK_WAY };
  }

  /** Why track can't start or end on `t`, or null if it can. */
  private trackEndReason(t: number): string | null {
    if (t < 0) return "Track must stay on the map";
    if (this.mainLine.has(t)) return MAIN_LINE_TRACK;
    const span = SPAN[this.terrain[t]!];
    if (span === "bridge") return "A bridge must reach land at both ends";
    if (span === "tunnel") return "A tunnel must come out on open land at both ends";
    return this.buildingReason(t) ?? (this.trackGround(t) ? null : NO_TRACK_WAY);
  }

  /**
   * The search behind planTrack, between two ends that can take track. With `throughMainLine` the main line counts as
   * open ground, to tell whether it is all that stands in the way.
   */
  private searchTrack(ax: number, ay: number, bx: number, by: number, opts: { level?: boolean }, throughMainLine: boolean): Array<[number, number]> | null {
    const from = this.index(ax, ay);
    const to = this.index(bx, by);
    if (from === to) return [[ax, ay]];
    /** The main line, while it counts as open ground. */
    const open = (t: number) => throughMainLine && this.mainLine.has(t);
    const ground = (t: number) => this.trackGround(t) || (open(t) && SPAN[this.terrain[t]!] === undefined);
    const maskAt = (t: number) => (open(t) ? 0 : this.track[t]!);
    const stationAt = (t: number) => (open(t) ? undefined : this.stations.get(this.stationOf[t]!));
    const signalAt = (t: number) => !open(t) && this.signals.has(t);
    const w = this.width;
    const x0 = Math.max(0, Math.min(ax, bx) - ROUTE_MARGIN);
    const x1 = Math.min(w - 1, Math.max(ax, bx) + ROUTE_MARGIN);
    const y0 = Math.max(0, Math.min(ay, by) - ROUTE_MARGIN);
    const y1 = Math.min(this.height - 1, Math.max(ay, by) + ROUTE_MARGIN);
    const inside = (t: number) => t >= 0 && t % w >= x0 && t % w <= x1 && Math.floor(t / w) >= y0 && Math.floor(t / w) <= y1;
    // A connection that exists already weighs as plain track, so the route neither seeks other track out nor shies from it.
    const link = (a: number, b: number, d: Dir) =>
      (this.track[a]! & bit(d)) !== 0 ? ROUTE_WEIGHT.track : SPAN[this.terrain[a]!] === "bridge" || SPAN[this.terrain[b]!] === "bridge" ? ROUTE_WEIGHT.bridge : SPAN[this.terrain[a]!] === "tunnel" || SPAN[this.terrain[b]!] === "tunnel" ? COSTS.tunnel : ROUTE_WEIGHT.track;
    /** Whether the route may come onto land tile `t` heading `d`: along a platform or a signal's line, and only straight over other track unless it ends there. */
    const enters = (t: number, d: Dir) => {
      if (!inside(t) || !ground(t)) return false;
      const station = stationAt(t);
      if (station && axisOf(d) !== station.axis) return false;
      const mask = maskAt(t);
      if (signalAt(t) && (mask & bit(opposite(d))) === 0) return false;
      return t === to || mask === 0 || mask === STRAIGHT_NS || mask === STRAIGHT_EW || mask === 0b1111;
    };
    // States are tile * 4 + the way the route was heading when it reached the tile; the start has all four.
    const best = new Float64Array(this.track.length * 4).fill(Infinity);
    const prev = new Int32Array(this.track.length * 4).fill(-1);
    /** For a step over a bridge, a tunnel or the main line: the tiles passed over, nearest the step's end first. */
    const via = new Map<number, number[]>();
    // A* towards `to`: no step costs less than plain track per tile it moves, so this never
    // overestimates. Of states that look as good, the furthest along goes first, so a drag over open
    // ground doesn't search every staircase of equal cost.
    const remaining = (t: number) => (Math.abs((t % w) - bx) + Math.abs(Math.floor(t / w) - by)) * ROUTE_WEIGHT.track;
    const rank = (cost: number, t: number) => cost + remaining(t) - cost / RANK_SCALE;
    const done = new Uint8Array(this.track.length * 4);
    const heap = new MinHeap();
    for (const d of DIRS) {
      best[from * 4 + d] = 0;
      heap.push(rank(0, from), from * 4 + d);
    }
    let found = -1;
    while (heap.size > 0) {
      const s = heap.pop()[1];
      if (done[s]) continue;
      done[s] = 1;
      const cost = best[s]!;
      const t = s >> 2;
      if (t === to) {
        found = s;
        break;
      }
      const heading = (s & 3) as Dir;
      const mask = maskAt(t);
      const station = stationAt(t);
      for (const d of DIRS) {
        if (station && axisOf(d) !== station.axis) continue;
        if (signalAt(t) && (mask & bit(d)) === 0) continue;
        // Over other track the route goes straight on.
        if (t !== from && mask !== 0 && d !== heading) continue;
        const n = this.neighbor(t, d);
        if (!inside(n)) continue;
        let land = n;
        let over: number[] = [];
        let step: number = link(t, n, d);
        if (SPAN[this.terrain[n]!]) {
          // Straight over the water or through the mountain to land, on no other line's spans.
          const kind = this.terrain[n];
          let at = t;
          step = 0;
          while (inside(land) && this.terrain[land] === kind) {
            const m = this.track[land]!;
            if (m !== 0 && m !== (bit(d) | bit(opposite(d)))) break;
            step += link(at, land, d);
            over.push(land);
            at = land;
            land = this.neighbor(land, d);
          }
          if (!inside(land) || this.terrain[land] === kind) continue;
          step += link(at, land, d);
        } else if (this.mainLine.has(n) && !open(n)) {
          // Square across a straight piece of the main line, or an old crossing of it.
          const m = this.track[n]!;
          const across = bit(d) | bit(opposite(d));
          if (this.stationOf[n] !== -1 || (m !== 0b1111 && m !== (0b1111 & ~across))) continue;
          land = this.neighbor(n, d);
          over = [n];
          step += link(n, land, d);
        } else if (this.rivalAt(n)) {
          // Square across the rival's straight track, off its platforms, onto bare ground or a crossing already there.
          const across = bit(d) | bit(opposite(d));
          const layer = this.rivalLayer!;
          if (layer.track[n] !== (0b1111 & ~across) || layer.stationOf[n] !== -1 || (this.track[n] !== 0 && this.track[n] !== across)) continue;
          land = this.neighbor(n, d);
          over = [n];
          step += link(n, land, d);
        }
        if (!enters(land, d)) continue;
        // A new connection onto land clears its woods or works its rough ground.
        if ((this.track[land]! & bit(opposite(d))) === 0) step += this.terrain[land] === "forest" ? COSTS.clearing : (ROUGH_GROUND[this.terrain[land]!] ?? 0);
        if (opts.level && this.terrain[land] === "hill" && this.stationOf[land] === -1 && this.track[land] === 0) step += HILL_LEVEL_WEIGHT;
        // So does a new way across a tile passed over, such as a crossing laid on a hill.
        for (const o of over) {
          if ((this.track[o]! & bit(d)) !== 0 || this.terrain[o] !== "hill" || this.stationOf[o] !== -1) continue;
          step += ROUGH_GROUND.hill ?? 0;
          if (opts.level) step += HILL_LEVEL_WEIGHT;
        }
        const next = land * 4 + d;
        const c = cost + step + (t !== from && d !== heading ? TURN_WEIGHT : 0);
        if (c >= best[next]!) continue;
        best[next] = c;
        prev[next] = s;
        if (over.length > 0) via.set(next, over.reverse());
        else via.delete(next);
        heap.push(rank(c, land), next);
      }
    }
    if (found < 0) return null;
    const path: Array<[number, number]> = [];
    for (let s = found; s !== -1; s = prev[s]!) {
      path.push([(s >> 2) % w, Math.floor((s >> 2) / w)]);
      for (const t of via.get(s) ?? []) path.push([t % w, Math.floor(t / w)]);
    }
    return path.reverse();
  }

  /** Whether track may be laid onto `t` at all, other than as a bridge, a tunnel or a crossing of the main line. */
  private trackGround(t: number): boolean {
    return (
      SPAN[this.terrain[t]!] === undefined &&
      !this.mainLine.has(t) &&
      this.buildingOf[t] === -1 &&
      this.factoryOf[t] === -1 &&
      this.yardOf[t] === -1 &&
      this.businessOf[t] === -1 &&
      this.plotOf[t] === -1 &&
      !this.rivalAt(t)
    );
  }

  /** Rails on sale now: iron until it stops being made, steel once it goes on sale; iron first. */
  railsOnSale(): RailKind[] {
    const kinds: RailKind[] = [];
    if (!this.reached(IRON_RAILS_OFF_SALE)) kinds.push("iron");
    if (this.reached(STEEL_RAILS_ON_SALE)) kinds.push("steel");
    return kinds;
  }

  /** The rails the Track tool lays unless told otherwise: the newest on sale. */
  defaultRail(): RailKind {
    return this.railsOnSale().at(-1)!;
  }

  /** Dollars a ton of `kind` rail costs in calendar year `year` (this one unless said), at its historical market price. */
  railPrice(kind: RailKind, year = this.calendarYear()): number {
    return kind === "iron" ? ironRailPrice(year) : steelRailPrice(year);
  }

  /** What new bridges are built of: iron, then steel from the Eads Bridge on. */
  bridgeMetal(): RailKind {
    return this.reached(STEEL_BRIDGES) ? "steel" : "iron";
  }

  /** What one new connection of `span` costs this year, with track of `rail` rails. */
  connectionPrice(span: "track" | "bridge" | "tunnel", rail: RailKind): number {
    if (span === "tunnel") return this.price(COSTS.tunnel);
    if (span === "bridge") return this.price(BRIDGE_WORK) + Math.round(BRIDGE_METAL_TONNES * this.railPrice(this.bridgeMetal()));
    return this.price(TRACK_WORK) + Math.round(RAIL_TONNES * this.railPrice(rail));
  }

  /** Price of laying `path` with `rail` rails at this year's prices: only connections that do not exist yet, plus any woods cleared for them. */
  trackCost(path: ReadonlyArray<readonly [number, number]>, rail: RailKind = this.defaultRail()): number {
    return this.trackQuote(path, rail).cost;
  }

  /**
   * What laying `path` with `rail` rails costs this year (see trackCost), how much of that is bridges and tunnels, and what
   * the tiles it newly takes add to the upkeep each midnight. The bill in parts: `cost` is `track` (plain connections) +
   * `bridge` + `tunnel` + `hills` (working hill ground off the platforms) + `ground` (clearing woods, rock, marsh and hill under a platform). With them, how many new
   * bridge spans and tunnel tiles it takes, and the hill tiles off the platforms the whole path runs over (`hillTiles`, laid
   * already or not, since trains climb both) and how many of those it newly lays onto (`newHillTiles`).
   */
  trackQuote(path: ReadonlyArray<readonly [number, number]>, rail: RailKind = this.defaultRail()): TrackQuote {
    let cost = 0;
    let bridge = 0;
    let tunnel = 0;
    const cleared = new Set<number>();
    const added = new Set<number>();
    const spans = new Set<number>();
    const bores = new Set<number>();
    const newHills = new Set<number>();
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, ay] = path[i]!;
      const [bx, by] = path[i + 1]!;
      const a = this.index(ax, ay);
      const b = this.index(bx, by);
      const d = dirBetween(ax, ay, bx, by);
      if (a < 0 || b < 0 || d === null || (this.track[a]! & bit(d)) !== 0) continue;
      const span = SPAN[this.terrain[a]!] ?? SPAN[this.terrain[b]!] ?? "track";
      const price = this.connectionPrice(span, rail);
      cost += price;
      if (span === "bridge") bridge += price;
      else if (span === "tunnel") tunnel += price;
      for (const t of [a, b]) {
        if (this.terrain[t] !== "grass") cleared.add(t);
        if (this.track[t] === 0) added.add(t);
        if (this.terrain[t] === "water") spans.add(t);
        else if (this.terrain[t] === "mountain") bores.add(t);
        else if (this.terrain[t] === "hill" && this.stationOf[t] === -1) newHills.add(t);
      }
    }
    // Each tile of forest cleared or rough ground worked once, however many connections it gets.
    let hills = 0;
    let ground = 0;
    for (const t of cleared) {
      const price = this.price(this.terrain[t] === "forest" ? COSTS.clearing : (ROUGH_GROUND[this.terrain[t]!] ?? 0));
      // Hill under a platform is level, so trains don't climb it: its working is ground, not one of the hills.
      if (this.terrain[t] === "hill" && this.stationOf[t] === -1) hills += price;
      else ground += price;
    }
    const extra = hills + ground;
    const hillTiles = new Set<number>();
    for (const [x, y] of path) {
      const t = this.index(x, y);
      if (t >= 0 && this.terrain[t] === "hill" && this.stationOf[t] === -1) hillTiles.add(t);
    }
    // Kept as upkeepDue keeps it: bridges and tunnels by the tile, marsh dearer.
    let upkeep = 0;
    for (const t of added) {
      const terrain = this.terrain[t];
      upkeep +=
        terrain === "water"
          ? UPKEEP_PER_BRIDGE_TILE * (this.bridgeMetal() === "iron" ? IRON_BRIDGE_UPKEEP : 1)
          : terrain === "mountain"
            ? UPKEEP_PER_TUNNEL_TILE
            : UPKEEP_PER_TRACK_TILE + (terrain === "marsh" ? UPKEEP_MARSH_EXTRA : 0);
    }
    return {
      cost: cost + extra,
      bridge,
      tunnel,
      upkeep: this.upkeepPrice(upkeep),
      track: cost - bridge - tunnel,
      hills,
      ground,
      bridgeSpans: spans.size,
      tunnelTiles: bores.size,
      hillTiles: hillTiles.size,
      newHillTiles: newHills.size,
    };
  }

  /** A list upkeep a day at this year's price level, with the run's cards. */
  upkeepPrice(list: number): number {
    return Math.round(list * this.mods().upkeep * this.priceLevel());
  }

  /** Why the track along `path` cannot be laid with `rail` rails, or null if it can. */
  checkTrack(path: ReadonlyArray<readonly [number, number]>, rail: RailKind = this.defaultRail()): string | null {
    return this.trackProblem(path) ?? this.unaffordable(this.trackCost(path, rail));
  }

  /** Why the track along `path` cannot be laid, money aside, or null if it can. */
  private trackProblem(path: ReadonlyArray<readonly [number, number]>, pastMainLine = false): string | null {
    if (path.length < 2) return "Drag across at least two tiles to lay track";
    for (let i = 0; i < path.length; i++) {
      const [x, y] = path[i]!;
      const tile = this.index(x, y);
      if (tile < 0) return "Track must stay on the map";
      // Looking for what else is in the way, the main line is passed over.
      if (pastMainLine && this.mainLine.has(tile)) continue;
      const span = SPAN[this.terrain[tile]!];
      if (span) {
        // A bridge or a tunnel: straight across or through, from open land to open land, carrying
        // nothing but its own line.
        const what = span === "bridge" ? "A bridge" : "A tunnel";
        const before = path[i - 1];
        const after = path[i + 1];
        if (!before || !after) return span === "bridge" ? "A bridge must reach land at both ends" : "A tunnel must come out on open land at both ends";
        const din = dirBetween(before[0], before[1], x, y);
        const dout = dirBetween(x, y, after[0], after[1]);
        if (din === null || dout === null || din !== dout) return span === "bridge" ? "A bridge must run straight across the water" : "A tunnel must run straight through the mountain";
        const mask = this.track[tile]!;
        if (mask !== 0 && mask !== (bit(din) | bit(opposite(din)))) return `Track cannot cross or branch off ${what.toLowerCase()}`;
      }
      const crossing = this.rivalAt(tile) && this.crossesRival(path, i);
      if (this.rivalAt(tile) && !crossing) return `${this.rivalName(true)} owns this line: your track can only cross it straight across`;
      const houses = this.buildingReason(tile, crossing);
      if (houses) return houses;
      const next = path[i + 1];
      if (next && dirBetween(x, y, next[0], next[1]) === null) return "Track tiles must be next to each other";
      if (this.mainLine.has(tile) && !this.crossesMainLine(path, i)) return MAIN_LINE_TRACK;
      if (this.signals.has(tile) && this.branchesAt(path, i)) return "A signal stands on a straight piece of track; bulldoze it first to branch there";
      const station = this.stations.get(this.stationOf[tile]!);
      if (!station) continue;
      for (const j of [i - 1, i + 1]) {
        const other = path[j];
        if (!other) continue;
        const d = dirBetween(x, y, other[0], other[1])!;
        if (axisOf(d) !== station.axis) return `Track cannot branch off inside ${station.name}`;
      }
    }
    return null;
  }

  /**
   * Whether `path` passes over main-line tile path[i] straight across it: the main line runs
   * straight through that tile (or is already crossed there) and the path enters and leaves by the
   * other two sides.
   */
  private crossesMainLine(path: ReadonlyArray<readonly [number, number]>, i: number): boolean {
    const before = path[i - 1];
    const after = path[i + 1];
    if (!before || !after) return false;
    const [x, y] = path[i]!;
    const tile = this.index(x, y);
    if (this.stationOf[tile] !== -1) return false;
    const inDir = dirBetween(x, y, before[0], before[1])!;
    const outDir = dirBetween(x, y, after[0], after[1])!;
    if (outDir !== opposite(inDir)) return false;
    const across = bit(inDir) | bit(outDir);
    const mask = this.track[tile]!;
    return mask === 0b1111 || mask === (0b1111 & ~across);
  }

  /**
   * Whether `path` passes over rival tile path[i] straight across the rival's line: its straight
   * track there runs the other way, off its platforms, and any track of the player's there already
   * runs along the path.
   */
  private crossesRival(path: ReadonlyArray<readonly [number, number]>, i: number): boolean {
    const before = path[i - 1];
    const after = path[i + 1];
    const layer = this.rivalLayer;
    if (!before || !after || !layer) return false;
    const [x, y] = path[i]!;
    const tile = this.index(x, y);
    const inDir = dirBetween(x, y, before[0], before[1]);
    const outDir = dirBetween(x, y, after[0], after[1]);
    if (inDir === null || outDir !== opposite(inDir) || layer.stationOf[tile] !== -1) return false;
    const across = bit(inDir) | bit(outDir);
    return layer.track[tile] === (0b1111 & ~across) && (this.track[tile] === 0 || this.track[tile] === across);
  }

  layTrack(path: ReadonlyArray<readonly [number, number]>, rail: RailKind = this.defaultRail()): Result<number> {
    const reason = this.checkTrack(path, rail);
    if (reason) return fail(reason);
    const cost = this.trackCost(path, rail);
    const tiles = path.map(([x, y]) => this.index(x, y));
    const fresh = tiles.filter((t) => this.track[t] === 0 && !this.mainLine.has(t));
    const restorer = this.tileRestorer(tiles);
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, ay] = path[i]!;
      const [bx, by] = path[i + 1]!;
      this.connect(this.index(ax, ay), this.index(bx, by), dirBetween(ax, ay, bx, by)!);
    }
    // New track is of the rails laid, a bridge of the metal bridges are built of; the main line is the railway's.
    for (const t of fresh) {
      if ((this.terrain[t] === "water" ? this.bridgeMetal() : rail) === "iron") this.ironRails.set(t, this.today());
      else this.ironRails.delete(t);
    }
    restorer.snapshot();
    this.spend(cost);
    this.version++;
    if (cost > 0) {
      const bridge = tiles.some((t) => this.terrain[t] === "water");
      const tunnel = tiles.some((t) => this.terrain[t] === "mountain");
      this.remember({
        label: `${path.length} tiles of ${bridge ? "track and bridge" : tunnel ? "track and tunnel" : "track"}`,
        cost,
        check: () => restorer.check(),
        revert: () => restorer.restore(),
      });
    }
    return ok(cost);
  }

  private connect(a: number, b: number, d: Dir): void {
    this.track[a]! |= bit(d);
    this.track[b]! |= bit(opposite(d));
    // Laying track clears woodland under it.
    for (const tile of [a, b]) if (this.terrain[tile] === "forest") this.terrain[tile] = "grass";
  }

  /**
   * The passing loop a drag along your track from (ax,ay) to (bx,by) lays: a second track one tile to
   * the side of the straight stretch between them, joined to it at both ends, where trains coming
   * opposite ways can pass. The drag is read along its longer axis. Of the two sides, the one that can
   * be laid, the cheaper if both can. Money aside: checkTrack says whether it is affordable.
   */
  planLoop(ax: number, ay: number, bx: number, by: number): { path: Array<[number, number]> } | { reason: string } {
    const alongX = Math.abs(bx - ax) >= Math.abs(by - ay);
    const span = alongX ? Math.abs(bx - ax) : Math.abs(by - ay);
    const along: Dir = alongX ? (bx >= ax ? E : W) : by >= ay ? S : N;
    if (span < LOOP_MIN_SPAN) return { reason: `Drag at least ${LOOP_MIN_SPAN + 1} tiles along your track: each side of a loop must hold a whole train` };
    const straight = alongX ? STRAIGHT_EW : STRAIGHT_NS;
    const line: Array<[number, number]> = [];
    for (let k = 0; k <= span; k++) line.push([ax + dx(along) * k, ay + dy(along) * k]);
    const tiles = line.map(([x, y]) => this.index(x, y));
    if (tiles.some((t) => t < 0)) return { reason: "A loop must stay on the map" };
    // The line between: your own track running straight through each tile, over a crossing at most.
    const own = (t: number) => (this.track[t]! & straight) === straight && (!this.mainLine.has(t) || this.track[t] === 0b1111);
    if (!tiles.every(own)) return { reason: "Drag along a straight stretch of your own track to lay a passing loop beside it" };
    // Its ends: plain straight track, where the loop branches off.
    for (const t of [tiles[0]!, tiles.at(-1)!]) {
      if (this.track[t] !== straight || this.stationOf[t] !== -1 || this.signals.has(t)) {
        return { reason: "Both ends of a loop must be on plain straight track: not a junction, crossing, platform or signal" };
      }
    }
    let best: { path: Array<[number, number]>; cost: number } | null = null;
    let why: string | null = null;
    for (const side of alongX ? [N, S] : [E, W]) {
      const beside = line.map(([x, y]): [number, number] => [x + dx(side), y + dy(side)]);
      const path: Array<[number, number]> = [line[0]!, ...beside, line.at(-1)!];
      const taken = beside.some(([x, y]) => {
        const t = this.index(x, y);
        return t < 0 || this.track[t] !== 0 || this.mainLine.has(t) || this.rivalAt(t);
      });
      const reason = taken ? "There's no room beside it: other track is in the way on both sides" : this.trackProblem(path);
      if (reason) {
        why ??= reason;
        continue;
      }
      const cost = this.trackCost(path);
      if (!best || cost < best.cost) best = { path, cost };
    }
    return best ? { path: best.path } : { reason: why! };
  }

  /** Lays the passing loop a drag from (ax,ay) to (bx,by) plans (see planLoop): what it cost. */
  layLoop(ax: number, ay: number, bx: number, by: number, rail: RailKind = this.defaultRail()): Result<number> {
    const plan = this.planLoop(ax, ay, bx, by);
    if ("reason" in plan) return fail(plan.reason);
    return this.layTrack(plan.path, rail);
  }

  // ---- stations ----

  /** Platform tiles for a station centred on (x,y), or null if it would leave the map. */
  stationTiles(x: number, y: number, axis: Axis): number[] | null {
    const half = Math.floor(STATION_LENGTH / 2);
    const tiles: number[] = [];
    for (let k = -half; k < STATION_LENGTH - half; k++) {
      const tile = axis === "x" ? this.index(x + k, y) : this.index(x, y + k);
      if (tile < 0) return null;
      tiles.push(tile);
    }
    return tiles;
  }

  /** Why a station centred on (x,y) cannot be built; `yard` null for a passenger station, else the side of its freight yard. */
  checkStation(x: number, y: number, axis: Axis, yard: Dir | null = null, railway = false): string | null {
    return this.stationSiteReason(x, y, axis, yard, railway) ?? this.unaffordable(this.price(yard === null ? COSTS.station : COSTS.freightStation));
  }

  /** Why a station centred on (x,y) cannot go there, whatever it costs. */
  private stationSiteReason(x: number, y: number, axis: Axis, yard: Dir | null, railway: boolean): string | null {
    const tiles = this.stationTiles(x, y, axis);
    if (!tiles) return "Station must fit on the map";
    for (const tile of tiles) {
      if (this.terrain[tile] === "water") return "Cannot build a station on water";
      if (this.terrain[tile] === "mountain") return "Cannot build a station on a mountain";
      if (!railway && this.mainLine.has(tile)) return MAIN_LINE_STATION;
      if (this.signals.has(tile)) return "A signal is in the way; bulldoze it first";
      if (this.rivalAt(tile)) return `${this.rivalName(true)} owns this line: build your stations off it`;
      const houses = this.buildingReason(tile);
      if (houses) return houses;
      if (this.stationOf[tile] !== -1) return "Overlaps another station";
      if (edgesOf(this.track[tile]!).some((d) => axisOf(d) !== axis)) {
        return "Platform must run along the existing track";
      }
    }
    if (yard !== null) {
      if (axisOf(yard) === axis) return "A freight yard goes beside the platform";
      for (const tile of tiles) {
        const y2 = this.neighbor(tile, yard);
        if (y2 < 0) return "The freight yard must fit on the map";
        if (this.terrain[y2] === "water") return "Cannot build a freight yard on water";
        if (this.terrain[y2] === "mountain") return "Cannot build a freight yard on a mountain";
        const houses = this.buildingReason(y2);
        if (houses) return houses;
        if (this.stationOf[y2] !== -1) return "The freight yard overlaps another station";
        if (this.track[y2] !== 0) return "The freight yard would cover track";
      }
    }
    return null;
  }

  /**
   * Builds a passenger station (`yard` null) or a freight station with its yard on side `yard`.
   * `railway` is for the generator building the railway's depot on the main line.
   */
  placeStation(x: number, y: number, axis: Axis, yard: Dir | null = null, railway = false): Result<Station> {
    const reason = this.checkStation(x, y, axis, yard, railway);
    if (reason) return fail(reason);
    const tiles = this.stationTiles(x, y, axis)!;
    const kind: StationKind = yard === null ? "passenger" : "freight";
    const town = this.townNear(tiles);
    const factory = kind === "freight" ? this.factoryNear(tiles) : undefined;
    const depot = kind === "freight" && !railway && !town && !factory ? this.depotNear(tiles) : undefined;
    // Named after the town it serves, else the factory it collects from, else the depot it takes from;
    // later ones of the same kind get a number.
    const namesake = factory?.name ?? (depot && `${depot.name.replace(/ Depot$/, "")} Interchange`);
    const earlier = [...this.stations.values()].filter((s) =>
      factory
        ? s.townId === null && s.factoryId === factory.id
        : depot !== undefined && s.townId === null && s.factoryId === null && this.depotNear(s.tiles)?.id === depot.id,
    ).length;
    const name = town
      ? this.townStationName(town, kind)
      : namesake === undefined
        ? `Station ${this.nextStationId}`
        : earlier === 0
          ? namesake
          : `${namesake} ${earlier + 1}`;
    const yardTiles = yard === null ? [] : tiles.map((t) => this.neighbor(t, yard));
    const restorer = this.tileRestorer([...tiles, ...yardTiles]);
    const station = this.buildStation(tiles, axis, {
      name,
      kind,
      yard: yardTiles,
      townId: town?.id ?? null,
      factoryId: factory?.id ?? null,
      exit: null,
    });
    restorer.snapshot();
    if (!railway) {
      this.remember({
        label: station.name,
        cost: this.price(kind === "freight" ? COSTS.freightStation : COSTS.station),
        gone: () => !this.stations.has(station.id),
        check: () => {
          if (station.tiles.some((t) => this.trainOnTile(t))) return `A train is standing in ${station.name}`;
          const calls = this.trains.find((t) => t.stops.some((s) => s.stationId === station.id));
          if (calls) return `${calls.name} calls at ${station.name}; take it out of the timetable first`;
          // Track since laid onto the platform would be cut off; that has to go first.
          return restorer.check();
        },
        revert: () => {
          for (const t of station.tiles) this.stationOf[t] = -1;
          for (const t of station.yard) this.yardOf[t] = -1;
          this.stations.delete(station.id);
          restorer.restore();
        },
      });
    }
    return ok(station);
  }

  /**
   * What a station of `kind` serving `town` is called: the town's name, "Freight" after it for a
   * freight station, and a number for each after the first (not counting `except`, the station being
   * named), skipping any number another station already has.
   */
  private townStationName(town: Town, kind: StationKind, except?: Station): string {
    const namesake = kind === "freight" ? `${town.name} Freight` : town.name;
    const others = [...this.stations.values()].filter((s) => s !== except);
    let n = others.filter((s) => s.townId === town.id && s.kind === kind).length + 1;
    const taken = (name: string) => others.some((s) => s.name === name);
    let name = n === 1 ? namesake : `${namesake} ${n}`;
    while (taken(name)) name = `${namesake} ${++n}`;
    return name;
  }

  /**
   * Gives each of the player's stations that serves no town, and collects from no factory or depot,
   * to the town whose square has grown out to it, as if it had been built there now: it serves the town
   * and, unless the player named it, takes the town's name. Only once a train calls there: a town's
   * riders share out over its passenger stations, so a spare one with no train would only strand some.
   * A station serving a town never stops, however the town shrinks. With `announce`, says so in the
   * news. Returns the stations it gave.
   */
  adoptStations(announce: boolean): Station[] {
    const adopted: Station[] = [];
    for (const s of this.stations.values()) {
      if (s.townId !== null || s.factoryId !== null || s.exit !== null || this.onMainLine(s)) continue;
      // An interchange sells to the eastern market, not a town. No square reaches one, but it stays one.
      if (s.kind === "freight" && this.depotNear(s.tiles)) continue;
      if (!this.trains.some((t) => t.stops.some((stop) => stop.stationId === s.id))) continue;
      const town = this.townNear(s.tiles);
      if (!town) continue;
      const before = s.name;
      if (s.name === `Station ${s.id}`) s.name = this.townStationName(town, s.kind, s);
      s.townId = town.id;
      adopted.push(s);
      if (announce) {
        const renamed = s.name === before ? "" : `: it's now ${s.name}`;
        this.announce(`${before} now serves ${town.name}, which has grown out to it${renamed}`, "good");
      }
    }
    if (adopted.length > 0) {
      // Riders' paths, lights, districts and routes all follow the stations a town has.
      this.version++;
      this.buildingsVersion++;
    }
    return adopted;
  }

  /** A station whose outer end is at the map edge, where the line runs off the map in direction `exit`. */
  placeExit(x: number, y: number, exit: Dir, name: string): Result<Station> {
    const axis = axisOf(exit);
    const reason = this.checkStation(x, y, axis);
    if (reason) return fail(reason);
    const tiles = this.stationTiles(x, y, axis)!;
    const outer = exit === E || exit === S ? tiles[tiles.length - 1]! : tiles[0]!;
    if (this.neighbor(outer, exit) >= 0) return fail("An exit must end at the edge of the map");
    return ok(this.buildStation(tiles, axis, { name, kind: "exit", yard: [], townId: null, factoryId: null, exit }));
  }

  private buildStation(
    tiles: number[],
    axis: Axis,
    props: Pick<Station, "name" | "townId" | "factoryId" | "exit" | "kind" | "yard">,
  ): Station {
    const along = axis === "x" ? E : S;
    for (let i = 0; i + 1 < tiles.length; i++) this.connect(tiles[i]!, tiles[i + 1]!, along);
    const station: Station = { id: this.nextStationId++, axis, tiles, stock: emptyStock(), waiting: [], arrived: { riders: 0, riderTiles: 0 }, level: 0, fed: { today: 0, total: 0 }, ...props };
    for (const tile of tiles) this.stationOf[tile] = station.id;
    for (const tile of station.yard) {
      this.yardOf[tile] = station.id;
      if (this.terrain[tile] === "forest") this.terrain[tile] = "grass";
    }
    this.stations.set(station.id, station);
    this.spend(this.price(station.kind === "freight" ? COSTS.freightStation : COSTS.station));
    this.version++;
    return station;
  }

  renameStation(id: number, name: string): Result {
    const station = this.stations.get(id);
    const trimmed = name.trim();
    if (!station) return fail("No such station");
    if (trimmed.length === 0) return fail("Station name cannot be empty");
    if (trimmed.length > NAME_MAX) return fail(NAME_TOO_LONG);
    station.name = trimmed;
    this.version++;
    return ok(undefined);
  }

  /** Gives one of the player's trains, and so its line, a name of their own. */
  renameTrain(id: number, name: string): Result {
    const train = this.trains.find((t) => t.id === id);
    const trimmed = name.trim();
    if (!train) return fail("No such train");
    if (train.railway) return fail("The railway's trains keep their names");
    if (trimmed.length === 0) return fail("A name can't be empty");
    if (trimmed.length > NAME_MAX) return fail(NAME_TOO_LONG);
    train.name = trimmed;
    this.version++;
    return ok(undefined);
  }

  /** Paints one of the player's trains, and so its line, in another of the line colours. */
  recolourTrain(id: number, color: number): Result {
    const train = this.trains.find((t) => t.id === id);
    if (!train) return fail("No such train");
    if (train.railway) return fail("The railway's trains keep their colours");
    if (!TRAIN_COLORS.includes(color)) return fail("Pick one of the line colours");
    train.color = color;
    this.version++;
    return ok(undefined);
  }

  /** Riders a passenger station has room for: more with each upgrade. */
  waitingRoom(s: Station): number {
    return s.level > 0 ? STATION_UPGRADES[s.level - 1]!.room : MAX_WAITING;
  }

  /** Minutes riders wait at a station before giving up: longer with each upgrade. */
  patience(s: Station): number {
    return s.level > 0 ? STATION_UPGRADES[s.level - 1]!.patience : PATIENCE;
  }

  /** Builds a passenger station's next upgrade (see STATION_UPGRADES). Returns its new level. Undo can't take it back. */
  upgradeStation(id: number): Result<number> {
    const station = this.stations.get(id);
    if (!station || station.kind !== "passenger" || station.exit !== null || this.onMainLine(station)) return fail("Only a passenger station of yours can be upgraded");
    const next = STATION_UPGRADES[station.level];
    if (!next) return fail("This station has every upgrade");
    const cost = this.price(next.cost);
    const why = this.unaffordable(cost);
    if (why) return fail(why);
    this.spend(cost);
    station.level++;
    this.version++;
    return ok(station.level);
  }

  // ---- demolition ----

  /**
   * Removes a business (selling it), else the station on a tile or its yard, else a signal, else the
   * track, refunding COSTS.trackRefund of what each of its connections costs this year. A station takes
   * its platform track with it, refunded the same way, unless the line runs on past both ends of the
   * platform. Undo puts it back; `join` adds it to the bulldozing just before (the rest of a drag), so
   * one Undo puts back the lot.
   */
  bulldoze(x: number, y: number, join = false): Result<"station" | "signal" | "track" | "business" | "plot" | "nothing"> {
    const tile = this.index(x, y);
    if (tile < 0) return ok("nothing");
    const business = this.businesses.find((b) => b.id === this.businessOf[tile]);
    if (business) {
      const sold = this.sellBusiness(business.id);
      if (!sold.ok) return sold;
      const entry = this.demolition(join);
      entry.demolition.businesses.push(business);
      entry.demolition.received += sold.value;
      return this.demolished(entry, "business");
    }
    const plot = this.plots.find((p) => p.id === this.plotOf[tile]);
    if (plot) {
      const sold = this.sellPlot(plot.id);
      if (!sold.ok) return sold;
      const entry = this.demolition(join);
      entry.demolition.plots.push(plot);
      entry.demolition.received += sold.value;
      return this.demolished(entry, "plot");
    }
    const station = this.stations.get(this.stationOf[tile]!) ?? this.stations.get(this.yardOf[tile]!);
    if (station) {
      if (station.exit !== null) return fail(`${station.name} is where the line leaves the map; it cannot be removed`);
      const railway = this.trains.find((t) => t.railway && t.stops.some((s) => s.stationId === station.id));
      if (railway) return fail(`${railway.name} calls at ${station.name}; it cannot be removed`);
      if (station.tiles.some((t) => this.trainOnTile(t))) return fail(`A train is standing in ${station.name}`);
      const entry = this.demolition(join);
      const along = station.axis === "x" ? E : S;
      const first = station.tiles[0]!;
      const last = station.tiles[station.tiles.length - 1]!;
      const beyond = [this.neighbor(first, opposite(along)), this.neighbor(last, along)].filter((t) => t >= 0);
      entry.demolition.tiles.add([...station.tiles, ...station.yard, ...beyond]);
      for (const t of station.tiles) this.stationOf[t] = -1;
      for (const t of station.yard) this.yardOf[t] = -1;
      this.stations.delete(station.id);
      // A platform the line runs on through keeps its track; any other goes with the station.
      const through = (this.track[first]! & bit(opposite(along))) !== 0 && (this.track[last]! & bit(along)) !== 0;
      if (!through) for (const t of station.tiles) entry.demolition.received += this.takeUp(t);
      const timetables: Demolition["stations"][number]["timetables"] = [];
      for (const train of this.trains) {
        const target = train.stops[train.stopIndex];
        const stops = train.stops;
        train.stops = train.stops.filter((s) => s.stationId !== station.id);
        if (train.stops.length < stops.length) timetables.push({ train, stops, left: train.stops });
        if (target?.stationId === station.id || train.stopIndex >= train.stops.length) {
          train.stopIndex = 0;
          // A train off the map picks its route when it comes back.
          if (train.status !== "away") planRoute(this, train);
        } else {
          train.stopIndex = train.stops.indexOf(target!);
        }
      }
      entry.demolition.stations.push({ station, timetables });
      return this.demolished(entry, "station");
    }
    if (this.signals.has(tile)) {
      const entry = this.demolition(join);
      entry.demolition.tiles.add([tile]);
      this.signals.delete(tile);
      entry.demolition.signals.push(tile);
      return this.demolished(entry, "signal");
    }
    // At a crossing of the rival's line only the player's piece goes.
    if (this.track[tile] === 0 && this.rivalAt(tile)) return fail(`This line belongs to ${this.rivalName()}`);
    if (this.track[tile] === 0) return ok("nothing");
    if (this.mainLine.has(tile)) return fail("The main line belongs to the railway; it cannot be removed");
    if (this.trainOnTile(tile)) return fail("A train is on that track");
    const entry = this.demolition(join);
    entry.demolition.tiles.add([tile, ...DIRS.map((d) => this.neighbor(tile, d)).filter((n) => n >= 0)]);
    entry.demolition.received += this.takeUp(tile);
    entry.demolition.track++;
    return this.demolished(entry, "track");
  }

  /** Takes up the track on `tile`, refunding COSTS.trackRefund of what its connections cost this year. Returns the refund. */
  private takeUp(tile: number): number {
    let refund = 0;
    for (const d of DIRS) {
      if ((this.track[tile]! & bit(d)) === 0) continue;
      const n = this.neighbor(tile, d);
      if (n < 0) continue;
      this.track[n]! &= ~bit(opposite(d));
      refund += this.connectionPrice(SPAN[this.terrain[tile]!] ?? SPAN[this.terrain[n]!] ?? "track", this.ironRails.has(tile) ? "iron" : "steel");
    }
    this.track[tile] = 0;
    this.ironRails.delete(tile);
    const back = this.money === null ? 0 : Math.round(refund * COSTS.trackRefund);
    this.spend(-back);
    return back;
  }

  /** The Undo entry for a bulldozing: with `join`, the one just before if it was a bulldozing, else a new one. */
  private demolition(join: boolean): UndoEntry & { demolition: Demolition } {
    const last = this.undoStack.at(-1);
    if (join && last?.demolition) return last as UndoEntry & { demolition: Demolition };
    const demolition: Demolition = { tiles: this.tileRestorer([]), stations: [], signals: [], businesses: [], plots: [], track: 0, received: 0 };
    return this.remember({
      label: "bulldozing",
      cost: 0,
      demolition,
      check: () => this.rebuildReason(demolition),
      revert: () => this.rebuild(demolition),
    });
  }

  /** Brings a bulldozing's Undo entry up to date with what it has now taken away. */
  private demolished<T>(entry: UndoEntry & { demolition: Demolition }, value: T): Result<T> {
    const d = entry.demolition;
    d.tiles.snapshot();
    const parts = [
      ...d.stations.map((s) => s.station.name),
      ...(d.track > 0 ? [`${d.track} ${d.track === 1 ? "tile" : "tiles"} of track`] : []),
      ...(d.signals.length > 0 ? [d.signals.length === 1 ? "a signal" : `${d.signals.length} signals`] : []),
      ...d.businesses.map((b) => `the ${BUSINESSES[b.kind].name.toLowerCase()}`),
      ...(d.plots.length > 0 ? [d.plots.length === 1 ? "the plot" : `${d.plots.length} plots`] : []),
    ];
    entry.label = `bulldozing ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]}`;
    entry.cost = -d.received;
    this.version++;
    return ok(value);
  }

  /** Why Undo can't put back what a bulldozing took away, or null if it can. */
  private rebuildReason(d: Demolition): string | null {
    const taken = (t: number) => this.buildingReason(t) !== null || this.track[t] !== 0 || this.stationOf[t] !== -1 || this.yardOf[t] !== -1;
    for (const { station } of d.stations) {
      if (station.tiles.some((t) => this.trainOnTile(t))) return "A train is on that track";
      if (station.yard.some(taken)) return `Something has been built where the yard of ${station.name} was`;
    }
    for (const b of d.businesses) if (b.tiles.some(taken)) return `Something has been built where the ${BUSINESSES[b.kind].name.toLowerCase()} was`;
    for (const p of d.plots) if (taken(p.tile)) return "Something has been built on that land";
    return d.tiles.check();
  }

  /** Puts back what a bulldozing took away: track, stations and their places in timetables, signals, businesses and land. */
  private rebuild(d: Demolition): void {
    d.tiles.restore();
    for (const { station, timetables } of [...d.stations].reverse()) {
      for (const t of station.tiles) this.stationOf[t] = station.id;
      for (const t of station.yard) this.yardOf[t] = station.id;
      this.stations.set(station.id, station);
      // Only into timetables nobody has changed since.
      for (const { train, stops, left } of timetables) {
        if (!this.trains.includes(train) || train.stops !== left) continue;
        const target = train.stops[train.stopIndex];
        train.stops = stops;
        train.stopIndex = target ? stops.indexOf(target) : 0;
        if (!target && train.status !== "away") planRoute(this, train);
      }
    }
    for (const t of d.signals) this.signals.add(t);
    for (const b of d.businesses) {
      for (const t of b.tiles) this.businessOf[t] = b.id;
      this.businesses.push(b);
    }
    for (const p of d.plots) {
      this.plotOf[p.tile] = p.id;
      this.plots.push(p);
    }
  }

  // ---- signals ----

  /** Why a signal can't go on (x, y), or null if it can. */
  checkSignal(x: number, y: number): string | null {
    const tile = this.index(x, y);
    if (tile < 0) return "Signals go on the map";
    if (this.signals.has(tile)) return "There is a signal here already";
    const mask = this.track[tile]!;
    if (mask !== (bit(N) | bit(S)) && mask !== (bit(E) | bit(W))) return "Signals go on a straight piece of track";
    if (this.mainLine.has(tile)) return MAIN_LINE_TRACK;
    if (this.rivalAt(tile)) return `Signals can't go where your track crosses ${this.rivalName()}'s line`;
    if (this.stationOf[tile] !== -1) return "A platform end works as a signal already; put this on the line beside it";
    if (this.terrain[tile] === "water") return "Signals go on land, not on a bridge";
    if (this.terrain[tile] === "mountain") return "Signals go on open land, not in a tunnel";
    return this.unaffordable(this.price(COSTS.signal));
  }

  placeSignal(x: number, y: number): Result {
    const reason = this.checkSignal(x, y);
    if (reason) return fail(reason);
    const tile = this.index(x, y);
    this.signals.add(tile);
    const cost = this.price(COSTS.signal);
    this.spend(cost);
    this.version++;
    this.remember({
      label: "a signal",
      cost,
      gone: () => !this.signals.has(tile),
      check: () => null,
      revert: () => this.signals.delete(tile),
    });
    return ok(undefined);
  }

  /** Whether laying `path` would give tile path[i] an edge it hasn't got, so it would no longer be straight. */
  private branchesAt(path: ReadonlyArray<readonly [number, number]>, i: number): boolean {
    const [x, y] = path[i]!;
    const mask = this.track[this.index(x, y)]!;
    return [path[i - 1], path[i + 1]].some((p) => {
      if (!p) return false;
      const d = dirBetween(x, y, p[0], p[1]);
      return d !== null && (mask & bit(d)) === 0;
    });
  }

  /**
   * The track split into blocks at signals: `of` gives each tile's block (-1 for signals, crossings,
   * the main line and bare ground) and `guarded` the blocks a signal leads into, the ones trains must wait
   * to enter while another train is in them. Track with no signal round it is not guarded at all,
   * so a network without signals runs exactly as before.
   */
  blocks(): { of: Int32Array; guarded: ReadonlySet<number> } {
    if (this.blockCache?.version === this.version) return this.blockCache;
    const of = new Int32Array(this.track.length).fill(-1);
    const guarded = new Set<number>();
    /** A crossing: two lines over one tile. Each goes straight on, so a block runs through it but never turns onto the other line. */
    const crossing = (t: number) => this.track[t] === 0b1111;
    let next = 0;
    for (let start = 0; start < of.length; start++) {
      if (this.track[start] === 0 || of[start]! >= 0 || this.signals.has(start) || this.mainLine.has(start) || crossing(start)) continue;
      const stack = [start];
      of[start] = next;
      while (stack.length > 0) {
        const t = stack.pop()!;
        for (const d of edgesOf(this.track[t]!)) {
          let n = this.neighbor(t, d);
          while (n >= 0 && crossing(n)) n = this.neighbor(n, d);
          if (n < 0 || (this.track[n]! & bit(opposite(d))) === 0) continue;
          if (this.signals.has(n)) {
            guarded.add(next);
            continue;
          }
          if (of[n]! >= 0 || this.mainLine.has(n)) continue;
          of[n] = next;
          stack.push(n);
        }
      }
      next++;
    }
    this.blockCache = { version: this.version, of, guarded };
    return this.blockCache;
  }

  signalHold(train: Train, route: readonly RouteStep[]): { by: Train; block: number } | undefined {
    if (this.signals.size === 0) return undefined;
    const { of, guarded } = this.blocks();
    for (let i = 0; i < 2; i++) {
      const step = route[i];
      if (!step || step === "reverse") return undefined;
      if (!this.signals.has(step.tile)) continue;
      const after = route[i + 1];
      if (!after || after === "reverse") return undefined;
      const block = of[after.tile]!;
      if (block < 0 || !guarded.has(block)) return undefined;
      const inside = this.trains.find((t) => t !== train && t.status !== "away" && t.path.some((s) => of[s.tile] === block));
      const claimant = this.trains.find((t) => t.id === this.claims.get(block));
      const by = inside ?? (claimant && claimant !== train && this.claimLive(claimant, block) ? claimant : undefined);
      if (by) return { by, block };
      // A clear signal: the way is this train's until it has gone through.
      this.claims.set(block, train.id);
      return undefined;
    }
    return undefined;
  }

  /** Whether a train still holds the block it claimed: it is in it, or about to enter it. */
  private claimLive(train: Train, block: number): boolean {
    if (train.status === "away") return false;
    const { of } = this.blocks();
    return train.path.some((s) => of[s.tile] === block) || train.route.slice(0, 3).some((s) => s !== "reverse" && of[s.tile] === block);
  }

  inBlock(tile: number, block: number): boolean {
    return this.blocks().of[tile] === block;
  }

  /**
   * Single-track working. The player's plain track split into sections: runs between platforms,
   * junctions and buffer stops, where two trains can't pass. Each platform is a section of its own,
   * since two trains can't pass on one either, whether they stop there or run through. Crossings are
   * see-through, like the signal blocks', so a line keeps one section across another. `of` gives
   * each tile's section, -1 for junctions, crossings, the main line and bare ground; `signalled` the
   * sections with a signal along them.
   */
  sections(): { of: Int32Array; signalled: ReadonlySet<number> } {
    if (this.sectionCache?.version === this.version) return this.sectionCache;
    const of = new Int32Array(this.track.length).fill(-1);
    const crossing = (t: number) => this.track[t] === 0b1111;
    const plain = (t: number) => this.track[t] !== 0 && this.stationOf[t] === -1 && !this.mainLine.has(t) && edgesOf(this.track[t]!).length <= 2;
    let next = 0;
    for (const station of this.stations.values()) {
      if (station.tiles.some((t) => this.mainLine.has(t) || this.track[t] === 0)) continue;
      for (const t of station.tiles) of[t] = next;
      next++;
    }
    for (let start = 0; start < of.length; start++) {
      if (of[start]! >= 0 || !plain(start)) continue;
      const stack = [start];
      of[start] = next;
      while (stack.length > 0) {
        const t = stack.pop()!;
        for (const d of edgesOf(this.track[t]!)) {
          let n = this.neighbor(t, d);
          while (n >= 0 && crossing(n)) n = this.neighbor(n, d);
          if (n < 0 || (this.track[n]! & bit(opposite(d))) === 0 || of[n]! >= 0 || !plain(n)) continue;
          of[n] = next;
          stack.push(n);
        }
      }
      next++;
    }
    const signalled = new Set([...this.signals].map((t) => of[t]!).filter((s) => s >= 0));
    this.sectionCache = { version: this.version, of, signalled };
    return this.sectionCache;
  }

  inSection(tile: number, section: number): boolean {
    return this.sections().of[tile] === section;
  }

  /** Where a train leaves `section`: the first tile past it, under the train or along its route, or -1 if it turns back first or never gets out. */
  private exitOf(train: Train, section: number): number {
    const { of } = this.sections();
    // Its head already out, its tail still in: the first tile past the section under it.
    const body = train.path;
    for (let i = body.length - 1; i > 0; i--) {
      if (of[body[i]!.tile] !== section) continue;
      let j = i - 1;
      while (j > 0 && this.track[body[j]!.tile] === 0b1111) j--;
      if (of[body[j]!.tile] !== section && this.track[body[j]!.tile] !== 0b1111) return body[j]!.tile;
    }
    let entered = train.path.some((s) => of[s.tile] === section);
    for (const step of train.route) {
      if (step === "reverse") return -1;
      if (this.track[step.tile] === 0b1111) continue;
      if (of[step.tile] === section) entered = true;
      else if (entered) return step.tile;
    }
    return -1;
  }

  /**
   * Single-track working: before a train enters a section of single track, the train it must wait
   * for, if any. Looking through junctions and crossings, it finds the next section along `route`
   * the train isn't in yet, and holds it back while another train is in that section or has been
   * let into it; while a train standing just past the section's far end will have to come through
   * it; or while a train coming the other way is already on the single track further along its way
   * (see oncoming). So trains never meet on single track. Where the player has put a signal along a
   * section, trains going the same way may follow each other in, the signals keeping them apart. A
   * train let in claims the section until it has gone through.
   */
  lineHold(train: Train, route: readonly RouteStep[]): { by: Train; section: number } | undefined {
    const check = this.lineCheck(train, route);
    if (!check || check.by) return check as { by: Train; section: number } | undefined;
    let mine = this.sectionClaims.get(check.section);
    if (!mine) this.sectionClaims.set(check.section, (mine = new Set()));
    mine.add(train.id);
    return undefined;
  }

  /**
   * The train `train` would be held up for were it to take `route`: before the next section along it,
   * as lineHold does, without letting it in; or coming the other way further along (see oncoming).
   */
  wouldHold(train: Train, route: readonly RouteStep[]): Train | undefined {
    if (train.railway) return undefined;
    const others = this.trains.filter((t) => t !== train && t.status !== "away");
    // The first section along it the train isn't in: one another train is on is no way round.
    const { of } = this.sections();
    const step = route.find((s) => s !== "reverse" && of[s.tile]! >= 0 && !train.path.some((p) => of[p.tile] === of[s.tile]));
    const next = step && step !== "reverse" ? of[step.tile]! : -1;
    const there = next >= 0 ? others.find((t) => t.path.some((s) => of[s.tile] === next)) : undefined;
    return there ?? this.lineCheck(train, route)?.by ?? this.oncoming(train, route, others);
  }

  /** The next section along `route` that lineHold decides on, and the train holding `train` back from it, if any. */
  private lineCheck(train: Train, route: readonly RouteStep[]): { by?: Train; section: number } | undefined {
    if (train.railway) return undefined;
    const { of, signalled } = this.sections();
    for (let i = 0; i < LINE_LOOK_AHEAD + STATION_LENGTH; i++) {
      const step = route[i];
      if (!step || step === "reverse") return undefined;
      const section = of[step.tile]!;
      if (section < 0) continue;
      if (train.path.some((s) => of[s.tile] === section)) return undefined;
      // Where it leaves the section, and the tiles past its far end up to the next section: a platform, or a junction.
      let exit = -1;
      const beyond = new Set<number>();
      for (let j = i + 1; j < route.length; j++) {
        const after = route[j]!;
        if (after === "reverse") break;
        if (this.track[after.tile] === 0b1111) continue;
        if (of[after.tile] === section) {
          if (exit >= 0) break;
          continue;
        }
        if (exit < 0) exit = after.tile;
        if (of[after.tile]! >= 0) break;
        beyond.add(after.tile);
      }
      const sameWay = (t: Train) => signalled.has(section) && exit >= 0 && this.exitOf(t, section) === exit;
      const others = this.trains.filter((t) => t !== train && t.status !== "away");
      const inside = others.find((t) => t.path.some((s) => of[s.tile] === section) && !sameWay(t));
      const claims = this.sectionClaims.get(section);
      let claimant: Train | undefined;
      for (const id of claims ?? []) {
        if (id === train.id) continue;
        const t = others.find((o) => o.id === id);
        if (!t || !t.route.slice(0, LINE_LOOK_AHEAD + STATION_LENGTH).some((s) => s !== "reverse" && of[s.tile] === section)) {
          claims!.delete(id);
        } else if (!sameWay(t)) {
          claimant = t;
          break;
        }
      }
      const waiting = others.find((t) => t.path.some((s) => beyond.has(s.tile)) && this.willEnter(t, section));
      const by = inside ?? claimant ?? waiting ?? this.oncoming(train, route, others);
      return by ? { by, section } : { section };
    }
    return undefined;
  }

  /**
   * Whether a train just past a section will come through it: one whose route runs into it, one at
   * or about to stop at a platform there whose way on to its next stop does, or one going nowhere.
   * A train on its way elsewhere will clear the track.
   */
  private willEnter(train: Train, section: number): boolean {
    if (train.status === "idle" || train.status === "noRoute") return true;
    const { of } = this.sections();
    // Far enough to see past a platform, and a change of ends on it.
    const reach = LINE_LOOK_AHEAD + STATION_LENGTH;
    const into = (route: readonly RouteStep[] | null) => (route ?? []).slice(0, reach).some((s) => s !== "reverse" && of[s.tile] === section);
    const route = train.status === "dwelling" ? [] : train.route;
    if (into(route)) return true;
    if (route.length > reach) return false;
    // It stops here: where it goes after that.
    if (!train.stops[(train.stopIndex + 1) % train.stops.length]) return true;
    return into(this.nextLeg(train));
  }

  /** The way a train will take from its next stop to the one after, or null if it has none. */
  private nextLeg(train: Train): RouteStep[] | null {
    const stop = train.stops[(train.stopIndex + 1) % train.stops.length];
    if (!stop) return null;
    const route = train.status === "dwelling" ? [] : train.route;
    const head = train.path[0]!;
    const last = route.at(-1);
    const end = last === undefined ? `${head.tile}:${head.exit}` : last === "reverse" ? `r${route.length}` : `${last.tile}:${last.exit}`;
    const key = `${this.version}:${train.stopIndex}:${end}`;
    let cached = this.nextRoutes.get(train.id);
    if (cached?.key !== key) {
      let body = trainBody(train);
      for (const step of route) body = step === "reverse" ? body.map(flip).reverse() : [step, ...body].slice(0, body.length);
      cached = { key, route: findRoute(this, body, stop.stationId, true, train.railway) };
      this.nextRoutes.set(train.id, cached);
    }
    return cached.route;
  }

  /**
   * The sections of single track a train will run through, in order: the one its head is in, then
   * those along `route` to its stop, then those on its way from there to the stop after. `forks`
   * holds the places in that list reached through a junction from the section before.
   */
  private sectionsAhead(train: Train, route: readonly RouteStep[] = train.status === "dwelling" ? [] : train.route): { sections: number[]; forks: Set<number> } {
    const head = train.path[0]!;
    const key = `${this.version}:${train.stopIndex}:${train.status}:${head.tile}:${head.exit}:${route.length}`;
    const cached = this.aheadCache.get(train.id);
    if (cached?.key === key && cached.route === route) return cached.ahead;
    const { of } = this.sections();
    const ahead = { sections: [] as number[], forks: new Set<number>() };
    let junction = false;
    const add = (tile: number) => {
      const s = of[tile]!;
      if (s < 0) junction ||= this.track[tile] !== 0b1111 && !this.mainLine.has(tile);
      else if (ahead.sections.at(-1) !== s) {
        if (junction && ahead.sections.length > 0) ahead.forks.add(ahead.sections.length);
        ahead.sections.push(s);
      }
      if (s >= 0) junction = false;
    };
    add(head.tile);
    for (const step of route) if (step !== "reverse") add(step.tile);
    for (const step of this.nextLeg(train) ?? []) if (step !== "reverse") add(step.tile);
    this.aheadCache.set(train.id, { key, route, ahead });
    return ahead;
  }

  /**
   * A train coming the other way along the single track `train` is about to take: one already in a
   * section further along its way (to its stop and on to the next), or let into one, whose own way
   * runs straight back from there along each section between, with no passing place in between. Were
   * `train` let in too, the two would meet on that stretch, each waiting for the section the other
   * is in. So it waits where it is until the other has come through. A train the other way that
   * turns off before reaching it, or takes the other side of a loop, doesn't hold it up.
   */
  private oncoming(train: Train, route: readonly RouteStep[], others: readonly Train[]): Train | undefined {
    const { of } = this.sections();
    const { sections: mine, forks } = this.sectionsAhead(train, route);
    // From the first section it isn't in yet: c[0] is the next one, the one it is about to enter.
    const from = mine.findIndex((s) => !train.path.some((step) => of[step.tile] === s));
    if (from < 0) return undefined;
    const c = mine.slice(from);
    const ringed = this.ringedSections();
    // Where the two could pass: a junction between c[k - 1] and c[k] with a ring of track through it, as at the end of a passing loop.
    const passing = (k: number) => forks.has(from + k) && (ringed.has(c[k - 1]!) || ringed.has(c[k]!));
    // One already in the next section is held up for by lineHold's own check.
    if (c.length < 2) return undefined;
    return others.find((t) => {
      if (t.railway) return false;
      let theirs: number[] | undefined;
      for (let j = 1; j < c.length; j++) {
        const claimed = this.sectionClaims.get(c[j]!)?.has(t.id) && t.route.slice(0, LINE_LOOK_AHEAD + STATION_LENGTH).some((step) => step !== "reverse" && of[step.tile] === c[j]);
        if (!claimed && !t.path.some((step) => of[step.tile] === c[j])) continue;
        theirs ??= this.sectionsAhead(t).sections;
        // A loop, or any other way round, between the two: they can pass there.
        if (Array.from({ length: j }, (_, k) => k + 1).some(passing)) break;
        // Their way from c[j] back along c[j - 1], …, c[0], at any point along it.
        for (let p = theirs.indexOf(c[j]!); p >= 0; p = theirs.indexOf(c[j]!, p + 1)) {
          let k = 1;
          while (k <= j && theirs[p + k] === c[j - k]) k++;
          if (k > j) return true;
        }
      }
      return false;
    });
  }

  /**
   * Sections of single track on a ring of track, such as either side of a passing loop: where trains
   * coming opposite ways can get by each other. Worked out over sections and the junctions between
   * them, so two lines that only cross make no ring, as a train can't turn at a crossing.
   */
  private ringedSections(): ReadonlySet<number> {
    if (this.ringCache?.version === this.version) return this.ringCache.sections;
    const { of } = this.sections();
    const count = Math.max(-1, ...of) + 1;
    // Nodes: each section, then each junction tile. Links: track joining two of them.
    const node = new Map<number, number>();
    const nodeOf = (t: number): number => {
      if (of[t]! >= 0) return of[t]!;
      let n = node.get(t);
      if (n === undefined) node.set(t, (n = count + node.size));
      return n;
    };
    const links: [number, number][] = [];
    for (let t = 0; t < this.track.length; t++) {
      if (this.track[t] === 0 || this.track[t] === 0b1111 || this.mainLine.has(t)) continue;
      for (const d of edgesOf(this.track[t]!)) {
        let n = this.neighbor(t, d);
        while (n >= 0 && this.track[n] === 0b1111) n = this.neighbor(n, d);
        if (n <= t || this.mainLine.has(n) || (this.track[n]! & bit(opposite(d))) === 0) continue;
        const a = nodeOf(t);
        const b = nodeOf(n);
        if (a !== b) links.push([a, b]);
      }
    }
    // Links on a cycle: depth-first, without recursion; a link that is not a bridge lies on a ring.
    const adjacent = new Map<number, { to: number; link: number }[]>();
    for (const [i, [a, b]] of links.entries()) {
      adjacent.set(a, [...(adjacent.get(a) ?? []), { to: b, link: i }]);
      adjacent.set(b, [...(adjacent.get(b) ?? []), { to: a, link: i }]);
    }
    const found = new Map<number, number>();
    const low = new Map<number, number>();
    const sections = new Set<number>();
    let clock = 0;
    for (const root of adjacent.keys()) {
      if (found.has(root)) continue;
      found.set(root, clock);
      low.set(root, clock++);
      const stack = [{ at: root, via: -1, next: 0 }];
      while (stack.length > 0) {
        const top = stack[stack.length - 1]!;
        const out = adjacent.get(top.at)!;
        if (top.next < out.length) {
          const { to, link } = out[top.next++]!;
          if (link === top.via) continue;
          if (!found.has(to)) {
            found.set(to, clock);
            low.set(to, clock++);
            stack.push({ at: to, via: link, next: 0 });
          } else low.set(top.at, Math.min(low.get(top.at)!, found.get(to)!));
          continue;
        }
        stack.pop();
        const up = stack[stack.length - 1];
        if (!up) continue;
        low.set(up.at, Math.min(low.get(up.at)!, low.get(top.at)!));
        // The link up to here is on a ring unless nothing below reaches back above it.
        if (low.get(top.at)! <= found.get(up.at)!) for (const n of [up.at, top.at]) if (n < count) sections.add(n);
      }
    }
    this.ringCache = { version: this.version, sections };
    return sections;
  }

  /** Whether a signal shows red: a train is in a block it guards. For drawing. */
  signalRed(tile: number): boolean {
    const { of, guarded } = this.blocks();
    return edgesOf(this.track[tile]!).some((d) => {
      const block = of[this.neighbor(tile, d)] ?? -1;
      return block >= 0 && guarded.has(block) && this.trains.some((t) => t.status !== "away" && t.path.some((s) => of[s.tile] === block));
    });
  }

  // ---- trains ----

  /** The train on `tile`, if any. Trains off the map are on no tile. */
  trainOnTile(tile: number): Train | undefined {
    return this.trains.find((t) => t.status !== "away" && t.path.some((s) => s.tile === tile));
  }

  occupant(train: Train, tile: number): Train | undefined {
    return (
      this.trains.find((t) => t !== train && t.status !== "away" && t.path.some((s) => s.tile === tile)) ??
      // Where the player's track crosses the rival's line, one train at a time.
      (this.rivalAt(tile) ? this.rivalTrains.find((t) => t.path.some((s) => s.tile === tile)) : undefined)
    );
  }

  /**
   * One train at a time on a platform it stops at: two trains bound for one platform from its two ends
   * would otherwise meet on it nose to nose, each in the way of the other's berth. The second waits
   * short of the platform until the first has left it.
   */
  platformHold(train: Train, tile: number, stationId: number): Train | undefined {
    if (train.railway || this.stationOf[tile] !== stationId) return undefined;
    const on = (t: Train) => t.path.some((s) => this.stationOf[s.tile] === stationId);
    if (on(train)) return undefined;
    return this.trains.find((t) => t !== train && t.status !== "away" && on(t));
  }

  checkTrain(stationId: number, cars: number, kind: TrainKind, model: ModelId = this.defaultModel(kind)): string | null {
    const station = this.stations.get(stationId);
    if (!station) return "No such station";
    if (this.onMainLine(station)) return `${station.name} ${MAIN_LINE_STOP}`;
    if (station.kind !== kind) {
      return `${kind === "freight" ? "Freight" : "Passenger"} trains can only be placed at ${kind} stations`;
    }
    if (!Number.isInteger(cars) || cars < 1 || cars > MAX_CARS) return `Trains have 1–${MAX_CARS} cars`;
    const why = this.modelReason(model, kind);
    if (why) return why;
    if (station.tiles.some((t) => this.trainOnTile(t))) return `${station.name} already has a train in it`;
    return this.unaffordable(this.trainPrice(cars, model));
  }

  /** Why a train of `kind` can't be a `model`, or null if it can. */
  private modelReason(model: ModelId, kind: TrainKind): string | null {
    if (!isModelId(model)) return "There is no such train model";
    const m = MODELS[model];
    if (m.kind !== kind) return `The ${m.name} is a ${m.kind} train`;
    if (!this.reached(m.onSale)) return `The ${m.name} is on sale from ${this.dayName(dayOfDate(this.startYear, m.onSale))}`;
    if (!this.modelOnSale(model)) return `The ${m.name} is no longer built`;
    return null;
  }

  /** Whether a model can be bought now: from the month it was first built until the month it stopped being built. */
  modelOnSale(model: ModelId): boolean {
    const m = MODELS[model];
    return this.reached(m.onSale) && (!m.offSale || !this.reached(m.offSale));
  }

  /** The model a new train of `kind` gets unless another is chosen: the usual one on sale now. */
  defaultModel(kind: TrainKind): ModelId {
    return defaultModel(kind, (id) => this.modelOnSale(id));
  }

  addTrain(stationId: number, cars: number, kind: TrainKind = "passenger", model: ModelId = this.defaultModel(kind)): Result<Train> {
    const reason = this.checkTrain(stationId, cars, kind, model);
    if (reason) return fail(reason);
    const id = this.nextTrainId;
    const station = this.stations.get(stationId)!;
    const train = this.placeTrain(station, cars, kind, TRAIN_COLORS[(id - 1) % TRAIN_COLORS.length]!, model);
    // Its timetable starts where it was put, so the player only adds where it goes next. It stands
    // there idle, costing nothing to run, until the timetable gives it somewhere else to go.
    this.applyTimetable(train, [{ stationId: station.id, dwell: 1, departures: [], freight: this.freightGuess(train.kind, station) }], false);
    const cost = this.trainPrice(cars, model);
    this.spend(cost);
    if (train.life) train.life.invested = this.money === null ? 0 : cost;
    this.remember({
      label: train.name,
      cost,
      gone: () => !this.trains.includes(train),
      check: () => {
        // Only while it is still where it was put, before it has carried anything.
        const home = train.path.every((s) => station.tiles.includes(s.tile));
        if (train.model !== model || train.cars !== cars) return `${train.name} has been changed since; sell it instead`;
        if (!home || train.stats.today.departures > 0 || train.stats.yesterday.departures > 0) {
          return `${train.name} has been running; sell it instead`;
        }
        return null;
      },
      revert: () => this.trains.splice(this.trains.indexOf(train), 1),
    });
    return ok(train);
  }

  /**
   * What changing a train to `model` would cost: the new train's price less the usual refund on the
   * old one (negative: money back). It must be standing at a platform with no more aboard than the
   * new model holds.
   */
  modelChangeCost(trainId: number, model: ModelId): Result<number> {
    const train = this.trains.find((t) => t.id === trainId);
    if (!train) return fail("No such train");
    if (train.railway) return fail(`${train.name} belongs to the railway`);
    if (train.model === model) return fail(`${train.name} is a ${MODELS[model].name} already`);
    const why = this.modelReason(model, train.kind);
    if (why) return fail(why);
    if (train.status !== "dwelling" && train.status !== "idle") return fail(`${train.name} can change model only while standing at a platform`);
    const holds = MODELS[model].perCar * train.cars;
    const aboard = train.kind === "passenger" ? this.ridersAboard(train) : train.cargo;
    if (aboard > holds) return fail(`${aboard} ${train.kind === "passenger" ? "riders are" : "t is"} aboard; a ${MODELS[model].name} holds ${holds}`);
    // During a trade-in offer an outclassed engine fetches more (see era.ts).
    return ok(this.trainPrice(train.cars, model) - Math.floor(this.trainPrice(train.cars, train.model) * refundShare(this, train, model)));
  }

  /** What overhauling a train costs: OVERHAUL_SHARE of its price this year (nothing where building is free). */
  overhaulCost(trainId: number): Result<number> {
    const train = this.trains.find((t) => t.id === trainId);
    if (!train) return fail("No such train");
    if (train.railway) return fail(`${train.name} belongs to the railway`);
    return ok(this.money === null ? 0 : Math.round(this.trainPrice(train.cars, train.model) * OVERHAUL_SHARE));
  }

  /** Makes a train good as new: no wear, and repaired at once if it has broken down. */
  overhaulTrain(trainId: number): Result<number> {
    const cost = this.overhaulCost(trainId);
    if (!cost.ok) return cost;
    const why = this.unaffordable(cost.value);
    if (why) return fail(why);
    const train = this.trains.find((t) => t.id === trainId)!;
    train.builtAt = this.time;
    train.brokenUntil = null;
    this.spend(cost.value);
    if (train.life) train.life.invested += cost.value;
    this.reopenPayoff(train);
    this.version++;
    return cost;
  }

  changeModel(trainId: number, model: ModelId): Result<number> {
    const cost = this.modelChangeCost(trainId, model);
    if (!cost.ok) return cost;
    const why = this.unaffordable(cost.value);
    if (why) return fail(why);
    const train = this.trains.find((t) => t.id === trainId)!;
    train.model = model;
    // A new train: no wear, and a new engine at its head.
    train.builtAt = this.time;
    const old = train.engine;
    issueEngine(this, train, train.lastTownId);
    this.retireEngine(old);
    this.spend(cost.value);
    // A refund takes off what it has cost, never below nothing.
    if (train.life) train.life.invested = Math.max(0, train.life.invested + cost.value);
    this.reopenPayoff(train);
    this.version++;
    return cost;
  }

  /**
   * The platform tiles a train stands on and behind it, head first, while it is berthed at the end of
   * a platform; null if it isn't (on the move, or held short of one).
   */
  private platformBehind(train: Train): number[] | null {
    if (train.status !== "dwelling" && train.status !== "idle") return null;
    const head = train.path[0];
    if (!head || train.progress < 1 - 1e-9) return null;
    const stationId = this.stationOf[head.tile]!;
    if (stationId < 0) return null;
    const ahead = this.neighbor(head.tile, head.exit);
    if (ahead >= 0 && this.stationOf[ahead] === stationId) return null;
    const tiles = [head.tile];
    for (let t = this.neighbor(head.tile, head.entry); t >= 0 && this.stationOf[t] === stationId; t = this.neighbor(t, head.entry)) tiles.push(t);
    return tiles;
  }

  /**
   * What giving a train `cars` cars would cost: the price of the cars added, at today's prices, or
   * (negative) what the cars taken off sell back for, the same share a sold train gives back. It must
   * be standing at a platform, with room on the platform for the longer train, and no more aboard
   * than the shorter one holds.
   */
  carsChangeCost(trainId: number, cars: number): Result<number> {
    const train = this.trains.find((t) => t.id === trainId);
    if (!train) return fail("No such train");
    if (train.railway) return fail(`${train.name} belongs to the railway`);
    if (!Number.isInteger(cars) || cars < 1 || cars > MAX_CARS) return fail(`Trains have 1–${MAX_CARS} cars`);
    if (cars === train.cars) return fail(`${train.name} has ${cars} car${cars > 1 ? "s" : ""} already`);
    const platform = this.platformBehind(train);
    if (!platform) return fail(`${train.name} can change cars only while standing at a platform`);
    if (cars > platform.length) return fail(`The platform is too short for ${cars} cars`);
    for (const t of platform.slice(train.cars, cars)) {
      if (this.occupant(train, t)) return fail("Another train is on the platform behind it");
    }
    if (cars < train.cars) {
      const passenger = train.kind === "passenger";
      const holds = passenger ? cars * MODELS[train.model].perCar : cargoCapacity({ ...train, cars }, this.freightCarFactor());
      const aboard = passenger ? this.ridersAboard(train) : train.cargo;
      if (aboard > holds) return fail(`${aboard} ${passenger ? "riders are" : "t is"} aboard; ${cars} car${cars > 1 ? "s hold" : " holds"} ${holds}`);
    }
    if (this.money === null) return ok(0);
    const difference = this.trainPrice(cars, train.model) - this.trainPrice(train.cars, train.model);
    if (difference >= 0) return ok(difference);
    return ok(-Math.floor(-difference * (this.fullRefund(train) ? 1 : COSTS.trainRefund)));
  }

  /** Adds cars to a train standing at a platform, or takes some off (see carsChangeCost). */
  changeCars(trainId: number, cars: number): Result<number> {
    const cost = this.carsChangeCost(trainId, cars);
    if (!cost.ok) return cost;
    const why = cost.value > 0 ? this.unaffordable(cost.value) : null;
    if (why) return fail(why);
    const train = this.trains.find((t) => t.id === trainId)!;
    const platform = this.platformBehind(train)!;
    const head = train.path[0]!;
    // Platforms are straight: every car stands on a segment running the same way as the head's.
    train.path = platform.slice(0, cars).map((tile) => ({ tile, entry: head.entry, exit: head.exit }));
    train.cars = cars;
    this.spend(cost.value);
    if (train.life) train.life.invested = Math.max(0, train.life.invested + cost.value);
    this.reopenPayoff(train);
    this.version++;
    return cost;
  }

  /**
   * Whether selling a train now gives back all it cost: within FULL_REFUND_MINUTES of buying it (or
   * changing its model, which puts a new engine on), before it has left the platform.
   */
  fullRefund(train: Train): boolean {
    return (
      !train.railway &&
      this.time - train.engine.since <= FULL_REFUND_MINUTES &&
      train.engine.miles === 0 &&
      train.stats.today.departures === 0 &&
      train.stats.yesterday.departures === 0
    );
  }

  /** What selling a train gives back now: its whole price this year just after buying it (see fullRefund), else COSTS.trainRefund of it. */
  saleValue(train: Train): number {
    if (this.money === null) return 0;
    return this.fullRefund(train) ? this.trainPrice(train.cars, train.model) : this.trainResale(train.cars, train.model);
  }

  /**
   * Trades in every train a new-engine offer names that is standing at a platform, in id order, for
   * the offered model; trains with too many aboard are passed over, and it stops when the money runs out.
   */
  tradeInAll(beatId: number): Result<{ changed: number; cost: number }> {
    const beat = this.era.beats.find((b) => b.id === beatId && b.kind === "loco");
    if (!beat || beat.to === null) return fail("No such offer");
    if (beat.choice !== "tradeIn" || beat.until === null || beat.until <= this.time) return fail(`The trade-in offer on the ${MODELS[beat.to].name} has ended`);
    let changed = 0;
    let cost = 0;
    for (const train of tradeInTrains(this, beat)) {
      if (train.status !== "dwelling" && train.status !== "idle") continue;
      const price = this.modelChangeCost(train.id, beat.to);
      if (!price.ok) continue;
      const short = this.unaffordable(price.value);
      if (short) {
        if (changed === 0) return fail(short);
        break;
      }
      const done = this.changeModel(train.id, beat.to);
      if (!done.ok) break;
      changed++;
      cost += done.value;
    }
    if (changed === 0) return fail("None of those trains is standing at a platform now");
    return ok({ changed, cost });
  }

  /**
   * Relays every tile of iron track on land in steel now, as the midnight relay does when it wears
   * out, charged as upkeep. It can't be undone, nor can anything built before it.
   */
  relayIronNow(): Result<number> {
    if (this.money === null) return fail("There is no money to pay for it here");
    if (!this.reached(STEEL_RAILS_ON_SALE)) return fail("Steel rails aren't on sale yet");
    const tiles = ironLand(this).map(([t]) => t);
    if (tiles.length === 0) return fail("None of your track is iron");
    const cost = relayCost(this);
    const why = this.unaffordable(cost);
    if (why) return fail(why);
    for (const t of tiles) this.ironRails.delete(t);
    this.charge("upkeep", cost);
    this.announce(`Relaid ${tiles.length} tiles of iron rail in steel: ${formatDollars(cost)}`, "info");
    // Undo would put the old iron back.
    this.undoStack = [];
    this.wornCount = 0;
    this.version++;
    return ok(cost);
  }

  /** Answers an era card (see era.ts). */
  chooseBeat(id: number, choice: Choice): Result {
    return chooseBeat(this, id, choice);
  }

  /**
   * The railway's own freight train: free, and the player can neither sell it nor change its
   * timetable. Generated maps add one to run the main line.
   */
  addRailwayTrain(stationId: number, cars: number, name: string, stops: readonly StopInput[]): Result<Train> {
    const station = this.stations.get(stationId);
    if (!station) return fail("No such station");
    if (station.tiles.some((t) => this.trainOnTile(t))) return fail(`${station.name} already has a train in it`);
    const train = this.placeTrain(station, cars, "freight", RAILWAY_COLOR);
    train.name = name;
    const timetable = this.applyTimetable(train, stops);
    if (!timetable.ok) {
      this.trains.pop();
      return timetable;
    }
    train.railway = true;
    train.life = null;
    return ok(train);
  }

  /** A first guess at what a train of `kind` does at a stop the player can change: load where a factory delivers, unload elsewhere. */
  freightGuess(kind: TrainKind, station: Station): FreightAction {
    if (kind !== "freight" || station.exit != null) return "none";
    return station.factoryId !== null ? "load" : "unload";
  }

  private placeTrain(station: Station, cars: number, kind: TrainKind, color: number, model: ModelId = this.defaultModel(kind)): Train {
    const train = createTrainAt(this.nextTrainId++, color, cars, kind, station.tiles, station.axis === "x" ? E : S, model);
    train.builtAt = this.time;
    issueEngine(this, train, station.townId);
    // A train starts out as having last called where it was placed.
    train.lastTownId = station.townId;
    this.trains.push(train);
    this.version++;
    return train;
  }

  /** A Veteran engine leaving the line is seen off in the news. */
  private retireEngine(engine: Engine): void {
    if (isVeteran(engine)) this.announce(`${engineLabel(engine)} retires after ${formatMiles(engine.miles)} miles`, "info");
  }

  /** Removes a train, refunding part of what one like it costs this year (all of it just after buying, see fullRefund). */
  removeTrain(id: number): Result<number> {
    const i = this.trains.findIndex((t) => t.id === id);
    if (i < 0) return fail("No such train");
    if (this.trains[i]!.railway) return fail(`${this.trains[i]!.name} belongs to the railway`);
    const refund = this.saleValue(this.trains[i]!);
    const [train] = this.trains.splice(i, 1);
    this.retireEngine(train!.engine);
    this.spend(-refund);
    this.version++;
    return ok(refund);
  }

  /**
   * A timetable run the other way round: the same first stop, then the rest in reverse. An
   * out-and-back timetable (A, B, C, B) stays as it is; a loop (A, B, C) becomes A, C, B.
   */
  static reversedStops(stops: readonly Stop[]): Stop[] {
    return stops.length < 2 ? stops.map((s) => ({ ...s })) : [stops[0]!, ...stops.slice(1).reverse()].map((s) => ({ ...s, departures: [...s.departures] }));
  }

  /** Takes one of the cards on offer in a run: it lasts the rest of the run, and any money it brings is paid in now. */
  pickCard(id: CardId): Result {
    const run = this.run;
    if (!run?.offer) return fail("There is no card to pick");
    if (!run.offer.includes(id)) return fail("That card isn't on offer");
    run.cards.push(id);
    run.offer = null;
    const card = CARDS[id];
    if (card.grant > 0 && this.money !== null) {
      this.money += card.grant;
      this.announce(`${card.name}: ${formatDollars(card.grant)} paid in`, "good");
    }
    // The year's targets were set before the pick: set them again from where the company stands now.
    if (this.yearTargets) {
      this.yearTargets = null;
      this.setYearTargets();
    }
    this.version++;
    return ok(undefined);
  }

  /** Sends a train round its timetable the other way. */
  reverseTimetable(trainId: number): Result {
    const train = this.trains.find((t) => t.id === trainId);
    if (!train) return fail("No such train");
    if (train.stops.length < 3) return fail("Only a timetable of three or more stops runs differently the other way round");
    return this.setTimetable(trainId, World.reversedStops(train.stops));
  }

  /**
   * The jam a train is caught in, if any: trains round a ring, each held up for a while by the next
   * (two nose to nose, or three or more each waiting for the one ahead), so none of them can move
   * until one backs up. `ring` is those trains, starting from this one if it is one of them;
   * `queued` says it isn't, but is waiting in a queue behind them.
   */
  jam(train: Train): { ring: Train[]; queued: boolean } | undefined {
    const chain: Train[] = [];
    for (let t: Train | undefined = train; t; t = this.trains.find((o) => o.id === t!.blockedBy)) {
      if (t.status !== "blocked" || this.time - (this.heldSince.get(t.id) ?? this.time) < JAM_MINUTES) return undefined;
      const i = chain.indexOf(t);
      if (i >= 0) return { ring: chain.slice(i), queued: i > 0 };
      chain.push(t);
    }
    return undefined;
  }

  /**
   * Where a passing loop would let `train` and the trains it is held up by get by each other: beside a
   * straight stretch of single track they all run along (to their stops and on to the next), a little
   * longer than the shortest loop where it fits, the cheapest of those counting each tile it lies from
   * `train` as a tile of track more. Null where none of their way is straight and long enough with
   * room beside it. With the money it costs, which may be more than there is.
   */
  suggestLoop(trainId: number): LoopSuggestion | null {
    const train = this.trains.find((t) => t.id === trainId);
    if (!train || train.railway) return null;
    const jam = this.jam(train);
    const by = this.trains.find((t) => t.id === train.blockedBy);
    const trains = jam ? [...jam.ring, ...(jam.queued ? [train] : [])] : by ? [train, by] : [train];
    const way = new Set<number>();
    for (const t of trains) {
      if (t.railway) continue;
      for (const step of [...t.path, ...t.route, ...(this.nextLeg(t) ?? [])]) if (step !== "reverse") way.add(step.tile);
    }
    const head = train.path[0]!.tile;
    const [hx, hy] = [head % this.width, Math.floor(head / this.width)];
    const tile = this.connectionPrice("track", this.defaultRail());
    const found: (LoopSuggestion & { score: number })[] = [];
    for (const span of [LOOP_MIN_SPAN + 1, LOOP_MIN_SPAN]) {
      for (const t of way) {
        const [x, y] = [t % this.width, Math.floor(t / this.width)];
        for (const along of [E, S] as const) {
          const [ex, ey] = [x + dx(along) * span, y + dy(along) * span];
          const end = this.index(ex, ey);
          if (end < 0 || !way.has(end)) continue;
          const plan = this.planLoop(x, y, ex, ey);
          if ("reason" in plan) continue;
          const cost = this.trackCost(plan.path);
          const away = Math.abs((x + ex) / 2 - hx) + Math.abs((y + ey) / 2 - hy);
          const score = cost + away * tile;
          found.push({ from: { x, y }, to: { x: ex, y: ey }, path: plan.path, cost, score });
        }
      }
      if (found.length > 0) break;
    }
    const best = found.sort((a, b) => a.score - b.score)[0];
    return best ? { from: best.from, to: best.to, path: best.path, cost: best.cost } : null;
  }

  /**
   * Backs a jammed train out of the way: it turns round where it stands and runs back to the nearest
   * place clear of the way of the train waiting for it, such as a siding or the other side of a loop,
   * then on towards its stop once the line is clear. Trains queued behind it back up too, each far
   * enough to make room for the one in front. None runs onto track another train stands on. Refused
   * when there is no such place behind them.
   */
  backUp(trainId: number): Result {
    const train = this.trains.find((t) => t.id === trainId);
    if (!train || train.railway) return fail("No such train");
    const jam = this.jam(train);
    if (!jam) return fail(`${train.name} isn't stuck`);
    if (jam.queued) return fail(`${train.name} is waiting behind ${listNames(jam.ring)}: back one of those up`);
    const waiting = jam.ring.filter((t) => t.blockedBy === train.id);
    // The trains queued behind it, nearest first: each held up by the one in front.
    const queue: Train[] = [];
    for (let i = -1; i < queue.length; i++) {
      const front = i < 0 ? train : queue[i]!;
      for (const t of this.trains) if (t.blockedBy === front.id && t.status === "blocked" && !t.railway && !jam.ring.includes(t) && !queue.includes(t)) queue.push(t);
    }
    const tiles = (steps: readonly (RouteStep | Seg)[]) => steps.flatMap((s) => (s === "reverse" ? [] : [s.tile]));
    const { of } = this.sections();
    // Off the way of the trains waiting for it: the track they run along, and every section of
    // single track they will run through, to their stop and on to the next.
    const theirs = new Set(waiting.flatMap((t) => this.sectionsAhead(t).sections));
    const needed = new Set(waiting.flatMap((t) => tiles([...t.path, ...t.route])));
    for (let t = 0; t < of.length; t++) if (theirs.has(of[t]!)) needed.add(t);
    const plans: { train: Train; path: Seg[]; progress: number; route: RouteStep[] }[] = [];
    for (const mover of [train, ...queue]) {
      const turned = reversed(mover);
      const body = trainBody({ ...mover, path: turned.path });
      const standing = new Set(this.trains.filter((t) => t !== mover && t.status !== "away" && !queue.includes(t)).flatMap((t) => tiles(t.path)));
      // A train standing at the end of a tile still holds the one just behind its tail, so that must be clear too.
      const route = findClearing(this, body, (tile) => needed.has(tile), body.length + 1, false, (tile) => standing.has(tile));
      if (!route) {
        const by = mover === train ? listNames(waiting) : `${train.name} back`;
        return fail(`${mover.name} has nowhere to back up to that would let ${by} by: a passing loop or a siding behind it would`);
      }
      plans.push({ train: mover, ...turned, route });
      // The one behind must make room for this one's way back: off the sections of single track it
      // runs back into, too, or it would turn and meet it there.
      const back = new Set(tiles([...turned.path, ...route]));
      const into = new Set([...back].map((t) => of[t]!).filter((s) => s >= 0));
      for (const tile of back) needed.add(tile);
      for (let t = 0; t < of.length; t++) if (into.has(of[t]!)) needed.add(t);
    }
    for (const plan of plans) {
      plan.train.path = plan.path;
      plan.train.progress = plan.progress;
      plan.train.route = plan.route;
      plan.train.status = "running";
      plan.train.blockedBy = null;
      this.heldSince.delete(plan.train.id);
    }
    this.version++;
    return ok(undefined);
  }

  /**
   * Another of the player's trains that runs over the same line as this one, all of one inside the
   * other's, with nowhere along it for the two to pass: no passing loop or other ring of track.
   * Such trains end up stuck nose to nose, or each waiting at a platform for the other.
   */
  noPassingWith(train: Train): Train | undefined {
    if (train.railway) return undefined;
    const mine = this.lineTiles(train);
    if (mine.size === 0) return undefined;
    let ring: Set<number> | null = null;
    for (const other of this.trains) {
      if (other === train || other.railway) continue;
      const theirs = this.lineTiles(other);
      if (theirs.size === 0) continue;
      const [inner, outer] = mine.size <= theirs.size ? [mine, theirs] : [theirs, mine];
      if (![...inner].every((t) => outer.has(t))) continue;
      ring ??= this.ringTiles();
      if ([...inner].some((t) => ring!.has(t))) continue;
      return other;
    }
    return undefined;
  }

  /** Tiles a train's timetable takes it over: the shortest way along the track between each stop and the next. */
  private lineTiles(train: Train): Set<number> {
    const tiles = new Set<number>();
    const stations = train.stops.map((s) => this.stations.get(s.stationId)).filter((s): s is Station => s !== undefined);
    if (new Set(stations).size < 2) return tiles;
    for (const [i, from] of stations.entries()) {
      const to = stations[(i + 1) % stations.length]!;
      if (to !== from) for (const t of this.trackPath(from.tiles, to.tiles)) tiles.add(t);
    }
    return tiles;
  }

  /** Tiles that track joins `tile` to: your own track, and the main line only where it is crossed. */
  private trackLinks(tile: number): number[] {
    const usable = (t: number) => this.track[t] !== 0 && (!this.mainLine.has(t) || this.track[t] === 0b1111);
    const out: number[] = [];
    for (const d of edgesOf(this.track[tile]!)) {
      const n = this.neighbor(tile, d);
      if (n >= 0 && usable(n) && (this.track[n]! & bit(opposite(d))) !== 0) out.push(n);
    }
    return out;
  }

  /** The shortest run of tiles along the track from any of `from` to any of `to`; empty if they don't join up. */
  private trackPath(from: readonly number[], to: readonly number[]): number[] {
    const goal = new Set(to);
    const prev = new Map<number, number>(from.map((t) => [t, -1]));
    const queue = [...from];
    for (let i = 0; i < queue.length; i++) {
      const t = queue[i]!;
      if (goal.has(t)) {
        const path: number[] = [];
        for (let c = t; c >= 0; c = prev.get(c)!) path.push(c);
        return path;
      }
      for (const n of this.trackLinks(t)) {
        if (prev.has(n)) continue;
        prev.set(n, t);
        queue.push(n);
      }
    }
    return [];
  }

  /** Tiles of track on a ring, such as a passing loop: where two trains can get past each other. */
  private ringTiles(): Set<number> {
    const ring = new Set<number>();
    const found = new Int32Array(this.track.length).fill(-1);
    const low = new Int32Array(this.track.length);
    let clock = 0;
    for (let root = 0; root < this.track.length; root++) {
      if (this.track[root] === 0 || found[root]! >= 0 || (this.mainLine.has(root) && this.track[root] !== 0b1111)) continue;
      // Depth-first, without recursion: a link to a tile that is not a bridge lies on a ring.
      found[root] = low[root] = clock++;
      const stack = [{ tile: root, parent: -1, next: 0, links: this.trackLinks(root) }];
      while (stack.length > 0) {
        const top = stack[stack.length - 1]!;
        if (top.next < top.links.length) {
          const n = top.links[top.next++]!;
          if (n === top.parent) continue;
          if (found[n]! < 0) {
            found[n] = low[n] = clock++;
            stack.push({ tile: n, parent: top.tile, next: 0, links: this.trackLinks(n) });
          } else {
            low[top.tile] = Math.min(low[top.tile]!, found[n]!);
          }
          continue;
        }
        stack.pop();
        const up = stack[stack.length - 1];
        if (!up) continue;
        low[up.tile] = Math.min(low[up.tile]!, low[top.tile]!);
        if (low[top.tile]! <= found[up.tile]!) {
          ring.add(up.tile);
          ring.add(top.tile);
        }
      }
    }
    return ring;
  }

  /**
   * Buys another train like this one, with the same timetable or, with `opposite`, the same one run
   * the other way from its far end, so the two meet along the line (at a passing loop). It is placed
   * at the first of the timetable's stops, in that order, with a free platform no train is on its way to.
   */
  copyTrain(trainId: number, opposite = false): Result<Train> {
    const source = this.trains.find((t) => t.id === trainId);
    if (!source) return fail("No such train");
    if (source.railway) return fail(`${source.name} belongs to the railway`);
    if (source.stops.length < 2) return fail(`${source.name} has no timetable to copy`);
    let stops = source.stops.map((s) => ({ ...s, departures: [...s.departures] }));
    if (opposite) {
      // From the far end: halfway round the timetable, heading back the way the original came.
      const far = Math.floor(stops.length / 2);
      stops = World.reversedStops([...stops.slice(far), ...stops.slice(0, far)]);
    }
    let reason = "No platform on its timetable is free to start a train from";
    for (let i = 0; i < stops.length; i++) {
      const station = this.stations.get(stops[i]!.stationId);
      if (!station || station.kind !== source.kind) continue;
      const why = this.checkTrain(station.id, source.cars, source.kind, source.model);
      if (why) {
        reason = why;
        continue;
      }
      // Put down in the way of a train on its way there, the two would be stuck nose to nose.
      const due = this.trains.find((t) => t.stops[t.stopIndex]?.stationId === station.id && (t.status === "running" || t.status === "blocked"));
      if (due) {
        reason = `${due.name} is on its way to ${station.name}`;
        continue;
      }
      const train = unwrapResult(this.addTrain(station.id, source.cars, source.kind, source.model));
      const timetable = this.setTimetable(train.id, [...stops.slice(i), ...stops.slice(0, i)]);
      if (!timetable.ok) return timetable;
      return ok(train);
    }
    return fail(reason);
  }

  /**
   * Replaces a train's timetable. A train keeps heading for (or standing at) the stop it was at if
   * the new timetable still calls there, else it heads for the first stop.
   */
  setTimetable(trainId: number, stops: readonly StopInput[]): Result {
    const train = this.trains.find((t) => t.id === trainId);
    if (!train) return fail("No such train");
    if (train.railway) return fail(`${train.name} belongs to the railway; its timetable cannot be changed`);
    for (const stop of stops) {
      const station = this.stations.get(stop.stationId);
      if (station && this.onMainLine(station)) return fail(`${station.name} ${MAIN_LINE_STOP}`);
    }
    return this.applyTimetable(train, stops);
  }

  /** Whether a station stands on the main line: the railway's depot and the exits at its ends. */
  onMainLine(station: Station): boolean {
    return station.tiles.some((t) => this.mainLine.has(t));
  }

  private applyTimetable(train: Train, stops: readonly StopInput[], plan = true): Result {
    for (const stop of stops) {
      const station = this.stations.get(stop.stationId);
      if (!station) return fail("Timetable names a station that no longer exists");
      if (station.kind !== "exit" && station.kind !== train.kind) {
        return fail(
          train.kind === "freight"
            ? `Freight trains stop only at freight stations; ${station.name} is a passenger station`
            : `Passenger trains stop only at passenger stations; ${station.name} is a freight station`,
        );
      }
      if (!Number.isFinite(stop.dwell) || stop.dwell < 0) return fail("Dwell time must be zero or more minutes");
      if (stop.departures.some((d) => !Number.isInteger(d) || d < 0 || d >= MINUTES_PER_DAY)) {
        return fail("Departure times must be within the day");
      }
      const freight = stop.freight ?? "none";
      if (train.kind !== "freight" && freight !== "none") return fail("Only freight trains carry materials");
      if (station.exit !== null && freight !== "none") {
        return fail(`Trains fill up off the map at ${station.name}; it takes no Load or Unload`);
      }
    }
    // An edit doesn't turn a train back mid-run: after adding a stop or changing a dwell it carries on
    // where it was going, so a run under way (to another town, say) still counts for the goal.
    // A train standing idle isn't going anywhere yet, so a new timetable starts from its first stop.
    const heading = train.status === "idle" ? undefined : train.stops[train.stopIndex]?.stationId;
    train.stops = stops.map((s) => ({
      stationId: s.stationId,
      dwell: s.dwell,
      departures: [...new Set(s.departures)].sort((a, b) => a - b),
      freight: s.freight ?? "none",
    }));
    const kept = train.stops[train.stopIndex]?.stationId === heading ? train.stopIndex : train.stops.findIndex((s) => s.stationId === heading);
    train.stopIndex = Math.max(0, kept);
    // A train off the map picks its route when it comes back.
    if (plan && train.status !== "away") planRoute(this, train);
    this.version++;
    return ok(undefined);
  }

  // ---- goal and exits ----

  /**
   * Berthing at an exit sends the train off the map. Otherwise this is about the goal: a town is
   * connected once a train runs between it and a different town, so arriving at a town's station
   * having last called at another town connects both.
   */
  onArrive(train: Train, stationId: number): void {
    const station = this.stations.get(stationId);
    if (station?.exit != null) {
      train.status = "away";
      train.departAt = this.time + OFF_MAP_MINUTES;
      return;
    }
    recordRun(this, train, station);
    // The railway's train is not the player's, so its runs connect nothing.
    const townId = train.railway ? null : (station?.townId ?? null);
    if (townId === null) return;
    const from = train.lastTownId;
    train.lastTownId = townId;
    if (from === null || from === townId) return;
    this.markConnected(from);
    this.markConnected(townId);
  }

  private markConnected(townId: number): void {
    const goal = this.goal;
    if (!goal || goal.status !== "playing" || goal.steel || goal.quota || goal.connected.includes(townId)) return;
    goal.connected = [...goal.connected, townId].sort((a, b) => a - b);
    if (goal.connected.length === this.towns.length) this.winGoal();
    this.version++;
  }

  /** The goal is won: from now the rest of the year has targets of its own. */
  private winGoal(): void {
    const goal = this.goal!;
    goal.status = "won";
    goal.endedAt = this.time;
    this.setYearTargets();
  }

  /** Counts steel the works have made into their yards towards a mission's goal, and wins it once there is enough. */
  private countSteel(tonnes: number): void {
    const steel = this.goal?.steel;
    if (!steel || this.goal!.status !== "playing" || tonnes <= 0) return;
    steel.made += tonnes;
    if (steel.made >= steel.target) this.winGoal();
    this.version++;
  }

  /** Counts riders carried, materials delivered or riders boarding promptly towards a counted goal of that kind, and wins it once there are enough. */
  private countQuota(kind: QuotaKind, amount: number): void {
    const quota = this.goal?.quota;
    if (!quota || quota.kind !== kind || this.goal!.status !== "playing" || amount <= 0) return;
    quota.done += amount;
    if (quota.done >= quota.target) this.winGoal();
    this.version++;
  }

  /** Game time at which the goal is lost if not yet met. */
  get deadline(): number | null {
    return this.goal ? this.goal.deadlineDay * MINUTES_PER_DAY : null;
  }

  /** Advances the simulation by `dt` game minutes. */
  step(dt: number): void {
    // A run waits for its card to be picked: time stands still.
    if (this.run?.offer) return;
    const before = this.time;
    this.time += dt;
    for (let hour = Math.floor(before / 60) + 1; hour <= Math.floor(this.time / 60); hour++) {
      this.produce();
      this.closeHour(hour * 60);
      if ((hour * 60) % MINUTES_PER_DAY === 0) this.closeDay(hour * 60);
      this.populationHours.push({ hour, population: Object.fromEntries(this.towns.map((t) => [t.id, this.population(t)])) });
      if (this.populationHours.length > POPULATION_HOURS) this.populationHours.splice(0, this.populationHours.length - POPULATION_HOURS);
    }
    for (let q = Math.floor(before / BUILD_INTERVAL) + 1; q <= Math.floor(this.time / BUILD_INTERVAL); q++) {
      this.growTowns(q);
      this.holdCatchments();
    }
    this.bringBackTrains();
    // Before trains move, so a train that arrived last step works its stop even if it leaves this step.
    this.giveUp();
    this.handleFreight();
    this.handlePassengers();
    this.transferFromDepots();
    for (const train of this.trains) {
      if (train.brokenUntil !== null) {
        if (this.time < train.brokenUntil) continue;
        train.brokenUntil = null;
        this.version++;
      }
      const stopIndex = train.stopIndex;
      stepTrain(this, train, dt);
      if (train.stopIndex !== stopIndex) this.recordDeparture(train, stopIndex);
      if (train.status !== "blocked") this.heldSince.delete(train.id);
      else if (!this.heldSince.has(train.id)) this.heldSince.set(train.id, this.time);
      // In the section it was let into, it holds it by being there: the claim is used up.
      const section = this.sections().of[train.path[0]!.tile]!;
      if (section >= 0) this.sectionClaims.get(section)?.delete(train.id);
    }
    for (const train of this.rivalTrains) stepTrain(rivalView(this), train, dt);
    const goal = this.goal;
    if (goal?.status === "playing" && this.time >= this.deadline!) {
      goal.status = "lost";
      goal.endedAt = this.time;
      this.endRun("lost", "goal");
      this.version++;
    }
  }

  // ---- passengers ----

  /** Storeys in all a town's buildings. */
  storeys(town: Town): number {
    return town.buildings.reduce((sum, t) => sum + this.buildingLevel[t]!, 0);
  }

  /** Room for people in a town: so many to each storey of its homes. */
  capacity(town: Town): number {
    let storeys = 0;
    for (const t of town.buildings) if (this.buildingUse[t] === 0) storeys += this.buildingLevel[t]!;
    return storeys * PEOPLE_PER_STOREY;
  }

  /** People living in a town (see Town.residents). */
  population(town: Town): number {
    return town.residents;
  }

  /**
   * Jobs in a town: so many to each storey of its shops and workplaces, plus those at the player's
   * businesses in it and at each open factory it is the nearest town to.
   */
  jobs(town: Town): number {
    let storeys = 0;
    for (const t of town.buildings) if (this.buildingUse[t] !== 0) storeys += this.buildingLevel[t]!;
    let jobs = storeys * JOBS_PER_STOREY;
    for (const b of this.businesses) if (b.townId === town.id) jobs += BUSINESSES[b.kind].jobs;
    for (const f of this.factories) if (!f.closed && this.nearestTown(f.x + 1, f.y + 1) === town) jobs += FACTORY_JOBS;
    return jobs;
  }

  /** The town whose centre is nearest (x, y), the lowest id on a tie. */
  nearestTown(x: number, y: number): Town | undefined {
    let best: { town: Town; dist: number } | undefined;
    for (const town of this.towns) {
      const dist = Math.hypot(x - town.x, y - town.y);
      if (!best || dist < best.dist) best = { town, dist };
    }
    return best?.town;
  }

  /** People in a town who work, in town or by train. */
  workers(town: Town): number {
    return Math.floor(town.residents * WORKER_SHARE);
  }

  /**
   * Each day's commuters: workers from towns short of jobs ride to the towns their riders can reach
   * that have jobs to spare and a way back, shared by open jobs over distance (a change of train
   * counting for TRANSFER_APPEAL), and capped so no town takes in more than its open jobs.
   */
  commutes(routes = this.routes()): Commute[] {
    const byId = new Map(this.towns.map((t) => [t.id, t]));
    const open = new Map<number, number>();
    const spare = new Map<number, number>();
    for (const town of this.towns) {
      const workers = this.workers(town);
      const jobs = this.jobs(town);
      const local = Math.min(workers, jobs);
      spare.set(town.id, workers - local);
      open.set(town.id, jobs - local);
    }
    const flows: Array<{ from: number; to: number; via: number | null; back: number | null; demand: number }> = [];
    const demandAt = new Map<number, number>();
    for (const a of this.towns) {
      const left = spare.get(a.id)!;
      const reach = routes.get(a.id);
      if (left <= 0 || !reach) continue;
      const ways: Array<{ to: number; via: number | null; back: number | null; w: number }> = [];
      for (const [bId, via] of reach) {
        const b = byId.get(bId);
        const jobs = open.get(bId) ?? 0;
        const back = routes.get(bId)?.get(a.id);
        if (!b || jobs <= 0 || back === undefined) continue;
        ways.push({ to: bId, via, back, w: ((via === null ? 1 : TRANSFER_APPEAL) * jobs) / Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)) });
      }
      const total = ways.reduce((sum, w) => sum + w.w, 0);
      for (const { to, via, back, w } of ways) {
        const demand = (left * w) / total;
        flows.push({ from: a.id, to, via, back, demand });
        demandAt.set(to, (demandAt.get(to) ?? 0) + demand);
      }
    }
    const out: Commute[] = [];
    for (const { from, to, via, back, demand } of flows) {
      const count = Math.floor(demand * Math.min(1, open.get(to)! / demandAt.get(to)!));
      if (count > 0) out.push({ from, to, via, back, count });
    }
    return out;
  }

  /** Share of a town's workers with a job, in town or by train: 1 for a town with no workers. */
  employment(town: Town, commutes: readonly Commute[]): number {
    const workers = this.workers(town);
    if (workers === 0) return 1;
    let working = Math.min(workers, this.jobs(town));
    for (const c of commutes) if (c.from === town.id) working += c.count;
    return working / workers;
  }

  /** Share of its homes a town is heading toward filling, by its service, how many towns its riders can reach, and work within reach. */
  occupancyGoal(town: Town, routes = this.routes(), commutes = this.commutes(routes)): number {
    return occupancyTarget(town.rating, routes.get(town.id)?.size ?? 0, this.employment(town, commutes));
  }

  private passengerStations(town: Town): Station[] {
    return [...this.stations.values()].filter((s) => s.kind === "passenger" && s.townId === town.id);
  }

  /** Riders waiting at a station. */
  waitingAt(station: Station): number {
    return station.waiting.reduce((sum, g) => sum + g.count, 0);
  }

  /** Riders aboard a train, and how many it seats. */
  ridersAboard(train: Train): number {
    return train.passengers.reduce((sum, g) => sum + g.count, 0);
  }

  seats(train: Train): number {
    return train.kind === "passenger" ? train.cars * MODELS[train.model].perCar : 0;
  }

  /**
   * New riders at each town's passenger stations for the hour just gone: commuters setting out to
   * work in the morning and home in the evening (see `commutes`), and others all day, fewer at night.
   * Those others are bound for the towns the player's passenger trains link this town to, shared by
   * size over distance (see `destinations`); with none linked yet they take any train to another
   * town. Riders are shared between the town's stations; the overflow goes home at once.
   */
  private newRiders(at: number, routes: Map<number, Map<number, number | null>>, commutes: readonly Commute[]): void {
    const minute = minuteOfDay(at - 1);
    const factor = leisureFactor(minute);
    const hour = Math.floor(minute / 60);
    const stationsOf = new Map(this.towns.map((t) => [t.id, this.passengerStations(t)]));
    for (const town of this.towns) {
      const stations = stationsOf.get(town.id)!;
      if (stations.length === 0) continue;
      const riders = Math.ceil(travellers(this.population(town)) * RIDERS_PER_PERSON_HOUR * factor * townRiderFactor(this, town.id) * this.mods().riders);
      for (const [to, via, count] of this.destinations(town, routes.get(town.id), riders)) {
        // The rival railroad takes its share of the riders between its two towns.
        const take = rivalTake(this, town.id, to, count);
        this.queueRiders(town, stations, at, to, via, count - take);
      }
    }
    const byId = new Map(this.towns.map((t) => [t.id, t]));
    for (const c of commutes) {
      const out = commuteRiders(c.count, hour, COMMUTE_OUT);
      if (out > 0 && stationsOf.get(c.from)!.length > 0) this.queueRiders(byId.get(c.from)!, stationsOf.get(c.from)!, at, c.to, c.via, out);
      const home = commuteRiders(c.count, hour, COMMUTE_BACK);
      if (home > 0 && stationsOf.get(c.to)!.length > 0) this.queueRiders(byId.get(c.to)!, stationsOf.get(c.to)!, at, c.from, c.back, home);
    }
  }

  /** Shares `count` riders from `town` bound for `to` (changing at `via`) between its `stations`; those with no room go home. */
  private queueRiders(town: Town, stations: Station[], at: number, to: number | null, via: number | null, count: number): void {
    let left = count;
    for (const [i, station] of stations.entries()) {
      const share = Math.ceil(left / (stations.length - i));
      left -= share;
      const room = Math.max(0, this.waitingRoom(station) - this.waitingAt(station));
      const staying = Math.min(share, room);
      if (staying > 0) station.waiting.push({ count: staying, since: at, to, via });
      town.lost += share - staying;
      town.lostToday += share - staying;
      if (share - staying > 0) this.moment({ kind: "lost", stationId: station.id, riders: share - staying, full: true });
    }
  }

  /** For each town, the other towns one of the player's passenger trains calls at as well as at it. */
  links(): Map<number, Set<number>> {
    const links = new Map<number, Set<number>>();
    for (const train of this.trains) {
      if (train.kind !== "passenger" || train.railway) continue;
      const towns = new Set<number>();
      for (const stop of train.stops) {
        const town = this.stations.get(stop.stationId)?.townId;
        if (town != null) towns.add(town);
      }
      for (const a of towns) {
        for (const b of towns) {
          if (a === b) continue;
          let set = links.get(a);
          if (!set) links.set(a, (set = new Set()));
          set.add(b);
        }
      }
    }
    return links;
  }

  /**
   * For each town, the towns its riders can reach: straight there on one of the player's passenger
   * trains (via null), or else with one change of train at a station two such trains both call at
   * (via that station), the nearest such change where there are several.
   */
  routes(): Map<number, Map<number, number | null>> {
    const links = this.links();
    const routes = new Map<number, Map<number, number | null>>();
    for (const [a, set] of links) routes.set(a, new Map([...set].map((b) => [b, null])));
    const trains = this.trains.filter((t) => t.kind === "passenger" && !t.railway);
    const townsOf = new Map(trains.map((t) => [t.id, new Set(t.stops.map((s) => this.stations.get(s.stationId)?.townId).filter((id): id is number => id != null))]));
    const byId = new Map(this.towns.map((t) => [t.id, t]));
    const far = (a: number, b: number) => {
      const [p, q] = [byId.get(a)!, byId.get(b)!];
      return Math.hypot(p.x - q.x, p.y - q.y);
    };
    const best = new Map<string, number>();
    for (const town of this.towns) {
      const hub = town.id;
      // Each train's station in this town: where its riders get off to change, or get on.
      const at = new Map<Train, number>();
      for (const t of trains) {
        const stop = t.stops.find((s) => {
          const st = this.stations.get(s.stationId);
          return st?.kind === "passenger" && st.townId === hub;
        });
        if (stop) at.set(t, stop.stationId);
      }
      for (const [first, x] of at) {
        for (const [second, y] of at) {
          if (first === second) continue;
          // A walk across town to another station counts as a little further than changing on the spot.
          const walk = x === y ? 0 : TRANSFER_WALK;
          for (const a of townsOf.get(first.id)!) {
            if (a === hub) continue;
            for (const b of townsOf.get(second.id)!) {
              if (b === hub || b === a || links.get(a)?.has(b)) continue;
              const cost = far(a, hub) + far(hub, b) + walk;
              const key = `${a}:${b}`;
              if ((best.get(key) ?? Infinity) <= cost) continue;
              best.set(key, cost);
              let map = routes.get(a);
              if (!map) routes.set(a, (map = new Map()));
              map.set(b, x);
            }
          }
        }
      }
    }
    return routes;
  }

  /**
   * Where `riders` from `town` are bound, and where they change trains: shared between the towns
   * they can reach by population over distance (a gravity model), a journey with a change counting
   * for TRANSFER_APPEAL of a straight one, by largest remainder so the shares add up. With no town
   * reachable they are all bound for any town (null).
   */
  destinations(town: Town, reach: ReadonlyMap<number, number | null> | undefined, riders: number): Array<[number | null, number | null, number]> {
    const ways = [...(reach ?? [])].map(([id, via]) => ({ t: this.towns.find((t) => t.id === id)!, via })).filter((w) => w.t);
    const towns = ways.map((w) => w.t);
    if (riders <= 0) return [];
    if (towns.length === 0) return [[null, null, riders]];
    const weights = ways.map(
      ({ t, via }) => ((via === null ? 1 : TRANSFER_APPEAL) * Math.max(1, this.population(t))) / Math.max(1, Math.hypot(t.x - town.x, t.y - town.y)),
    );
    const total = weights.reduce((a, b) => a + b, 0);
    const exact = weights.map((w) => (riders * w) / total);
    const shares = exact.map(Math.floor);
    let left = riders - shares.reduce((a, b) => a + b, 0);
    const byRemainder = exact.map((e, i) => [e - Math.floor(e), i] as const).sort((p, q) => q[0] - p[0] || p[1] - q[1]);
    for (const [, i] of byRemainder) {
      if (left-- <= 0) break;
      shares[i]!++;
    }
    return ways.map((w, i) => [w.t.id, w.via, shares[i]!] as [number, number | null, number]).filter(([, , n]) => n > 0);
  }

  /**
   * The towns a train calls at after stop `index` of its timetable, in order, until it comes back to
   * town `here`: where riders boarding there could be taken.
   */
  townsAhead(train: Train, index: number, here: number): Set<number> {
    const ahead = new Set<number>();
    const n = train.stops.length;
    for (let k = 1; k < n; k++) {
      const town = this.stations.get(train.stops[(index + k) % n]!.stationId)?.townId;
      if (town === here) break;
      if (town != null) ahead.add(town);
    }
    return ahead;
  }

  /**
   * Where riders changing trains at `station` wait for a train to town `to`: there, if a train from
   * there goes on to it; else another passenger station in the same town that one does go from; else
   * there after all, to wait in vain.
   */
  changeStation(station: Station, to: number): Station {
    const here = station.townId;
    if (here === null) return station;
    const goesOn = (s: Station) =>
      this.trains.some(
        (t) => t.kind === "passenger" && !t.railway && t.stops.some((stop, i) => stop.stationId === s.id && this.townsAhead(t, i, here).has(to)),
      );
    if (goesOn(station)) return station;
    for (const other of this.stations.values()) {
      if (other !== station && other.kind === "passenger" && other.townId === here && goesOn(other)) return other;
    }
    return station;
  }

  /** The stations a train calls at after stop `index`, until it comes back to town `here`. */
  stationsAhead(train: Train, index: number, here: number): Set<number> {
    const ahead = new Set<number>();
    const n = train.stops.length;
    for (let k = 1; k < n; k++) {
      const id = train.stops[(index + k) % n]!.stationId;
      if (this.stations.get(id)?.townId === here) break;
      ahead.add(id);
    }
    return ahead;
  }

  /** Riders who have waited longer than their station's patience go home, and count against their town. */
  private giveUp(): void {
    for (const station of this.stations.values()) {
      let riders = 0;
      while (station.waiting.length > 0 && this.time - station.waiting[0]!.since > this.patience(station)) {
        const group = station.waiting.shift()!;
        riders += group.count;
        const town = this.towns.find((t) => t.id === station.townId);
        if (town) {
          town.lost += group.count;
          town.lostToday += group.count;
        }
      }
      if (riders > 0 && station.townId !== null) this.moment({ kind: "lost", stationId: station.id, riders });
    }
  }

  /**
   * Passenger trains standing at a stop let off the riders bound for this town, who pay their fares,
   * then take on the longest-waiting riders as far as seats allow, if the train goes on to another town.
   */
  private handlePassengers(): void {
    const fares = this.mods().fares;
    for (const train of this.trains) {
      if (train.kind !== "passenger" || train.status !== "dwelling") continue;
      const stop = train.stops[train.stopIndex];
      const station = stop ? this.stations.get(stop.stationId) : undefined;
      if (!station || station.townId === null) continue;
      const here = station.townId;
      // Riders bound for this town get off; so do riders bound for any town, from older saves, once it isn't theirs.
      // Riders changing trains get off at their change, or here if this train no longer calls there.
      const calls = new Set(train.stops.map((s) => s.stationId));
      const changes = (g: RiderGroup) => g.via !== null && (g.via === station.id || !calls.has(g.via));
      const alights = (g: RiderGroup) =>
        changes(g) || (g.via === null && (g.to === null ? this.stations.get(g.from)?.townId !== here : g.to === here));
      let earned = 0;
      let stayed = 0;
      for (const group of train.passengers.filter(alights)) {
        const from = this.stations.get(group.from);
        const distance = from ? this.stationDistance(from, station) : 0;
        const day = train.stats.today;
        const paid = this.earn("fares", group.count * Math.round(fare(distance) * fares));
        day.earned += paid;
        earned += paid;
        day.riders += group.count;
        tally(day, station.id).off += group.count;
        if (changes(group) && group.to !== here) {
          // On to the next train: they wait here, or walk to the station in town it goes from, bound for
          // the same town, and pay again for that leg.
          const next = group.to === null ? station : this.changeStation(station, group.to);
          next.waiting.push({ count: group.count, since: this.time, to: group.to, via: null });
          continue;
        }
        station.arrived.riders += group.count;
        station.arrived.riderTiles += group.count * distance;
        stayed += group.count;
        if (!train.railway) this.countQuota("riders", group.count);
      }
      train.passengers = train.passengers.filter((g) => !alights(g));
      if (earned > 0) {
        this.moment({ kind: "earned", stationId: station.id, trainId: train.id, amount: earned, freight: false, first: this.takings() === earned, hard: hardTimes(this) });
        this.checkPaidOff(train, station);
      }
      // Off before on, for the map: the riders who stay in this town step down before others board.
      if (stayed > 0) this.moment({ kind: "alighted", stationId: station.id, trainId: train.id, riders: stayed });
      const takes = this.boards(train, train.stopIndex, here);
      const boardedBefore = train.stats.today.boarded;
      let free = this.seats(train) - this.ridersAboard(train);
      const town = this.towns.find((t) => t.id === here)!;
      for (const group of station.waiting) {
        if (free <= 0) break;
        if (!takes(group)) continue;
        const boarding = Math.min(free, group.count);
        group.count -= boarding;
        free -= boarding;
        const aboard = train.passengers.find((g) => g.from === station.id && g.to === group.to && g.via === group.via);
        if (aboard) aboard.count += boarding;
        else train.passengers.push({ count: boarding, from: station.id, to: group.to, via: group.via });
        town.served += boarding;
        town.servedToday += boarding;
        town.waited += boarding * (this.time - group.since);
        if (!train.railway && this.time - group.since <= PROMPT_WAIT) this.countQuota("prompt", boarding);
        train.stats.today.boarded += boarding;
        train.stats.today.waited += boarding * (this.time - group.since);
        tally(train.stats.today, station.id).on += boarding;
      }
      station.waiting = station.waiting.filter((g) => g.count > 0);
      const boarded = train.stats.today.boarded - boardedBefore;
      if (boarded > 0) this.moment({ kind: "boarded", stationId: station.id, riders: boarded });
    }
  }

  /**
   * Which waiting riders a train standing at stop `index`, in town `here`, can take: those bound for
   * a town ahead of it, or changing trains at a station ahead of it.
   */
  private boards(train: Train, index: number, here: number): (group: WaitingGroup) => boolean {
    const ahead = this.townsAhead(train, index, here);
    const stationsAhead = this.stationsAhead(train, index, here);
    const goesOn = train.stops.some((s) => {
      const other = this.stations.get(s.stationId)?.townId;
      return other != null && other !== here;
    });
    return (group) => (group.via !== null ? stationsAhead.has(group.via) : group.to === null ? goesOn : ahead.has(group.to));
  }

  /**
   * A train has just left stop `from` of its timetable: how full it left (a freight train: only
   * from a Load stop), who it had to leave
   * behind for want of seats, and a trip when it starts its timetable over.
   */
  private recordDeparture(train: Train, from: number): void {
    const day = train.stats.today;
    const passenger = train.kind === "passenger";
    day.departures++;
    // A freight train's fullness counts where it loads; leaving its drops empty is the point.
    if (passenger || train.stops[from]?.freight === "load") {
      day.seatsFilled += passenger ? this.ridersAboard(train) : train.cargo;
      day.seatsRun += passenger ? this.seats(train) : cargoCapacity(train, this.freightCarFactor());
    }
    const station = this.stations.get(train.stops[from]?.stationId ?? -1);
    if (passenger && station && station.townId !== null && this.ridersAboard(train) >= this.seats(train)) {
      // Only riders it could have taken were left behind by it; riders bound elsewhere wait for another train.
      const takes = this.boards(train, from, station.townId);
      day.leftBehind += station.waiting.reduce((sum, g) => sum + (takes(g) ? g.count : 0), 0);
    }
    if (train.stopIndex === 0) day.trips++;
  }

  /** Straight-line distance in tiles between the middles of two stations' platforms. */
  private stationDistance(a: Station, b: Station): number {
    const mid = (s: Station) => s.tiles[Math.floor(s.tiles.length / 2)]!;
    const [pa, pb] = [mid(a), mid(b)];
    return Math.hypot((pa % this.width) - (pb % this.width), Math.floor(pa / this.width) - Math.floor(pb / this.width));
  }

  // ---- the hourly and daily close ----

  /** On the hour: new riders, running costs, and each town's service rating moves and may shrink it. */
  private closeHour(at: number): void {
    // Towns grow every quarter hour; a square that has reached a station of yours a train calls at serves it from the hour.
    this.adoptStations(true);
    // A town first seen this year counts its growth from now.
    for (const town of this.towns) this.yearStartPopulation[town.id] ??= this.population(town);
    for (const train of this.trains) {
      if (train.railway || train.status === "idle") continue;
      const age = ageYears(train.builtAt, at);
      // Breakdowns happen on the move: the train stands where it is until repaired.
      const moving = train.status === "running" || train.status === "blocked";
      if (moving && train.brokenUntil === null && roll(train.id, Math.round(at / 60)) < breakdownChance(age) * this.breakdownFactor()) {
        train.brokenUntil = at + BREAKDOWN_MINUTES;
        train.stats.today.breakdowns++;
        if (this.money !== null) {
          const repair = Math.round(this.trainPrice(train.cars, train.model) * REPAIR_SHARE);
          this.charge("running", repair);
          train.stats.today.running += repair;
        }
        this.version++;
      }
      if (this.money === null) continue;
      // For the hour just gone, at its prices.
      const cost = this.trainRunning(train, priceLevel(this.calendarYear(at - 1)));
      this.charge("running", cost);
      train.stats.today.running += cost;
    }
    settleRequests(this, at);
    const routes = this.routes();
    for (const town of this.towns) {
      const service = serviceOf(town.rating);
      const served = this.passengerStations(town).length > 0;
      if (!served) {
        town.rating = null;
      } else {
        if (town.rating === null) town.rating = RATING_START;
        const riders = town.served + town.lost;
        if (riders > 0) {
          const meanWait = town.served > 0 ? town.waited / town.served : PATIENCE;
          const score = (town.served / riders) * (1 - 0.5 * Math.min(1, meanWait / PATIENCE));
          town.rating += RATING_SMOOTHING * (score - town.rating);
        }
      }
      town.served = 0;
      town.waited = 0;
      town.lost = 0;
      // Views show each town's service; a change of level is worth redrawing for.
      if (serviceOf(town.rating) !== service) this.version++;
      if (town.rating !== null && town.rating < RATING_SHRINK) {
        town.poorSince ??= at;
        if (at - town.poorSince >= SHRINK_AFTER && (at - town.poorSince - SHRINK_AFTER) % SHRINK_EVERY === 0) this.shrinkTown(town);
      } else {
        town.poorSince = null;
      }
    }
    const commutes = this.commutes(routes);
    for (const town of this.towns) town.residents = residentStep(town.residents, this.capacity(town), this.occupancyGoal(town, routes, commutes));
    this.payBusinesses();
    this.newRiders(at, routes, commutes);
    endEvents(this, at);
    endBeats(this, at);
  }

  /**
   * The upkeep the next midnight charges for the player's track as it stands (bridges, tunnels and
   * the marsh extra included), stations with their upgrades, and land: list dollars by kind, to be
   * multiplied by the card modifier and the price level of the year at game time `at`.
   */
  upkeepDue(at = this.time): { track: number; stations: number; land: number; modifier: number; level: number } {
    let trackTiles = 0;
    let bridgeTiles = 0;
    let ironBridgeTiles = 0;
    let tunnelTiles = 0;
    let marshTiles = 0;
    for (let t = 0; t < this.track.length; t++) {
      if (this.track[t] === 0 || this.mainLine.has(t)) continue;
      if (this.terrain[t] === "water") {
        if (this.ironRails.has(t)) ironBridgeTiles++;
        else bridgeTiles++;
      } else if (this.terrain[t] === "mountain") tunnelTiles++;
      else trackTiles++;
      if (this.terrain[t] === "marsh") marshTiles++;
    }
    // Each station's upkeep, and the extra for its upgrade.
    const stations = [...this.stations.values()]
      .filter((s) => !this.onMainLine(s))
      .reduce((sum, s) => sum + UPKEEP_PER_STATION + (s.level > 0 ? STATION_UPGRADES[s.level - 1]!.upkeep : 0), 0);
    return {
      track:
        trackTiles * UPKEEP_PER_TRACK_TILE +
        bridgeTiles * UPKEEP_PER_BRIDGE_TILE +
        ironBridgeTiles * UPKEEP_PER_BRIDGE_TILE * IRON_BRIDGE_UPKEEP +
        tunnelTiles * UPKEEP_PER_TUNNEL_TILE +
        marshTiles * UPKEEP_MARSH_EXTRA +
        wornIron(this, at).length * WORN_IRON_EXTRA * UPKEEP_PER_TRACK_TILE,
      stations,
      land: this.plots.length * UPKEEP_PER_PLOT,
      // As things stood at `at`: the midnight closing a panic's last month still charges it as cut back.
      modifier: this.run ? this.mods().upkeep : eraMods(this, at).upkeep,
      level: priceLevel(this.calendarYear(at)),
    };
  }

  /** At midnight: people move between linked towns, upkeep and interest are paid, the day's books close, and a company in the red too long goes bankrupt. */
  private closeDay(at: number): void {
    for (const town of this.towns) {
      town.servedToday = 0;
      town.lostToday = 0;
    }
    this.migrate();
    this.levelFactories();
    const lines: Record<number, number> = {};
    let riders = 0;
    let tonnes = 0;
    for (const train of this.trains) {
      const day = train.stats.today;
      // The charts follow the player's own trains, not the railway's.
      if (!train.railway) {
        lines[train.id] = day.earned - day.running;
        riders += day.riders;
        tonnes += day.delivered;
      }
      train.year.earned += day.earned;
      train.year.running += day.running;
      train.year.riders += day.riders;
      train.carried += day.riders;
      train.year.delivered += day.delivered;
      if (train.life) {
        train.life.earned += day.earned;
        train.life.running += day.running;
      }
      train.stats = { today: emptyTrainDay(), yesterday: day };
    }
    for (const business of this.businesses) {
      business.earnedYesterday = business.earnedToday;
      business.earnedToday = 0;
    }
    for (const station of this.stations.values()) station.fed.today = 0;
    if (this.money !== null) {
      const day = Math.round(at / MINUTES_PER_DAY) + 1;
      const year = this.calendarYear(at);
      // Iron rails taken up are forgotten; worn-out ones are relaid, in steel once steel rails are made.
      for (const t of this.ironRails.keys()) if (this.track[t] === 0) this.ironRails.delete(t);
      const relayKind: RailKind = day >= dayOfDate(this.startYear, STEEL_RAILS_ON_SALE) ? "steel" : "iron";
      let relaid = 0;
      let relayTonnes = 0;
      for (const [t, laid] of this.ironRails) {
        if (this.terrain[t] === "water" || day - laid < IRON_RAIL_LIFE_DAYS) continue;
        relaid++;
        relayTonnes += (RAIL_TONNES * edgesOf(this.track[t]!).length) / 2;
        if (relayKind === "steel") this.ironRails.delete(t);
        else this.ironRails.set(t, day);
      }
      if (relaid > 0) {
        const cost = Math.round(relayTonnes * this.railPrice(relayKind, year) * relayModifier(this));
        this.charge("upkeep", cost);
        this.announce(`Relaid ${relaid} tiles of worn iron rail in ${relayKind}: ${formatDollars(cost)}`, "info");
      }
      // At the prices of the day being closed: December's are last year's.
      const due = this.upkeepDue(at - 1);
      this.charge("upkeep", Math.round((due.track + due.stations + due.land) * due.modifier * due.level));
      this.charge("interest", Math.ceil(this.loan * LOAN_INTEREST_PER_DAY));
    }
    this.history.push({
      day: Math.round(at / MINUTES_PER_DAY),
      money: this.money,
      netWorth: this.netWorth(),
      profit: operatingProfit(this.ledger.today),
      riders,
      tonnes,
      population: Object.fromEntries(this.towns.map((t) => [t.id, this.population(t)])),
      lines,
    });
    if (this.history.length > HISTORY_DAYS) this.history.splice(0, this.history.length - HISTORY_DAYS);
    this.announceHistory(Math.round(at / MINUTES_PER_DAY) + 1);
    const today = Math.round(at / MINUTES_PER_DAY);
    if (this.growthToday.length > 0) {
      this.growth.push({ day: today, changes: this.growthToday });
      this.growthToday = [];
    }
    this.growth = this.growth.filter((g) => g.day > today - HISTORY_DAYS);
    addLedger(this.yearLedger, this.ledger.today);
    this.ledger = { today: emptyLedger(), yesterday: this.ledger.today };
    if (Math.round(at / MINUTES_PER_DAY) % YEAR_DAYS === 0) this.closeYear(at);
    checkMilestones(this, at);
    // The day's event first, so no offer names a factory it closes this midnight.
    rollEvent(this, at);
    offerRequest(this, at);
    rollBeat(this, at);
    rivalTick(this, Math.round(at / MINUTES_PER_DAY) + 1);
    if (this.rival) {
      this.rival.takenYesterday = this.rival.takenToday;
      this.rival.takenToday = {};
    }
    if (this.money === null || this.unlimitedMoney) {
      this.version++;
      return;
    }
    this.redMidnights = this.money < 0 ? this.redMidnights + 1 : 0;
    if (this.redMidnights >= RED_MIDNIGHTS_TO_BANKRUPTCY && this.bankruptAt === null) {
      this.bankruptAt = this.time;
      this.endRun("lost", "bankrupt");
      const goal = this.goal;
      if (goal?.status === "playing") {
        goal.status = "lost";
        goal.bankrupt = true;
        goal.endedAt = this.time;
      }
    }
    this.version++;
  }

  /** The news of the month that begins as game day `day` does: locomotives going on sale, and technology arriving. */
  private announceHistory(day: number): void {
    for (const m of Object.values(MODELS)) {
      if (dayOfDate(this.startYear, m.onSale) === day) this.announce(`The ${m.name} is on sale: ${m.blurb}`, "good");
    }
    for (const t of TECH) if (dayOfDate(this.startYear, t.at) === day) this.announce(t.text, "info");
  }

  /**
   * At midnight, people move from each town to the linked towns more attractive than it (a higher
   * occupancy goal), in proportion to the gap and split across its links: never taking a town below
   * OCCUPANCY_FLOOR of its homes, nor filling another past its homes. The biggest move is announced.
   */
  private migrate(): void {
    const routes = this.routes();
    const commutes = this.commutes(routes);
    const goal = new Map(this.towns.map((t) => [t.id, this.occupancyGoal(t, routes, commutes)]));
    const start = new Map(this.towns.map((t) => [t.id, t.residents]));
    const byId = new Map(this.towns.map((t) => [t.id, t]));
    for (const town of this.towns) {
      town.movedIn = 0;
      town.movedOut = 0;
    }
    const moves: Array<{ from: Town; to: Town; count: number }> = [];
    for (const a of this.towns) {
      const reach = routes.get(a.id);
      if (!reach || reach.size === 0) continue;
      for (const [bId] of reach) {
        const b = byId.get(bId);
        if (!b) continue;
        const pull = goal.get(b.id)! - goal.get(a.id)!;
        if (pull <= MIGRATION_DEADBAND) continue;
        const count = Math.floor((MIGRATION_RATE * start.get(a.id)! * pull) / reach.size);
        if (count > 0) moves.push({ from: a, to: b, count });
      }
    }
    let biggest: { from: Town; to: Town; n: number } | null = null;
    for (const { from, to, count } of moves) {
      const n = Math.min(count, from.residents - Math.round(OCCUPANCY_FLOOR * this.capacity(from)), this.capacity(to) - to.residents);
      if (n <= 0) continue;
      from.residents -= n;
      to.residents += n;
      from.movedOut += n;
      to.movedIn += n;
      if (!biggest || n > biggest.n) biggest = { from, to, n };
    }
    if (biggest && biggest.n >= 10 && biggest.n >= 0.05 * start.get(biggest.from.id)!) {
      this.announce(`${biggest.n} people moved from ${biggest.from.name} to ${biggest.to.name}: better service and links there`, "info");
    }
  }

  /**
   * The midnight that ends December: corporate tax on the year's operating profit, charged to the new
   * day's books, and the year's report; then the year's tallies start again.
   */
  private closeYear(at: number): void {
    const profit = operatingProfit(this.yearLedger);
    const tax = this.money !== null && profit > 0 ? Math.round(profit * this.taxRate()) : 0;
    if (tax > 0) {
      this.money! -= tax;
      this.ledger.today.tax += tax;
    }
    const lines = this.trains
      .filter((t) => !t.railway)
      .map((t) => ({ trainId: t.id, name: t.name, profit: t.year.earned - t.year.running }))
      .sort((a, b) => b.profit - a.profit);
    let grew: YearReport["grew"] = null;
    for (const town of this.towns) {
      const from = this.yearStartPopulation[town.id] ?? this.population(town);
      const to = this.population(town);
      if (to > from && (!grew || to - from > grew.to - grew.from)) grew = { townId: town.id, name: town.name, from, to };
    }
    const businessValue = this.money === null ? null : this.businesses.reduce((sum, b) => sum + this.businessValue(b), 0);
    const plotsValue = this.money === null ? null : this.plots.reduce((sum, p) => sum + this.plotValue(p), 0);
    const year = yearOf(at - 1);
    const targets = this.yearTargets?.year === year ? this.targetProgress().map(({ name, met }) => ({ name, met })) : [];
    this.years.push({
      year,
      ledger: { ...this.yearLedger },
      operatingProfit: profit,
      tax,
      netWorth: this.netWorth(),
      businessValue,
      landValue: plotsValue,
      population: this.towns.reduce((sum, t) => sum + this.population(t), 0),
      populationBefore: this.towns.reduce((sum, t) => sum + (this.yearStartPopulation[t.id] ?? this.population(t)), 0),
      riders: this.trains.reduce((sum, t) => sum + t.year.riders, 0),
      tonnes: this.trains.filter((t) => !t.railway).reduce((sum, t) => sum + t.year.delivered, 0),
      best: lines[0] ?? null,
      worst: lines.length > 1 ? lines.at(-1)! : null,
      grew,
      targets,
    });
    this.yearLedger = emptyLedger();
    if (this.rival) {
      this.rival.takenLastYear = this.rival.takenYear;
      this.rival.takenYear = 0;
    }
    for (const train of this.trains) train.year = emptyTrainYear();
    for (const business of this.businesses) business.earnedYear = 0;
    this.yearStartPopulation = {};
    for (const town of this.towns) this.yearStartPopulation[town.id] = this.population(town);
    this.yearTargets = null;
    this.setYearTargets();
    const thisYear = this.calendarYear(at - 1);
    const next = priceLevel(thisYear + 1);
    if (this.money !== null && next !== priceLevel(thisYear)) {
      this.announce(
        `Prices ${next > priceLevel(thisYear) ? "rise" : "fall"} for ${thisYear + 1}: building, trains, running costs and upkeep cost ${Math.round(next * 100)}% of list`,
        "info",
      );
    }
    const run = this.run;
    if (run?.status === "playing") {
      const met = targets.filter((t) => t.met).length;
      if (targets.length > 0 && met < RUN_TARGETS_NEEDED) this.endRun("lost", "targets");
      else if (year >= RUN_YEARS) this.endRun("won", null);
      else run.offer = drawOffer(run.seed, run.cards);
    }
  }

  /** A run is over: won at the close of its last year, scored by net worth then; or lost. */
  private endRun(status: "won" | "lost", reason: RunEnd | null): void {
    const run = this.run;
    if (run?.status !== "playing") return;
    run.status = status;
    run.reason = reason;
    run.endedAt = this.time;
    run.offer = null;
    run.score = status === "won" ? Math.round(this.netWorth() ?? 0) : null;
    this.version++;
  }

  /** Cash, plus what the businesses, land and trains would sell for, less the loan; null where there is no money. */
  netWorth(): number | null {
    if (this.money === null) return null;
    const businesses = this.businesses.reduce((sum, b) => sum + this.businessValue(b), 0);
    const land = this.plots.reduce((sum, p) => sum + this.plotValue(p), 0);
    const trains = this.trains.filter((t) => !t.railway).reduce((sum, t) => sum + this.trainResale(t.cars, t.model), 0);
    return this.money + businesses + land + trains - this.loan;
  }

  /** The books since the game began: every closed year, the year so far and today. */
  lifetime(): Ledger {
    const sum = emptyLedger();
    for (const y of this.years) addLedger(sum, y.ledger);
    addLedger(sum, this.yearLedger);
    addLedger(sum, this.ledger.today);
    return sum;
  }

  /** Fares and freight pay taken since the game began. */
  takings(): number {
    const l = this.lifetime();
    return l.fares + l.freight;
  }

  /**
   * A paid-off line that has cost more since (a model change, an overhaul) and no longer covers it
   * hasn't paid for itself any more: it can pay off again, without a second toast.
   */
  private reopenPayoff(train: Train): void {
    const life = train.life;
    if (life && life.paidAt !== null && lineNet(train) < life.invested) life.paidAt = null;
  }

  /**
   * Once a line has earned back what its train cost, less its running: a gold "Paid off!" over the
   * station, a milestone, and a toast for the first few lines to do it (past PAID_OFF_TOASTS, the
   * milestone and the day's summary say it). Never where money is free or unlimited.
   */
  private checkPaidOff(train: Train, station: Station): void {
    const life = train.life;
    if (this.money === null || this.unlimitedMoney || train.railway || !life || life.invested <= 0 || life.paidAt !== null) return;
    if (lineNet(train) < life.invested) return;
    life.paidAt = this.time;
    this.moment({ kind: "cheer", stationId: station.id, text: "Paid off!" });
    const text = `${train.name} has paid for its train`;
    const id = `line-paid:${train.id}`;
    // Paying off again after a model change or overhaul: the milestone and toast were the first time's.
    if (this.milestones?.some((m) => m.id === id)) return;
    if (this.milestones !== null) this.milestones.push({ id, day: Math.floor(this.time / MINUTES_PER_DAY) + 1, text });
    const paid = this.milestones?.filter((m) => m.id.startsWith("line-paid:") && m.day !== null).length ?? 0;
    if (this.milestones === null || paid <= PAID_OFF_TOASTS) this.announce(`★ ${text}`, "great", "payoff");
  }

  /**
   * A first worth a moment, once a game: recorded as a milestone, announced, and cheered over a
   * station if given. Nothing before records begin (they begin silently), or where money is free.
   */
  private recordFirst(id: string, text: string, cheer: { stationId: number; text: string } | null, cue: NewsCue): void {
    if (this.milestones === null || this.money === null || this.milestones.some((m) => m.id === id)) return;
    this.milestones.push({ id, day: Math.floor(this.time / MINUTES_PER_DAY) + 1, text });
    if (cheer) this.moment({ kind: "cheer", ...cheer });
    this.announce(`★ ${text}`, "good", cue);
  }

  /** The freight chain's firsts, as a paid unload comes in: coal or ore at the works, and metal sold. */
  private freightFirsts(station: Station, kind: Cargo, paid: number, works: boolean, sold: boolean): void {
    const factory = works ? this.worksOf(station) : undefined;
    if (factory) this.recordFirst("first:works-input", `${CARGO_INFO[kind].name} for ${factory.name}`, { stationId: station.id, text: "For the works!" }, "bell");
    if ((kind === "iron" || kind === "steel") && (sold || station.townId !== null)) {
      this.recordFirst("first:metal-sold", `First ${kind} sold: ${formatDollars(paid)}`, { stationId: station.id, text: kind === "steel" ? "Steel sold!" : "Iron sold!" }, "payoff");
    }
  }

  /** What the run's cards change; nothing outside a run. */
  mods(): CardMods {
    return this.run ? cardMods(this.run.cards, this.run.heat) : this.eraModsCache;
  }

  /** Share of a year's operating profit taken as tax. */
  taxRate(): number {
    return Math.min(1, CORPORATE_TAX * this.mods().tax);
  }

  /** Whether a town with this service grows at full pace: good service, or fair with Boomtowns. */
  fullPace(service: Service): boolean {
    return service === "good" || (service === "fair" && this.mods().fairFullPace);
  }

  /**
   * Sets targets for the rest of this year, from where the company stands, once there is money and
   * no goal still to play for. Over a part year they are scaled down to the months left.
   */
  setYearTargets(): void {
    if (this.money === null || this.goal?.status === "playing") return;
    const day = Math.floor(this.time / MINUTES_PER_DAY);
    const year = yearOf(this.time);
    if (this.yearTargets?.year === year) return;
    const daysLeft = YEAR_DAYS - (day % YEAR_DAYS);
    const share = daysLeft / YEAR_DAYS;
    const worth = this.netWorth()!;
    const last = this.years.at(-1);
    // Keep up the pace: a tenth better than last year's profit after tax, or than yesterday's running
    // profit over the months left; and never less than a quarter more, or TARGET_MIN_GAIN.
    const pace = last && share === 1 ? last.operatingProfit - last.tax : operatingProfit(this.ledger.yesterday) * daysLeft;
    const targets = this.mods().targets;
    const gain = Math.max(Math.max(TARGET_MIN_GAIN, Math.abs(worth) * TARGET_GROWTH) * share, TARGET_PACE * Math.max(0, pace)) * targets;
    const people = this.towns.reduce((sum, t) => sum + travellers(this.population(t)), 0);
    // A full year after a full year: a tenth more riders. Otherwise half of what the towns could send.
    const riders =
      (last && share === 1 && last.riders > 0
        ? last.riders * TARGET_RIDER_GROWTH
        : people * RIDERS_PER_PERSON_HOUR * 24 * YEAR_DAYS * share * 0.5) * targets;
    this.yearTargets = { year, netWorth: Math.round((worth + gain) / 10_000) * 10_000, riders: Math.round(riders / 100) * 100 };
  }

  /** This year's targets, how far along each is, and whether it is met. */
  targetProgress(): Array<{ name: string; text: string; met: boolean }> {
    const t = this.yearTargets;
    if (!t) return [];
    const worth = this.netWorth() ?? 0;
    const riders = this.trains.reduce((sum, train) => sum + train.year.riders + train.stats.today.riders, 0);
    const served = this.towns.filter((town) => town.rating !== null);
    const fair = served.filter((town) => town.rating! >= RATING_FAIR);
    const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
    return [
      { name: `Net worth of ${dollars(t.netWorth)}`, text: `${dollars(worth)} of ${dollars(t.netWorth)}`, met: worth >= t.netWorth },
      {
        name: "Every town you serve at Fair or better",
        text: served.length === 0 ? "No town has a passenger station yet" : `${fair.length} of ${served.length} towns`,
        met: served.length > 0 && fair.length === served.length,
      },
      {
        name: `Carry ${t.riders.toLocaleString("en-US")} riders`,
        text: `${riders.toLocaleString("en-US")} of ${t.riders.toLocaleString("en-US")} so far`,
        met: riders >= t.riders,
      },
    ];
  }

  /**
   * Trains whose time off the map is up come back onto the platform they left from, freight trains
   * fully loaded, once no other train is standing there.
   */
  private bringBackTrains(): void {
    for (const train of this.trains) {
      if (train.status !== "away" || this.time < train.departAt) continue;
      if (train.path.some((s) => this.occupant(train, s.tile))) continue;
      train.cargo = cargoCapacity(train, this.freightCarFactor());
      // The railway brings the raw materials by turns.
      train.cargoKind = MAIN_LINE_CARGOES[(MAIN_LINE_CARGOES.indexOf(train.cargoKind as (typeof MAIN_LINE_CARGOES)[number]) + 1) % MAIN_LINE_CARGOES.length]!;
      const stop = train.stops[train.stopIndex];
      if (stop && stop.stationId === this.stationOf[train.path[0]!.tile]) {
        // The trip off the map stands in for the dwell; scheduled departures still apply.
        train.status = "dwelling";
        train.departAt = nextDeparture(this.time, stop.departures);
      } else {
        // The timetable changed while it was away.
        planRoute(this, train);
      }
    }
  }

  // ---- freight ----

  /**
   * One hour of factory output, shared evenly between the yards of the stations collecting from the
   * factory that have room (tonnes that don't divide go to the lowest ids); a full yard's share goes
   * to the others. Whatever fits nowhere is lost, and counted against the factory's day. A steel works
   * makes only what the coal and ore in its yards cover, and uses them up.
   */
  private produce(): void {
    for (const factory of this.factories) {
      const cargo = factoryCargo(factory, this);
      const yards = [...this.stations.values()].filter((s) => s.factoryId === factory.id);
      const made = factory.kind === "steelWorks" ? this.smelt(factory, yards) : factoryOutput(this, factory);
      let output = made;
      factory.madeToday += output;
      let open = yards.filter((s) => s.stock[cargo] < STOCKPILE_CAPACITY);
      while (output > 0 && open.length > 0) {
        const share = Math.floor(output / open.length);
        let extra = output % open.length;
        for (const station of open) {
          const added = Math.min(share + (extra > 0 ? 1 : 0), STOCKPILE_CAPACITY - station.stock[cargo]);
          if (extra > 0) extra--;
          station.stock[cargo] += added;
          output -= added;
        }
        open = open.filter((s) => s.stock[cargo] < STOCKPILE_CAPACITY);
      }
      // With nowhere to put it, output isn't piling up unused: there is no line to keep up with.
      if (yards.length > 0) factory.lostToday += output;
      if (cargo === "steel") this.countSteel(made - output);
      if (factory.kind === "steelWorks" && made - output > 0) {
        const yard = yards.reduce((low, s) => (s.id < low.id ? s : low));
        const metal = CARGO_INFO[cargo].name.toLowerCase();
        this.recordFirst(`works-made:${factory.id}`, `${factory.name} makes its first ${metal}`, { stationId: yard.id, text: cargo === "steel" ? "First steel!" : "First iron!" }, "bell");
      }
    }
  }

  /**
   * The tonnes of metal a steel works makes this hour: as much as the coal and ore in `yards` cover
   * at its era's ratios, up to its output. Takes the coal and ore it uses from the yards in station order.
   */
  private smelt(works: Factory, yards: readonly Station[]): number {
    const era = worksEra(this);
    const cap = factoryOutput(this, works);
    const coal = yards.reduce((sum, s) => sum + s.stock.coal, 0);
    const ore = yards.reduce((sum, s) => sum + s.stock.ore, 0);
    const make = Math.min(cap, Math.floor(Math.min(coal / era.coal, ore / era.ore)));
    if (make <= 0) return 0;
    const ordered = [...yards].sort((a, b) => a.id - b.id);
    for (const [input, owed] of [["coal", Math.ceil(make * era.coal)], ["ore", Math.ceil(make * era.ore)]] as const) {
      let left = owed;
      for (const s of ordered) {
        const taken = Math.min(left, s.stock[input]);
        s.stock[input] -= taken;
        left -= taken;
      }
    }
    return make;
  }

  /** At midnight each working factory grows toward the customers its freight reaches, or cuts back (see nextFactoryLevel). */
  private levelFactories(): void {
    for (const factory of this.factories) {
      if (factory.closed) continue;
      const was = factory.level;
      const customers = this.factoryCustomers(factory).length;
      const next = nextFactoryLevel(factory, customers);
      factory.level = next.level;
      factory.lossDays = next.lossDays;
      factory.madeToday = 0;
      factory.lostToday = 0;
      if (factory.level === was) continue;
      this.version++;
      const rate = `${factoryOutput(this, factory)} t of ${CARGO_INFO[factoryCargo(factory, this)].name.toLowerCase()} an hour`;
      if (factory.level > was) this.announce(`${factory.name} expands: its freight reaches ${customers} customers: ${rate}`, "good");
      else this.announce(`${factory.name} cuts back to ${rate}: ${was > factoryLevelFor(customers) ? "its freight reaches fewer customers" : "its output was piling up unused"}`, "bad");
    }
  }

  /** What a Load stop at `station` may take: only the works' metal at a steel works' yard, else any cargo. */
  loadable(station: Station): readonly Cargo[] {
    return this.worksOf(station) ? WORKS_OUTPUT : CARGOES;
  }

  /**
   * Freight trains standing at a stop load from, or unload into, its yard as far as room allows. The
   * player's trains are paid for what they unload at a town's freight station, for coal and ore unloaded
   * at a steel works, and for metal sold at an interchange, which takes the whole load for the eastern market.
   */
  private handleFreight(): void {
    for (const train of this.trains) {
      if (train.kind !== "freight" || train.status !== "dwelling") continue;
      const stop = train.stops[train.stopIndex];
      const station = stop ? this.stations.get(stop.stationId) : undefined;
      if (!stop || !station) continue;
      if (stop.freight === "load") {
        // One cargo at a time: more of what it carries, or, empty, whichever the yard holds most of.
        const loadable = this.loadable(station);
        const kind: Cargo =
          train.cargo > 0 && train.cargoKind ? train.cargoKind : loadable.reduce((best, c) => (station.stock[c] > station.stock[best] ? c : best), loadable[0]!);
        const moved = loadable.includes(kind) ? Math.min(station.stock[kind], cargoCapacity(train, this.freightCarFactor()) - train.cargo) : 0;
        if (moved > 0) {
          train.cargoKind = kind;
          train.cargoFrom = station.id;
        }
        station.stock[kind] -= moved;
        train.cargo += moved;
        train.stats.today.loaded += moved;
        if (moved > 0) tally(train.stats.today, station.id).on += moved;
      } else if (stop.freight === "unload") {
        const kind = train.cargoKind;
        if (kind === null) continue;
        const sold = !train.railway && (kind === "iron" || kind === "steel") && this.isInterchange(station);
        const moved = sold ? train.cargo : Math.min(train.cargo, STOCKPILE_CAPACITY - station.stock[kind]);
        // Paid by how far the load aboard came: its origin is forgotten once the train is empty.
        const from = train.cargoFrom === null ? undefined : this.stations.get(train.cargoFrom);
        const distance = from ? this.stationDistance(from, station) : 0;
        train.cargo -= moved;
        if (!sold) station.stock[kind] += moved;
        if (train.cargo === 0 && !train.railway) {
          train.cargoKind = null;
          train.cargoFrom = null;
        }
        train.stats.today.delivered += moved;
        if (moved > 0) tally(train.stats.today, station.id).off += moved;
        if (train.railway || moved === 0) continue;
        // Towns pay for what the player's trains bring them, the works for its coal and ore, the eastern market for metal.
        const works = this.worksOf(station) !== undefined && (kind === "coal" || kind === "ore");
        if (station.townId === null && !works && !sold) continue;
        const pay = freightPay(sold ? distance + EAST_HAUL_TILES : distance, kind);
        const paid = this.earn("freight", moved * Math.round(pay * this.mods().freight));
        train.stats.today.earned += paid;
        // A haul from the yard it loaded at pays its bonus on top, in the same coin.
        const bonus = paid > 0 ? recordHaul(this, from, kind, moved) : 0;
        if (paid > 0) {
          this.moment({ kind: "earned", stationId: station.id, trainId: train.id, amount: paid + bonus, freight: true, first: this.takings() === paid, tonnes: moved, cargo: kind, hard: hardTimes(this) });
          this.checkPaidOff(train, station);
          this.freightFirsts(station, kind, paid, works, sold);
        }
        if (station.townId !== null) {
          recordDelivery(this, station.townId, kind, moved);
          if (QUOTA_MATERIALS.includes(kind)) this.countQuota("materials", moved);
        }
      }
    }
  }

  // ---- town growth ----

  /**
   * One building job per town, paid for with the materials in the yards of the freight stations
   * serving it: the cheapest-scoring new house or extra storey the stock covers, nearest the centre first.
   */
  private growTowns(quarter: number): void {
    for (const town of this.towns) {
      // Good service builds every time (fair too, with Boomtowns); fair service, or none at all, every other time; poor not at all.
      const service = serviceOf(town.rating);
      if (service === "poor" || (!this.fullPace(service) && quarter % 2 !== 0)) continue;
      const suppliers = this.townYards(town);
      const budget = this.yardStock(town);
      if (stockTotal(budget) === 0) continue;
      const job = this.nextBuildingJob(town, budget);
      if (!job) continue;
      let owed = job.cost;
      // The yard that gave most of it, the earlier on a tie: the town is growing with its materials.
      let from: Station | null = null;
      let most = 0;
      for (const s of suppliers) {
        const taken = Math.min(owed, s.stock[job.cargo]);
        s.stock[job.cargo] -= taken;
        owed -= taken;
        if (taken > most) {
          most = taken;
          from = s;
        }
      }
      this.buildJob(town, job, from);
    }
  }

  /** The freight stations whose yards a town builds from. */
  townYards(town: Town): Station[] {
    return [...this.stations.values()].filter((s) => s.kind === "freight" && s.townId === town.id);
  }

  /** What a town's freight yards hold between them, cargo by cargo: what it has to build with. */
  yardStock(town: Town): Stock {
    const stock = emptyStock();
    for (const s of this.townYards(town)) for (const c of CARGOES) stock[c] += s.stock[c];
    return stock;
  }

  /**
   * For the town's panel: the building job it takes next with what its yards hold (`next`), and the one
   * it would take with plenty of everything (`wanted`); each with the storeys it stands at once built
   * (1 for a new house). Null when it can't afford any job, or (`wanted`) has nowhere left to build.
   */
  buildingOutlook(town: Town): { next: PlannedJob | null; wanted: PlannedJob | null } {
    const plan = (budget: Stock): PlannedJob | null => {
      const job = this.nextBuildingJob(town, budget);
      return job && { cost: job.cost, cargo: job.cargo, level: job.raise ? this.buildingLevel[job.tile]! + 1 : 1 };
    };
    const stock = this.yardStock(town);
    return { next: stockTotal(stock) === 0 ? null : plan(stock), wanted: plan(Object.fromEntries(CARGOES.map((c) => [c, Infinity])) as Stock) };
  }

  /**
   * Builds `jobs` of a town's next building jobs straight away, without materials: for maps that
   * start with towns already grown. Stops early, returning how many it built, once the town is full.
   */
  developTown(town: Town, jobs: number): number {
    for (let done = 0; done < jobs; done++) {
      const job = this.nextBuildingJob(town, Object.fromEntries(CARGOES.map((c) => [c, Infinity])) as Stock);
      if (!job) return done;
      this.buildJob(town, job, null);
    }
    return jobs;
  }

  /**
   * The building job a town takes next with `budget` tonnes to spend: the lowest-scoring of a new
   * house beside its others and a storey on one of its buildings, so it fills in near the centre
   * before building up. Within its outline, or its station districts: up to DISTRICT_RADIUS tiles
   * round its passenger platforms, tallest beside them.
   */
  private nextBuildingJob(town: Town, budget: Stock): { tile: number; cost: number; cargo: Cargo; raise: boolean; use: BuildingUse } | null {
    const storey = Math.max(1, Math.round(STOREY_COST * this.mods().storeyCost));
    let best: { tile: number; cost: number; cargo: Cargo; score: number; raise: boolean; use: BuildingUse } | null = null;
    const centre = this.index(town.x, town.y);
    // Its passenger platforms, as x, y pairs: it can also build round them, beyond its outline.
    const platforms: number[] = [];
    for (const s of this.passengerStations(town)) for (const p of s.tiles) platforms.push(p % this.width, Math.floor(p / this.width));
    // Big towns build steel-frame skyscrapers downtown once the first is up; districts stay masonry.
    const skyscrapers = this.reached(SKYSCRAPERS) && this.capacity(town) >= SKYSCRAPER_PEOPLE;
    for (let y = town.y - GROWTH_RADIUS; y <= town.y + GROWTH_RADIUS; y++) {
      for (let x = town.x - GROWTH_RADIUS; x <= town.x + GROWTH_RADIUS; x++) {
        const t = this.index(x, y);
        if (t < 0) continue;
        const reach = townReach(town, x, y);
        let d = Infinity;
        for (let i = 0; i < platforms.length; i += 2) d = Math.min(d, Math.hypot(x - platforms[i]!, y - platforms[i + 1]!));
        const inDistrict = d <= DISTRICT_RADIUS;
        if (reach > 1 && !inDistrict) continue;
        const effective = inDistrict ? Math.min(reach, districtReach(d)) : reach;
        // Inside out, with a nudge per tile so the edge grows raggedly, towards the railway, and onto hills last.
        const place = () => effective * 14 + growthJitter(town, t) * 2.5 - this.railwayPull(x, y) + (this.terrain[t] === "hill" ? 1 : 0);
        let job: { cost: number; cargo: Cargo; score: number; raise: boolean; use: BuildingUse } | null = null;
        if (this.buildingOf[t] === town.id) {
          const level = this.buildingLevel[t]!;
          const masonry = reach <= 1 ? heightLimit(town, t, reach) : 0;
          const steel = skyscrapers && reach <= 1 ? steelHeightLimit(town, t, reach) : 0;
          const limit = Math.max(masonry, steel, inDistrict ? districtLevel(d) : 0);
          if (level < limit) {
            job = { cost: storey * (level + 1), cargo: storeyCargo(level + 1), score: place() + level * 3, raise: true, use: USES[this.buildingUse[t]!]! };
          }
        } else if (this.isOpen(t) && this.besideTown(x, y, town.id) && (effective < 0.15 || !isPark(town, t))) {
          job = { cost: storey, cargo: storeyCargo(1), score: place(), raise: false, use: landUse(town, t, centre, effective, d <= 2) };
        }
        // Each job is built of one cargo, Timber low, Stone higher and Steel highest, and needs enough of
        // it. A short job takes its stand-in instead where there is enough of that (see STANDS_IN).
        const standIn = job ? STANDS_IN[job.cargo] : undefined;
        if (job && standIn && job.cost > budget[job.cargo] && job.cost <= budget[standIn]) job.cargo = standIn;
        if (job && job.cost <= budget[job.cargo] && (!best || job.score < best.score)) best = { tile: t, ...job };
      }
    }
    return best;
  }

  /** How much a town wants to build at (x, y) for being near the railway: most beside a station, some beside track. */
  private railwayPull(x: number, y: number): number {
    let pull = 0;
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        const n = this.index(x + ox, y + oy);
        if (n < 0) continue;
        if (this.stationOf[n] !== -1) return 2;
        if (Math.abs(ox) <= 1 && Math.abs(oy) <= 1 && this.track[n] !== 0 && !this.mainLine.has(n)) pull = 1;
      }
    }
    return pull;
  }

  private buildJob(town: Town, job: { tile: number; raise: boolean; use: BuildingUse; cargo: Cargo }, from: Station | null): void {
    if (job.raise) {
      this.buildingLevel[job.tile]!++;
    } else {
      const plot = this.plots.find((p) => p.id === this.plotOf[job.tile]);
      if (plot) this.townBuysPlot(plot);
      this.buildingOf[job.tile] = town.id;
      this.buildingLevel[job.tile] = 1;
      this.buildingUse[job.tile] = USES.indexOf(job.use);
      town.buildings.push(job.tile);
      if (this.terrain[job.tile] === "forest") this.terrain[job.tile] = "grass";
    }
    const level = this.buildingLevel[job.tile]!;
    this.growthToday.push(job.tile, job.raise ? level - 1 : 0, level, this.buildingUse[job.tile]!);
    this.moment({ kind: "built", tile: job.tile, from: from?.id ?? null, cargo: from ? job.cargo : null });
    if (from) {
      from.fed.today++;
      if (from.fed.total++ === 0) this.recordFirst(`fed:${from.id}`, `${town.name} is growing with ${CARGO_INFO[job.cargo].name.toLowerCase()} from ${from.name}`, null, "bell");
    }
    this.buildingsVersion++;
  }

  /**
   * A town under poor service loses a storey: from its tallest building, the one farthest from the
   * centre first, and once all are one storey high, its outermost house, down to the size it started.
   */
  private shrinkTown(town: Town): void {
    if (this.storeys(town) <= town.minStoreys) return;
    const dist = (t: number) => townReach(town, t % this.width, Math.floor(t / this.width));
    const tallest = [...town.buildings].sort((a, b) => this.buildingLevel[b]! - this.buildingLevel[a]! || dist(b) - dist(a))[0];
    if (tallest === undefined) return;
    if (this.buildingLevel[tallest]! > 1) {
      const level = this.buildingLevel[tallest]!;
      this.growthToday.push(tallest, level, level - 1, this.buildingUse[tallest]!);
      this.buildingLevel[tallest]!--;
    } else {
      const outermost = [...town.buildings].sort((a, b) => dist(b) - dist(a))[0]!;
      this.growthToday.push(outermost, this.buildingLevel[outermost]!, 0, this.buildingUse[outermost]!);
      town.buildings.splice(town.buildings.indexOf(outermost), 1);
      this.buildingOf[outermost] = -1;
      this.buildingLevel[outermost] = 0;
      this.buildingUse[outermost] = 0;
    }
    town.residents = Math.min(town.residents, this.capacity(town));
    this.buildingsVersion++;
  }

  /** Dry land with nothing built on it and not the player's: where the player could put a business, or a factory could open. */
  isOpenLand(tile: number): boolean {
    return this.isOpen(tile) && this.plotOf[tile] === -1;
  }

  /** Ground that can be built on: not water, and not mountain or marsh. */
  buildable(tile: number): boolean {
    const t = this.terrain[tile];
    return t !== "water" && t !== "mountain" && t !== "marsh";
  }

  /** Whether a town could put a new house on `tile`: dry, firm land with nothing built on it. */
  private isOpen(tile: number): boolean {
    return (
      this.buildable(tile) &&
      this.track[tile] === 0 &&
      this.stationOf[tile] === -1 &&
      this.yardOf[tile] === -1 &&
      this.buildingOf[tile] === -1 &&
      this.factoryOf[tile] === -1 &&
      this.businessOf[tile] === -1 &&
      !this.rivalAt(tile)
    );
  }

  /** Whether any of the 8 tiles around (x, y) has one of town `townId`'s buildings. */
  private besideTown(x: number, y: number, townId: number): boolean {
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (ox === 0 && oy === 0) continue;
        const n = this.index(x + ox, y + oy);
        if (n >= 0 && this.buildingOf[n] === townId) return true;
      }
    }
    return false;
  }
}

export function axisOf(d: Dir): Axis {
  return d === E || d === opposite(E) ? "x" : "y";
}

function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}
