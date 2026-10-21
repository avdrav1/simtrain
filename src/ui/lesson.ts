/**
 * The steel mission's lesson: three tips, each shown once it matters and gone for good once the player
 * has done what it says. Worked out from the map as it stands, like the checklist (objectives.ts).
 */
import { factoryCargo } from "../sim/industry";
import type { Station, World } from "../sim/world";

export type TipId = "stations" | "train" | "sell";

export interface Tip {
  id: TipId;
  title: string;
  text: string;
  /** Whether it matters yet: each follows from the one before, and selling from the first steel. */
  relevant: boolean;
  done: boolean;
}

/** Freight stations collecting from a factory that makes `cargo`. */
function yardsFor(world: World, cargo: "coal" | "ore" | "steel"): Station[] {
  return [...world.stations.values()].filter((s) => {
    const factory = s.factoryId === null ? undefined : world.factories[s.factoryId - 1];
    return s.kind === "freight" && factory !== undefined && factoryCargo(factory, world) === cargo;
  });
}

export function steelLesson(world: World): Tip[] {
  const works = new Set(yardsFor(world, "steel").map((s) => s.id));
  const coal = yardsFor(world, "coal");
  const ore = yardsFor(world, "ore");
  const mines = new Set([...coal, ...ore].map((s) => s.id));
  const freight = world.trains.filter((t) => !t.railway && t.kind === "freight");
  const runs = (from: (id: number) => boolean, to: (id: number) => boolean) =>
    freight.some((t) => t.stops.some((s) => s.freight === "load" && from(s.stationId)) && t.stops.some((s) => s.freight === "unload" && to(s.stationId)));
  const stations = works.size > 0 && coal.length > 0 && ore.length > 0;
  const fed = runs((id) => mines.has(id), (id) => works.has(id));
  const made = (world.goal?.steel?.made ?? 0) > 0;
  return [
    {
      id: "stations",
      title: "Freight stations at the works and the mines",
      text: "Steel is made from coal and iron ore. Pick Station, then Freight station, and build one inside the orange outline of the steel works and one by each mine.",
      relevant: true,
      done: stations || made,
    },
    {
      id: "train",
      title: "A freight train to the works",
      text: "Lay track between them, then open Trains and Buy a train: Freight, on a mine's station. In its timetable, Load at the mines and Unload at the works.",
      relevant: stations,
      done: fed || made,
    },
    {
      id: "sell",
      title: "Sell the steel",
      text: "The works are making steel. It piles up in their yard, and once the yard is full whatever more they make is wasted and doesn't count. Tap the works to see who buys steel; the eastern market, by the Main Line Depot, pays best. Load at the works, Unload at a buyer.",
      relevant: made,
      done: runs(
        (id) => works.has(id),
        (id) => {
          const s = world.stations.get(id);
          return s !== undefined && (s.townId !== null || world.isInterchange(s));
        },
      ),
    },
  ];
}
