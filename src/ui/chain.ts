/**
 * The industry chain in a few words: what Load and Unload do at a freight station, and why a freight
 * train standing at one is or isn't loading. Read from the simulation; the timetable, the station's
 * panel and the train's status line all say the same thing.
 */
import { CARGO_INFO, type Cargo, STOCKPILE_CAPACITY, factoryCargo, stockText } from "../sim/industry";
import { worksInputs } from "../sim/status";
import { cargoCapacity, type FreightAction, type Train } from "../sim/train";
import type { Station, World } from "../sim/world";

function cargoName(cargo: Cargo): string {
  return CARGO_INFO[cargo].name.toLowerCase();
}

/** "coal and iron ore": what a works' yards hold too little of for a tonne of metal, or "" when nothing. */
function worksShort(world: World, station: Station): string {
  const works = world.worksOf(station);
  return works
    ? worksInputs(world, works)
        .filter((i) => i.short)
        .map((i) => cargoName(i.cargo))
        .join(" and ")
    : "";
}

/** What a freight train does at `station` with `action`: what it takes and from whom, or who takes what it puts down and whether they pay. */
export function stopRole(world: World, station: Station, action: FreightAction): string {
  if (action === "none") return "Neither loads nor unloads here: pick Load or Unload";
  const works = world.worksOf(station);
  const factory = station.factoryId === null ? undefined : world.factories[station.factoryId - 1];
  if (action === "load") {
    if (factory) {
      const cargo = factoryCargo(factory, world);
      const ready = station.stock[cargo];
      const from = works ? `the ${cargoName(cargo)} the works make` : `${cargoName(cargo)} from ${factory.name}`;
      const short = worksShort(world, station);
      return `Loads ${from}: ${ready > 0 ? `${ready} t ready` : short ? `none yet, the works need ${short} first` : "none ready yet"}`;
    }
    const held = stockText(station.stock);
    return held ? `Loads what the yard holds: ${held}` : "Loads what the yard holds: it is empty";
  }
  if (works) return "Unloads coal and iron ore for the works, which pay for them";
  const town = world.towns.find((t) => t.id === station.townId);
  if (town) return `Unloads for ${town.name}, which pays and builds with it`;
  if (world.isInterchange(station)) return "Sells iron and steel to the eastern market";
  return "Unloads into the yard: nobody here pays for it";
}

/** What a freight train standing at a Load or Unload stop is doing there ("loading coal", "nothing to load yet: …"), or null for any other train. */
export function dwellNote(world: World, train: Train): string | null {
  if (train.kind !== "freight" || train.railway || train.status !== "dwelling") return null;
  const stop = train.stops[train.stopIndex];
  const station = stop ? world.stations.get(stop.stationId) : undefined;
  if (!stop || !station) return null;
  const aboard = train.cargo > 0 ? train.cargoKind : null;
  if (stop.freight === "load") {
    if (train.cargo >= cargoCapacity(train, world.freightCarFactor())) return "loaded full";
    const loadable = world.loadable(station);
    if (aboard && !loadable.includes(aboard)) {
      return `can't load, ${train.cargo} t of ${cargoName(aboard)} still aboard and it carries one cargo at a time`;
    }
    // As the simulation picks: more of what it carries, else whichever the yard holds most of.
    const kind = aboard ?? loadable.reduce((best, c) => (station.stock[c] > station.stock[best] ? c : best), loadable[0]!);
    if (station.stock[kind] > 0) return `loading ${cargoName(kind)}`;
    if (aboard) return `waiting for more ${cargoName(aboard)}`;
    const factory = station.factoryId === null ? undefined : world.factories[station.factoryId - 1];
    if (!factory) return "nothing to load, the yard is empty";
    const product = cargoName(factoryCargo(factory, world));
    const short = worksShort(world, station);
    return world.worksOf(station)
      ? `nothing to load yet, the works have made no ${product}${short ? ` (they need ${short})` : ""}`
      : `nothing to load yet, the yard has no ${product}`;
  }
  if (stop.freight === "unload" && aboard) {
    // As the simulation does: an interchange takes metal whole, anything else goes into the yard while there is room.
    const sold = (aboard === "iron" || aboard === "steel") && world.isInterchange(station);
    if (!sold && station.stock[aboard] >= STOCKPILE_CAPACITY) return `the yard is full, so ${train.cargo} t of ${cargoName(aboard)} stays aboard`;
    return `${sold ? "selling" : "unloading"} ${cargoName(aboard)}`;
  }
  return null;
}
