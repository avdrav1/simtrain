import { departuresEvery, parseDepartures } from "../sim/time";
import type { Train } from "../sim/train";
import type { Station, World } from "../sim/world";
import { routable } from "./objectives";

/** Where a station's platform lies, as the middle of its tiles. */
function middle(world: World, station: Station): { x: number; y: number } {
  const tile = station.tiles[Math.floor(station.tiles.length / 2)]!;
  return { x: tile % world.width, y: Math.floor(tile / world.width) };
}

/** Tiles between two stations' platforms, as the crow flies. */
export function stationDistance(world: World, a: Station, b: Station): number {
  const p = middle(world, a);
  const q = middle(world, b);
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/**
 * The station + Add stop puts next on a timetable whose stops so far are `route`: the nearest of
 * `stations` (the ones the train may stop at) not already on it that the train can run to from its
 * last stop. With none of those, the first station other than the last stop, as before.
 */
export function suggestStop(world: World, train: Train, route: readonly number[], stations: readonly Station[]): Station | null {
  const last = route.at(-1);
  const from = last !== undefined ? world.stations.get(last) : world.stations.get(world.stationOf[train.path[0]!.tile] ?? -1);
  if (from) {
    const on = new Set(route);
    const near = stations
      .filter((s) => s.kind === train.kind && !on.has(s.id) && s.id !== from.id)
      .map((s) => ({ s, d: stationDistance(world, from, s) }))
      .sort((a, b) => a.d - b.d || a.s.id - b.s.id);
    for (const { s } of near) if (routable(world, from, s)) return s;
  }
  return stations.find((s) => s.id !== last) ?? stations[0] ?? null;
}

/**
 * A short mark before a station's name in a timetable's station list, since a list can't show the
 * map's icons: a dot for passengers, a square for freight, a diamond for an interchange by the depot.
 */
export function stopMarker(world: World, station: Station): string {
  if (station.kind === "passenger") return "●";
  if (station.kind === "exit") return "⇥";
  return world.isInterchange(station) ? "◆" : "▣";
}

/** The choices of "every …" beside a stop's departure times, in minutes, and the day they fill. */
export const EVERY_MINUTES = [20, 30, 60, 120] as const;
export const EVERY_FIRST = 6 * 60;
export const EVERY_LAST = 23 * 60;

/**
 * Which "every …" choice a stop's departure times (as typed) match: 0 for none (leave when ready),
 * the minutes between them for one of the choices, or null for times of the player's own.
 */
export function everyOf(departures: string): number | null {
  const times = parseDepartures(departures);
  if (times === null) return null;
  if (times.length === 0) return 0;
  const key = times.join(",");
  return EVERY_MINUTES.find((m) => departuresEvery(EVERY_FIRST, m, EVERY_LAST).join(",") === key) ?? null;
}
