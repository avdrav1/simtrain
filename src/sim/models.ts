/**
 * Train models: what a train is like to run, by model. Every train has one; the Local and the
 * Hauler are the trains the game always had, so their numbers match the old fixed ones.
 */

export type ModelId = "local" | "commuter" | "express" | "hauler" | "heavy";

export interface TrainModel {
  id: ModelId;
  name: string;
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
  /** First day it can be bought on; every model is there from the start where there is no goal. */
  unlockDay: number;
  /** One line on what it is for. */
  blurb: string;
}

export const MODELS: Readonly<Record<ModelId, TrainModel>> = {
  local: {
    id: "local",
    name: "Local",
    kind: "passenger",
    speed: 1,
    perCar: 40,
    price: 60_000,
    pricePerCar: 40_000,
    running: 2_500,
    runningPerCar: 1_500,
    unlockDay: 1,
    blurb: "Cheap all-rounder",
  },
  commuter: {
    id: "commuter",
    name: "Commuter",
    kind: "passenger",
    speed: 0.9,
    perCar: 70,
    price: 80_000,
    pricePerCar: 55_000,
    running: 3_000,
    runningPerCar: 2_200,
    unlockDay: 2,
    blurb: "Packs in the riders, a little slower",
  },
  express: {
    id: "express",
    name: "Express",
    kind: "passenger",
    speed: 1.6,
    perCar: 30,
    price: 140_000,
    pricePerCar: 70_000,
    running: 4_500,
    runningPerCar: 2_500,
    unlockDay: 3,
    blurb: "Fast, for long lines; fewer seats",
  },
  hauler: {
    id: "hauler",
    name: "Hauler",
    kind: "freight",
    speed: 1,
    perCar: 20,
    price: 60_000,
    pricePerCar: 40_000,
    running: 2_500,
    runningPerCar: 1_500,
    unlockDay: 1,
    blurb: "Standard freight",
  },
  heavy: {
    id: "heavy",
    name: "Heavy hauler",
    kind: "freight",
    speed: 0.8,
    perCar: 35,
    price: 90_000,
    pricePerCar: 55_000,
    running: 3_200,
    runningPerCar: 2_000,
    unlockDay: 4,
    blurb: "Big loads, slow",
  },
};

/** The model a train of `kind` gets unless another is chosen. */
export function defaultModel(kind: "passenger" | "freight"): ModelId {
  return kind === "freight" ? "hauler" : "local";
}

export function modelsOf(kind: "passenger" | "freight"): TrainModel[] {
  return Object.values(MODELS).filter((m) => m.kind === kind);
}

export function isModelId(id: string): id is ModelId {
  return id in MODELS;
}

/** "120 seats, fast": what a train of `cars` cars of model `m` holds and how quick it is. */
export function modelSummary(m: TrainModel, cars: number): string {
  const speed = m.speed > 1.05 ? "fast" : m.speed < 0.95 ? "slow" : "normal speed";
  return m.kind === "passenger" ? `${m.perCar * cars} seats, ${speed}` : `${m.perCar * cars} t, ${speed}`;
}
