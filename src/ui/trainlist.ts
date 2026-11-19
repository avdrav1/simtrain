import { CARGO_INFO } from "../sim/industry";
import { type Train, cargoCapacity } from "../sim/train";
import type { World } from "../sim/world";
import type { Tone } from "./lines";

/**
 * What a train is doing, in a word or two for the Trains list ("Running", "Stuck"), and the stop it
 * stands at or is bound for ("at Ashford", "to Larkspur").
 */
export function trainState(world: World, train: Train): { label: string; tone: Tone; where: string } {
  const stop = train.stops[train.stopIndex];
  const name = stop ? (world.stations.get(stop.stationId)?.name ?? "?") : "";
  const to = name && `to ${name}`;
  if (train.brokenUntil !== null && world.time < train.brokenUntil) return { label: "Broken down", tone: "bad", where: to };
  switch (train.status) {
    case "idle":
      // A new train's timetable is just the station it was put at, until it is given somewhere to go.
      return train.stops.length === 0 ? { label: "No timetable", tone: "idle", where: "" } : { label: "Needs stops", tone: "idle", where: `at ${name}` };
    case "noRoute":
      return { label: "No route", tone: "bad", where: to };
    case "blocked":
      return world.jam(train) ? { label: "Stuck", tone: "bad", where: to } : { label: "Waiting", tone: "warn", where: to };
    case "dwelling":
      return { label: "At a stop", tone: "good", where: `at ${name}` };
    case "running":
      return { label: "Running", tone: "good", where: to };
    case "away":
      return { label: "Off the map", tone: "good", where: `at ${name}` };
  }
}

/** What it has aboard: "32 of 80" riders, or "20 of 40 t" with the cargo's name beneath. */
export function trainLoad(world: World, train: Train): { text: string; detail: string } {
  if (train.kind === "passenger") return { text: `${world.ridersAboard(train)} of ${world.seats(train)}`, detail: "riders" };
  const cargo = train.cargo > 0 && train.cargoKind ? CARGO_INFO[train.cargoKind].name.toLowerCase() : "empty";
  return { text: `${train.cargo} of ${cargoCapacity(train, world.freightCarFactor())} t`, detail: cargo };
}
