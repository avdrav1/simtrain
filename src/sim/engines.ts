/**
 * Every train is led by an engine of its own: a number, a name, when and where it was built and the
 * miles it has run. It is flavour only: nothing in the simulation reads it, so it never changes how a
 * game plays out. A new model is a new engine; an overhaul keeps the old one.
 */
import { mapSalt } from "./requests";
import type { Train } from "./train";
import { roll } from "./wear";
import { NAME_MAX, type World } from "./world";

export interface Engine {
  /** Its number, never reused on a map. */
  no: number;
  name: string;
  /** Game time it was built. */
  since: number;
  /** The town it was built at, if known. */
  home: number | null;
  /** Miles run: a tile of track is a mile. */
  miles: number;
}

/** Miles that make an engine a Veteran, announced once: an American shuttling with no dwell runs about 17,000 a year. */
export const VETERAN_MILES = 30_000;

/** Names in the style of the period, handed out in turn from a place fixed by the map and the number. */
export const ENGINE_NAMES: readonly string[] = [
  "Pioneer", "Comet", "Rocket", "Meteor", "Atlas", "Samson", "Hercules", "Vulcan", "Titan", "Lion",
  "Tiger", "Eagle", "Falcon", "Hawk", "Swallow", "Antelope", "Buffalo", "Mastodon", "Champion", "Defiance",
  "Enterprise", "Liberty", "Union", "Columbia", "Constitution", "Pathfinder", "Rover", "Ranger", "Wanderer", "Traveller",
  "Courier", "Express", "Herald", "Messenger", "Phoenix", "Pegasus", "Orion", "Jupiter", "Mercury", "Neptune",
  "Saturn", "Vesta", "Juno", "Thunderer", "Lightning", "Whirlwind", "Tornado", "Firefly", "Spitfire", "Ironsides",
  "Yankee", "General", "Governor", "Senator", "Highlander", "Mountaineer",
];

/**
 * A name for engine `no`, fixed by the map and the number: now and then "City of <its home town>",
 * otherwise the first of ENGINE_NAMES from a place of its own that no engine on the map has.
 */
export function nameEngine(world: World, no: number, home: number | null): string {
  const h = Math.floor(roll(mapSalt(world) ^ no, 0) * 2 ** 32);
  const held = new Set(world.trains.map((t) => t.engine.name));
  const town = home === null ? undefined : world.towns.find((t) => t.id === home);
  if (town && h % 3 === 0) {
    const city = `City of ${town.name}`;
    if (!held.has(city) && city.length <= NAME_MAX) return city;
  }
  const start = h % ENGINE_NAMES.length;
  for (let k = 0; k < ENGINE_NAMES.length; k++) {
    const name = ENGINE_NAMES[(start + k) % ENGINE_NAMES.length]!;
    if (!held.has(name)) return name;
  }
  return `${ENGINE_NAMES[start]} ${no}`;
}

/** Puts a new engine at the head of `train`, built now at `home`. */
export function issueEngine(world: World, train: Train, home: number | null): void {
  const no = world.nextEngineNo++;
  train.engine = { no, name: nameEngine(world, no, home), since: world.time, home, miles: 0 };
}

/** "No. 7 Comet". */
export function engineLabel(e: Engine): string {
  return `No. ${e.no} ${e.name}`;
}

export function isVeteran(e: Engine): boolean {
  return e.miles >= VETERAN_MILES;
}

/** Miles as shown: "31,240". */
export function formatMiles(miles: number): string {
  return Math.floor(miles).toLocaleString("en-US");
}

/** Miles with their word: "1 mile", "31,240 miles". */
export function milesText(miles: number): string {
  const shown = formatMiles(miles);
  return `${shown} ${shown === "1" ? "mile" : "miles"}`;
}
