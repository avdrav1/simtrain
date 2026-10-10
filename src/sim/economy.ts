/**
 * Passengers and money. Towns make riders in proportion to the people living in them; riders wait
 * at the town's passenger stations and give up if no train takes them in time; trains carry them to
 * another town for a fare. Trains cost money to run and track and stations cost money to keep, so
 * a network only pays if it carries enough people, and a town left waiting stops growing and then
 * shrinks. Every number here is a balance choice; tests pin the behaviour, not the values.
 */

import { MODELS, type ModelId } from "./models";

/** Room for people in each storey of a town's homes. */
export const PEOPLE_PER_STOREY = 15;
/** Jobs in each storey of a town's shops and workplaces. */
export const JOBS_PER_STOREY = 15;
/** Share of a town's people who work. */
export const WORKER_SHARE = 0.5;
/** Jobs an open factory offers its nearest town. */
export const FACTORY_JOBS = 60;
/** Share of its homes a town with no passenger station fills: OCCUPANCY_UNSERVED_BASE + OCCUPANCY_EMPLOYMENT × employment, at most 1. */
export const OCCUPANCY_UNSERVED_BASE = 0.72;
/**
 * Target share of homes lived in for a served town: OCCUPANCY_BASE + OCCUPANCY_PER_RATING × rating +
 * OCCUPANCY_LINKS × min(1, linked / LINKS_FOR_FULL) + OCCUPANCY_EMPLOYMENT × employment, at most 1.
 */
export const OCCUPANCY_BASE = 0.57;
export const OCCUPANCY_PER_RATING = 0.3;
export const OCCUPANCY_LINKS = 0.1;
export const LINKS_FOR_FULL = 3;
export const OCCUPANCY_EMPLOYMENT = 0.1;
/** Share of the gap to its target a town closes each hour (at least one person while there is a gap). */
export const RESIDENT_DRIFT = 0.02;
/** Each midnight, share of a town's people who move to a linked town, per unit of the gap in their targets, split across its links. */
export const MIGRATION_RATE = 0.25;
/** Gaps in target smaller than this move nobody. */
export const MIGRATION_DEADBAND = 0.02;
/** Migration never takes a town below this share of its homes lived in. */
export const OCCUPANCY_FLOOR = 0.4;

/**
 * Share of its homes a town fills in the long run: by its service rating (null: no passenger
 * station), how many towns riders can reach from it, and the share of its workers with a job in reach.
 */
export function occupancyTarget(rating: number | null, linked: number, employment: number): number {
  if (rating === null) return Math.min(1, OCCUPANCY_UNSERVED_BASE + OCCUPANCY_EMPLOYMENT * employment);
  return Math.min(
    1,
    OCCUPANCY_BASE + OCCUPANCY_PER_RATING * rating + OCCUPANCY_LINKS * Math.min(1, linked / LINKS_FOR_FULL) + OCCUPANCY_EMPLOYMENT * employment,
  );
}

/** A town's residents after an hour: a step toward `target` × `capacity`, at least one person when there is a gap, never past it. */
export function residentStep(residents: number, capacity: number, target: number): number {
  const gap = Math.round(target * capacity) - residents;
  if (gap === 0) return residents;
  const step = Math.min(Math.abs(gap), Math.max(1, Math.floor(Math.abs(gap) * RESIDENT_DRIFT)));
  return residents + Math.sign(gap) * step;
}

/** Share of a town's people who set out by train each game hour, rounded up, from a town with a passenger station. */
export const RIDERS_PER_PERSON_HOUR = 0.025;
/**
 * Demand levels off in big towns: beyond this many people, riders grow as people to the power
 * DEMAND_EXPONENT, so a city of 2,500 sends about half the riders it would at the small-town rate.
 */
export const DEMAND_FULL_UP_TO = 300;
export const DEMAND_EXPONENT = 0.7;

