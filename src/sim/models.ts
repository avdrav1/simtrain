/**
 * Train models: the historical locomotives, each on sale from the month it was first built (and some
 * until they stopped being built). Every train has one; the 4-4-0 American and its freight sister are
 * the trains the game always had, so their numbers match the old fixed ones.
 */
import type { HistDate } from "./history";

export type ModelId =
  | "jervis"
  | "american"
  | "ten_wheeler"
  | "atlantic"
  | "pacific"
  | "grasshopper"
  | "american_freight"
  | "camel"
  | "mogul"
  | "consolidation";

export interface TrainModel {
  id: ModelId;
  /** "4-4-0 American": its wheel arrangement and the name it went by. */
  name: string;
  /** Wheel arrangement in Whyte notation, "4-4-0". */
  wheels: string;
  kind: "passenger" | "freight";
  /** Tiles a game minute. */
  speed: number;
  /** Seats a car for passenger trains, tonnes a car for freight. */
  perCar: number;
  /** Price: for the engine, and for each car. */
  price: number;
  pricePerCar: number;
  /** Running cost an hour: for the engine, and for each car. */
  running: number;
  runningPerCar: number;
  /** The first month it can be bought, as it was first built. */
  onSale: HistDate;
  /** The first month it is no longer built, if it went out of production before 1915. */
  offSale?: HistDate;
  /** One line on what it is for. */
  blurb: string;
}

export const MODELS: Readonly<Record<ModelId, TrainModel>> = {
  jervis: {
    id: "jervis",
    name: "4-2-0 Jervis",
    wheels: "4-2-0",
    kind: "passenger",
    speed: 0.9,
    perCar: 30,
    price: 50_000,
    pricePerCar: 35_000,
    running: 900,
    runningPerCar: 500,
    onSale: [1832, 1],
    offSale: [1856, 1],
    blurb: "First swivelling front truck (1832)",
  },
  american: {
    id: "american",
    name: "4-4-0 American",
    wheels: "4-4-0",
    kind: "passenger",
    speed: 1,
    perCar: 40,
    price: 60_000,
    pricePerCar: 40_000,
    running: 1_000,
    runningPerCar: 600,
    onSale: [1837, 1],
    blurb: "The American standard",
  },
  ten_wheeler: {
    id: "ten_wheeler",
    name: "4-6-0 Ten-Wheeler",
    wheels: "4-6-0",
    kind: "passenger",
    speed: 0.9,
    perCar: 70,
    price: 80_000,
    pricePerCar: 55_000,
    running: 1_200,
    runningPerCar: 880,
    onSale: [1847, 3],
    blurb: "More cars, a little slower",
  },
  atlantic: {
    id: "atlantic",
    name: "4-4-2 Atlantic",
    wheels: "4-4-2",
    kind: "passenger",
    speed: 1.6,
    perCar: 30,
    price: 140_000,
    pricePerCar: 70_000,
    running: 1_800,
    runningPerCar: 1_000,
    onSale: [1894, 1],
    blurb: "Fast, for long lines; fewer seats",
  },
  pacific: {
    id: "pacific",
    name: "4-6-2 Pacific",
    wheels: "4-6-2",
    kind: "passenger",
    speed: 1.5,
    perCar: 60,
    price: 170_000,
    pricePerCar: 80_000,
    running: 2_100,
    runningPerCar: 1_100,
    onSale: [1902, 1],
    blurb: "Fast and roomy",
  },
  grasshopper: {
    id: "grasshopper",
    name: "0-4-0 Grasshopper",
    wheels: "0-4-0",
    kind: "freight",
    speed: 0.7,
    perCar: 15,
    price: 45_000,
    pricePerCar: 30_000,
    running: 800,
    runningPerCar: 450,
    onSale: [1832, 1],
    offSale: [1851, 1],
    blurb: "The B&O's first freight engines",
  },
  american_freight: {
    id: "american_freight",
    name: "4-4-0 Freight",
    wheels: "4-4-0",
    kind: "freight",
    speed: 1,
    perCar: 20,
    price: 60_000,
    pricePerCar: 40_000,
    running: 1_000,
    runningPerCar: 600,
    onSale: [1837, 1],
    blurb: "Standard freight",
  },
  camel: {
    id: "camel",
    name: "0-8-0 Camel",
    wheels: "0-8-0",
    kind: "freight",
    speed: 0.75,
    perCar: 30,
    price: 75_000,
    pricePerCar: 50_000,
    running: 1_150,
    runningPerCar: 700,
    onSale: [1848, 1],
    offSale: [1876, 1],
    blurb: "Winans's coal hauler",
  },
  mogul: {
    id: "mogul",
    name: "2-6-0 Mogul",
    wheels: "2-6-0",
    kind: "freight",
    speed: 0.95,
    perCar: 28,
    price: 75_000,
    pricePerCar: 48_000,
    running: 1_100,
    runningPerCar: 700,
    onSale: [1863, 1],
    blurb: "Heavier freight at speed",
  },
  consolidation: {
    id: "consolidation",
    name: "2-8-0 Consolidation",
    wheels: "2-8-0",
    kind: "freight",
    speed: 0.8,
    perCar: 35,
    price: 90_000,
    pricePerCar: 55_000,
    running: 1_280,
    runningPerCar: 800,
    onSale: [1866, 7],
    blurb: "Big loads, slow",
  },
};

/** The models a train of each kind gets unless another is chosen, in order of preference. */
const DEFAULT_ORDER: Readonly<Record<"passenger" | "freight", readonly ModelId[]>> = {
  passenger: ["american", "jervis", "ten_wheeler", "atlantic", "pacific"],
  freight: ["american_freight", "grasshopper", "camel", "mogul", "consolidation"],
};

/** The model a train of `kind` gets unless another is chosen: the first of DEFAULT_ORDER on sale, else the first. */
export function defaultModel(kind: "passenger" | "freight", onSale: (id: ModelId) => boolean): ModelId {
  const order = DEFAULT_ORDER[kind];
  return order.find(onSale) ?? order[0]!;
}

/** The roomiest model of `kind` on sale, else the default. */
export function largestModel(kind: "passenger" | "freight", onSale: (id: ModelId) => boolean): ModelId {
  const best = modelsOf(kind)
    .filter((m) => onSale(m.id))
    .reduce<TrainModel | null>((a, m) => (a === null || m.perCar > a.perCar ? m : a), null);
  return best?.id ?? defaultModel(kind, onSale);
}

export function modelsOf(kind: "passenger" | "freight"): TrainModel[] {
  return Object.values(MODELS).filter((m) => m.kind === kind);
}

export function isModelId(id: string): id is ModelId {
  return id in MODELS;
}

const COUNT_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

/**
 * A wheel arrangement in Whyte notation told in plain words: "4-4-0: four small wheels in front, four
 * driving wheels, none behind".
 */
export function wheelsText(wheels: string): string {
  const [lead, drive, trail] = wheels.split("-").map(Number);
  const word = (n: number | undefined) => COUNT_WORDS[n ?? 0] ?? String(n);
  return `${wheels}: ${word(lead)} small wheels in front, ${word(drive)} driving wheels, ${trail ? `${word(trail)} small wheels behind` : "none behind"}`;
}

/** "120 seats, fast": what a train of `cars` cars of model `m` holds and how quick it is. */
export function modelSummary(m: TrainModel, cars: number): string {
  const speed = m.speed > 1.05 ? "fast" : m.speed < 0.95 ? "slow" : "normal speed";
  return m.kind === "passenger" ? `${m.perCar * cars} seats, ${speed}` : `${m.perCar * cars} t, ${speed}`;
}
