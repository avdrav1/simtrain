/** Maps and measures shared by the catchment tests (catchment*.test.ts). */
import { dailySeed } from "../src/leaderboard/shared";
import { CAMPAIGN, createCampaignLevel, createMission } from "../src/sim/campaign";
import { FACTORY_CATCHMENT, FACTORY_SIZE, distanceToFactory } from "../src/sim/industry";
import { createRun } from "../src/sim/run";
import { serializeWorld } from "../src/sim/save";
import { MAP_SIZES, MAP_SIZE_NAMES, createScenario, createShowcase } from "../src/sim/scenario";
import { INTERCHANGE_REACH, type World } from "../src/sim/world";

/** Chebyshev distance from `tile` to (x, y): how far squares and reaches are measured. */
export const cheb = (world: World, tile: number, x: number, y: number) =>
  Math.max(Math.abs((tile % world.width) - x), Math.abs(Math.floor(tile / world.width) - y));

/**
 * The maps whose generation a town's catchment must not change, by name, for the determinism check
 * in catchment-generation.test.ts. The fixture (fixtures/catchment-hashes.json) holds what master made
 * of each before catchments grew.
 */
export function catchmentMaps(): Array<{ name: string; developed: boolean; make: () => World }> {
  const maps: Array<{ name: string; developed: boolean; make: () => World }> = [];
  for (const size of MAP_SIZE_NAMES) {
    for (let seed = 1; seed <= 5; seed++) maps.push({ name: `scenario ${size} ${seed}`, developed: false, make: () => createScenario(seed, MAP_SIZES[size]) });
  }
  for (const size of ["normal", "huge"] as const) {
    for (const seed of [2, 3]) {
      for (const developed of [false, true]) {
        maps.push({ name: `showcase ${developed ? "developed" : "plain"} ${size} ${seed}`, developed, make: () => createShowcase(seed, MAP_SIZES[size], developed).world });
      }
    }
  }
  CAMPAIGN.forEach((_, i) => maps.push({ name: `campaign ${i + 1}`, developed: false, make: () => createCampaignLevel(i) }));
  maps.push({ name: "mission steel", developed: false, make: () => createMission("steel") });
  maps.push({ name: "daily 2026-10-07", developed: false, make: () => createRun(dailySeed("2026-10-07"), { daily: "2026-10-07" }) });
  return maps;
}

/** Each station's id, town and name: what a grown catchment may change on a developed showcase. */
export function stationTowns(world: World): Array<[number, number | null, string]> {
  return [...world.stations.values()].map((s) => [s.id, s.townId, s.name]);
}

/**
 * A hash of the saved world. On a developed showcase the stations' towns and names are left out,
 * since a grown square may adopt a spare station there; everything else must match master.
 */
export async function mapHash(world: World, developed: boolean): Promise<string> {
  const data = serializeWorld(world);
  const stations = developed ? data.stations.map(({ townId: _t, name: _n, ...rest }) => rest) : data.stations;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({ ...data, stations })));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Every 3-tile platform, both ways, with a tile in reach of a factory (open or closed) or a depot. */
export function platformsByFactoriesAndDepots(world: World): number[][] {
  const out: number[][] = [];
  const platforms = (x0: number, y0: number, x1: number, y1: number, inReach: (tile: number) => boolean) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        for (const axis of ["x", "y"] as const) {
          const tiles = world.stationTiles(x, y, axis);
          if (tiles && tiles.some(inReach)) out.push(tiles);
        }
      }
    }
  };
  for (const f of world.factories) {
    const r = FACTORY_CATCHMENT + 1;
    platforms(f.x - r, f.y - r, f.x + FACTORY_SIZE - 1 + r, f.y + FACTORY_SIZE - 1 + r, (t) => distanceToFactory(f.x, f.y, t % world.width, Math.floor(t / world.width)) <= FACTORY_CATCHMENT);
  }
  for (const depot of world.depots()) {
    for (const d of depot.tiles) {
      const [dx, dy] = [d % world.width, Math.floor(d / world.width)];
      const r = INTERCHANGE_REACH + 1;
      platforms(dx - r, dy - r, dx + r, dy + r, (t) => cheb(world, t, dx, dy) <= INTERCHANGE_REACH);
    }
  }
  return out;
}

/** Every map size on seeds 1-10, the campaign and the steel mission, by name: grown full, the hardest test of the squares' caps. */
export function grownMaps(): Array<[string, () => World]> {
  const maps: Array<[string, () => World]> = [];
  for (const size of MAP_SIZE_NAMES) for (let seed = 1; seed <= 10; seed++) maps.push([`${size} ${seed}`, () => createScenario(seed, MAP_SIZES[size])]);
  CAMPAIGN.forEach((_, i) => maps.push([`campaign ${i + 1}`, () => createCampaignLevel(i)]));
  maps.push(["mission steel", () => createMission("steel")]);
  return maps;
}

/** Every town of `world` grown until it is full. */
export function growAll(world: World): void {
  for (const town of world.towns) world.developTown(town, 10_000);
}

/**
 * The names of the stations `world` gives to a town as squares grow (World.adoptStations), from now on:
 * a reference play builds what it always did only if none of its stations is taken in.
 */
export function adoptionsOf(world: World): string[] {
  const adopted: string[] = [];
  const adopt = world.adoptStations.bind(world);
  world.adoptStations = (announce) => {
    const stations = adopt(announce);
    adopted.push(...stations.map((s) => s.name));
    return stations;
  };
  return adopted;
}