/** People in a town who count towards its riders: all of them in a small town, fewer per head in a big one. */
export function travellers(population: number): number {
  if (population <= DEMAND_FULL_UP_TO) return population;
  return DEMAND_FULL_UP_TO * (population / DEMAND_FULL_UP_TO) ** DEMAND_EXPONENT;
}
/** Riders on other trips (shopping, visits, business) by hour: half overnight (22:00–06:00), normal otherwise. Rush hours now come from commuters. */
export function leisureFactor(minuteOfDay: number): number {
  const hour = Math.floor(minuteOfDay / 60) % 24;
  return hour >= 22 || hour < 6 ? 0.5 : 1;
}

/** Share of each day's commuters setting out in each hour of the day: to work in the morning, home in the evening. */
export const COMMUTE_OUT: Readonly<Record<number, number>> = { 6: 0.15, 7: 0.45, 8: 0.4 };
export const COMMUTE_BACK: Readonly<Record<number, number>> = { 16: 0.15, 17: 0.45, 18: 0.4 };

/** Riders of a daily flow of `count` setting out in `hour`: cumulative rounding, so each window adds up to `count` exactly. */
export function commuteRiders(count: number, hour: number, table: Readonly<Record<number, number>>): number {
  if (table[hour] === undefined) return 0;
  const cum = (h: number) => Object.entries(table).reduce((sum, [k, share]) => (Number(k) <= h ? sum + share : sum), 0);
  return Math.round(count * cum(hour)) - Math.round(count * cum(hour - 1));
}

/** Whether `minuteOfDay` falls in a rush hour: 07:00–09:00 or 17:00–19:00, when most commuters ride. */
export function isRushHour(minuteOfDay: number): boolean {
  const hour = Math.floor(minuteOfDay / 60) % 24;
  return hour === 7 || hour === 8 || hour === 17 || hour === 18;
}

/** A journey with a change of train draws this share of the riders a straight one would. */
export const TRANSFER_APPEAL = 0.5;
/** Changing by walking to another station in the same town counts, in picking where to change, as this many tiles further. */
export const TRANSFER_WALK = 3;

/** Riders a passenger station holds; any more go home straight away. */
export const MAX_WAITING = 300;
/** Minutes a rider waits for a train before giving up: four game hours, two real minutes at 1×. */
export const PATIENCE = 300;
/**
 * Upgrades a passenger station can have, in order: room for more riders, who wait longer before going
 * home. `upkeep` is the extra a day at that level, on top of UPKEEP_PER_STATION, not added up across levels.
 */
export const STATION_UPGRADES = [
  { name: "Waiting room", cost: 150_000, room: 450, patience: 390, upkeep: 1_000 },
  { name: "Concourse", cost: 300_000, room: 600, patience: 480, upkeep: 2_000 },
] as const;
/** Riders in each car of a Local, the first passenger train; other models differ (see models.ts). */
export const SEATS_PER_CAR = MODELS.local.perCar;

/** A fare is a flat part plus a part per tile, straight line, between the two stations. */
export const FARE_BASE = 40;
export const FARE_PER_TILE = 3.2;

/** Charged at midnight for each tile of the player's track and each of the player's stations. */
export const UPKEEP_PER_TRACK_TILE = 100;
/** Charged at midnight for each tile of the player's bridges, instead of track's. */
export const UPKEEP_PER_BRIDGE_TILE = 500;
/** Charged at midnight for each tile of the player's tunnels, instead of track's. */
export const UPKEEP_PER_TUNNEL_TILE = 400;
/** Charged at midnight on top of track's for each tile of the player's track over marsh. */
export const UPKEEP_MARSH_EXTRA = 100;
export const UPKEEP_PER_STATION = 2_000;
/** Dollars a day, at midnight, for each plot of land the company holds. */
export const UPKEEP_PER_PLOT = 200;

/** Loans come in steps of this, up to the limit, and cost interest every midnight. */
export const LOAN_STEP = 500_000;
export const LOAN_LIMIT = 2_000_000;
export const LOAN_INTEREST_PER_DAY = 0.01;
/** In the red at this many midnights in a row, the railway company is bankrupt. */
export const RED_MIDNIGHTS_TO_BANKRUPTCY = 2;

