import { SKYSCRAPER_PEOPLE } from "./growth";
import { SKYSCRAPERS } from "./history";
import { type Factory, factoryCargo } from "./industry";
import type { Station, Town, World } from "./world";

/**
 * What a buyer of a works' metal does with it: the eastern market buys it outright at an interchange;
 * a town builds with Iron in place of Stone and with Steel for skyscrapers, or, a town that can't build
 * skyscrapers yet, pays for its Steel and stockpiles it.
 */
export type MetalUse = "market" | "stone" | "skyscrapers" | "stockpiles";

export interface MetalBuyer {
  /** For the eastern market: the depot whose interchanges sell to it. */
  depot: Station | null;
  town: Town | null;
  use: MetalUse;
  /** Your freight stations that sell to it: the depot's interchanges, or the town's freight stations. */
  stations: Station[];
  /** Whether a freight train of yours loads at a yard collecting from the works and unloads at one of `stations`. */
  supplied: boolean;
}

/**
 * Where a steel works' Iron or Steel can be sold: the eastern market, through an interchange by each
 * depot, then every town, those that use the metal now first, nearest the works first. These are the
 * customers `World.factoryCustomers` counts for the works.
 */
export function metalBuyers(world: World, works: Factory): MetalBuyer[] {
  const freight = [...world.stations.values()].filter((s) => s.kind === "freight" && !world.onMainLine(s));
  // Every station a freight train that loads at one of the works' yards unloads at.
  const unloads = new Set<number>();
  for (const train of world.trains) {
    if (train.railway || train.kind !== "freight") continue;
    if (!train.stops.some((s) => s.freight === "load" && world.stations.get(s.stationId)?.factoryId === works.id)) continue;
    for (const stop of train.stops) if (stop.freight === "unload") unloads.add(stop.stationId);
  }
  const buyer = (depot: Station | null, town: Town | null, use: MetalUse, stations: Station[]): MetalBuyer => ({
    depot,
    town,
    use,
    stations,
    supplied: stations.some((s) => unloads.has(s.id)),
  });
  const markets = world
    .depots()
    .map((depot) => buyer(depot, null, "market", freight.filter((s) => world.isInterchange(s) && world.depotNear(s.tiles)?.id === depot.id)));
  const steel = factoryCargo(works, world) === "steel";
  const skyscrapers = world.reached(SKYSCRAPERS);
  const towns = [...world.towns]
    .sort((a, b) => Math.hypot(a.x - works.x, a.y - works.y) - Math.hypot(b.x - works.x, b.y - works.y))
    .map((town) =>
      buyer(
        null,
        town,
        !steel ? "stone" : skyscrapers && world.capacity(town) >= SKYSCRAPER_PEOPLE ? "skyscrapers" : "stockpiles",
        freight.filter((s) => s.townId === town.id),
      ),
    );
  return [...markets, ...towns.filter((b) => b.use !== "stockpiles"), ...towns.filter((b) => b.use === "stockpiles")];
}