/**
 * Everything the company pays (building, trains, upgrades, businesses, running costs, repairs and
 * upkeep) costs this share of its list price in Year 1, a tenth of the list price more each year
 * after, up to PRICE_LEVEL_MAX: cheap while the towns are small, dearer as they grow. Fares, freight
 * pay and contract bonuses don't change; neither do loans.
 */
export const PRICE_LEVEL_START = 0.5;
export const PRICE_LEVEL_PER_YEAR = 0.1;
export const PRICE_LEVEL_MAX = 1.5;

/** The share of list prices everything costs in `year` (from 1): 50% in Year 1, list prices in Year 6, at most 150%. */
export function priceLevel(year: number): number {
  return Math.min(PRICE_LEVEL_MAX, Math.round((PRICE_LEVEL_START + PRICE_LEVEL_PER_YEAR * (year - 1)) * 100) / 100);
}

/**
 * A town's service rating runs from 0 to 1. Each hour with any riders served or lost, it moves this
 * share of the way towards that hour's score: the share served, less up to half for long waits.
 */
export const RATING_SMOOTHING = 0.2;
/** Rating of a town when it first gets a passenger station. */
export const RATING_START = 0.5;
export const RATING_GOOD = 0.7;
export const RATING_FAIR = 0.4;
/** Below this for SHRINK_AFTER minutes, a town starts losing storeys, one every SHRINK_EVERY minutes. */
export const RATING_SHRINK = 0.2;
export const SHRINK_AFTER = 12 * 60;
export const SHRINK_EVERY = 2 * 60;

export type Service = "good" | "fair" | "poor" | "none";

export function serviceOf(rating: number | null): Service {
  if (rating === null) return "none";
  return rating >= RATING_GOOD ? "good" : rating >= RATING_FAIR ? "fair" : "poor";
}

/** The fare for one rider between stations `distance` tiles apart. */
export function fare(distance: number): number {
  return Math.round(FARE_BASE + FARE_PER_TILE * distance);
}

/** Freight pay per tonne is a flat part plus a part per tile, straight line, between where it was loaded and where a town takes it. */
export const FREIGHT_BASE = 60;
export const FREIGHT_PER_TILE = 8;
/** What a town pays for a tonne carried `distance` tiles. */
export function freightPay(distance: number): number {
  return Math.round(FREIGHT_BASE + FREIGHT_PER_TILE * distance);
}

/** Hourly cost of running a train of `cars` cars of `model` (a Local or Hauler unless said). */
export function runningCost(cars: number, model: ModelId = "local"): number {
  const m = MODELS[model];
  return m.running + m.runningPerCar * cars;
}

/** One day's takings and spending, by kind. Building and selling are kept apart from running the railway. */
export interface Ledger {
  fares: number;
  freight: number;
  running: number;
  upkeep: number;
  interest: number;
  /** Spent on building and buying trains and businesses, less refunds for trains and businesses sold. */
  building: number;
  /** Businesses' earnings less their upkeep. */
  business: number;
  /** Bonuses for town requests met (see requests.ts). */
  requests: number;
  /** Corporate tax, charged when a year closes; not part of operating profit. */
  tax: number;
}

export function emptyLedger(): Ledger {
  return { fares: 0, freight: 0, running: 0, upkeep: 0, interest: 0, building: 0, business: 0, requests: 0, tax: 0 };
}

/** Adds `day` into `total`, kind by kind. */
export function addLedger(total: Ledger, day: Ledger): void {
  for (const key of Object.keys(total) as Array<keyof Ledger>) total[key] += day[key];
}

/** Share of a year's operating profit taken as corporate tax when the year closes; nothing on a loss. */
export const CORPORATE_TAX = 0.3;

/** What a day's running of the railway made or lost: takings less running costs, upkeep and interest. */
export function operatingProfit(l: Ledger): number {
  return l.fares + l.freight + l.business + l.requests - l.running - l.upkeep - l.interest;
}

/** What a train did at one of its stops in a day: riders (or tonnes, for freight) on and off. */
export interface StopTally {
  on: number;
  off: number;
}

/**
 * One day of a train's work, for judging its line. Departures count every time it leaves a stop;
 * a trip is a full round of its timetable. Seats are summed over departures, so `seatsFilled /
 * seatsRun` is how full it ran on average (for freight trains, tonnes and capacity leaving Load stops).
 */
export interface TrainDay {
  trips: number;
  departures: number;
  /** Riders carried to their town, and those who boarded and the minutes they had waited in all. */
  riders: number;
  boarded: number;
  waited: number;
  /** Riders still waiting at a stop when the train left it full. */
  leftBehind: number;
  /** Tonnes loaded and delivered. */
  loaded: number;
  delivered: number;
  seatsFilled: number;
  seatsRun: number;
  /** Money: fares or freight pay earned, and running costs. Zero where there is no money. */
  earned: number;
  running: number;
  /** Times it broke down. */
  breakdowns: number;
  /** By station id. */
  stops: Record<string, StopTally>;
}

/** A train's year so far, for the annual report. */
export interface TrainYear {
  earned: number;
  running: number;
  riders: number;
  delivered: number;
}

export function emptyTrainYear(): TrainYear {
  return { earned: 0, running: 0, riders: 0, delivered: 0 };
}

/**
 * The close of a year: its books, the tax charged on them, and how the railway and its towns did.
 * Money figures are null where there is no money (free building).
 */
export interface YearReport {
  year: number;
  ledger: Ledger;
  operatingProfit: number;
  tax: number;
  /** Cash plus what the businesses and trains would sell for, less the loan. */
  netWorth: number | null;
  businessValue: number | null;
  landValue: number | null;
  population: number;
  populationBefore: number;
  riders: number;
  tonnes: number;
  best: { trainId: number; name: string; profit: number } | null;
  worst: { trainId: number; name: string; profit: number } | null;
  grew: { townId: number; name: string; from: number; to: number } | null;
  /** The year's targets and whether each was met; empty where there were none. */
  targets: Array<{ name: string; met: boolean }>;
}

/** One day's numbers, kept at midnight for the charts. Money figures are null where there is no money. */
export interface DaySnapshot {
  /** The day that ended, counting from 1. */
  day: number;
  money: number | null;
  netWorth: number | null;
  /** The day's operating profit. */
  profit: number;
  riders: number;
  tonnes: number;
  /** Each town's people, by town id. */
  population: Record<number, number>;
  /** Each train's profit for the day, by train id. */
  lines: Record<number, number>;
}

/** Days of history kept for the charts: ten years. */
export const HISTORY_DAYS = 120;

/** Each town's people at the top of an hour, after that hour's changes (and at midnight, the night's moves). */
export interface HourSnapshot {
  /** Game hours since 00:00 on day 1. */
  hour: number;
  /** Each town's people, by town id. */
  population: Record<number, number>;
}

/** Hours of population kept for the hourly chart: two days. */
export const POPULATION_HOURS = 48;

/** What the company aims for in a year once the goal is behind it (see World.targetProgress). */
export interface YearTargets {
  year: number;
  netWorth: number;
  riders: number;
}

/** A year's net worth target is at least this much more than at its start… */
export const TARGET_GROWTH = 0.25;
/** …and never less than this much more, for a full year. */
export const TARGET_MIN_GAIN = 500_000;
/** Riders to carry: this much more than the year before. */
export const TARGET_RIDER_GROWTH = 1.1;
/** Net worth to gain: this much more than the company's recent pace of profit. */
export const TARGET_PACE = 1.1;

export function emptyTrainDay(): TrainDay {
  return {
    trips: 0,
    departures: 0,
    riders: 0,
    boarded: 0,
    waited: 0,
    leftBehind: 0,
    loaded: 0,
    delivered: 0,
    seatsFilled: 0,
    seatsRun: 0,
    earned: 0,
    running: 0,
    breakdowns: 0,
    stops: {},
  };
}
