import { z } from "zod";
import { DIRS, bit, edgesOf, opposite } from "./dir";
import type { RouteStep, Seg } from "./route";
import type { Terrain } from "./terrain";
import { MAX_CARS, type Train } from "./train";
import { type Result, STATION_LENGTH, type Station, World, axisOf } from "./world";

/**
 * Save files are plain JSON. `version` changes whenever the shape does; older versions are refused
 * with a clear message rather than half-loaded, because a misread save silently corrupts a game.
 */
export const SAVE_FORMAT = "simtrain-save";
export const SAVE_VERSION = 1;

const TERRAIN_CODE: Record<Terrain, string> = { grass: "g", water: "w", forest: "f" };
const TERRAIN_BY_CODE: Record<string, Terrain> = { g: "grass", w: "water", f: "forest" };

const dir = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const tile = z.number().int().nonnegative();
const seg = z.tuple([tile, dir, dir]);
const minutes = z.number().finite().nonnegative();

const saveSchema = z.object({
  format: z.literal(SAVE_FORMAT),
  version: z.number().int(),
  width: z.number().int().min(1).max(512),
  height: z.number().int().min(1).max(512),
  terrain: z.string().regex(/^[gwf]*$/),
  track: z.string().regex(/^[0-9a-f]*$/),
  time: minutes,
  nextStationId: z.number().int().positive(),
  nextTrainId: z.number().int().positive(),
  money: z.number().int().nullable(),
  towns: z.array(
    z.object({
      id: z.number().int().positive(),
      name: z.string().min(1).max(80),
      x: z.number().int().nonnegative(),
      y: z.number().int().nonnegative(),
      buildings: z.array(tile),
    }),
  ),
  goal: z
    .object({
      deadlineDay: z.number().int().positive(),
      startingFunds: z.number().int().nonnegative(),
      status: z.enum(["playing", "won", "lost"]),
      connected: z.array(z.number().int().positive()),
      endedAt: minutes.nullable(),
    })
    .nullable(),
  stations: z.array(
    z.object({
      id: z.number().int().positive(),
      name: z.string().min(1).max(80),
      axis: z.enum(["x", "y"]),
      tiles: z.array(tile).length(STATION_LENGTH),
      townId: z.number().int().positive().nullable(),
    }),
  ),
  trains: z.array(
    z.object({
      id: z.number().int().positive(),
      name: z.string().min(1).max(80),
      color: z.number().int().min(0).max(0xffffff),
      cars: z.number().int().min(1).max(MAX_CARS),
      path: z.array(seg).min(1),
      progress: z.number().min(0).max(1),
      stops: z.array(
        z.object({
          stationId: z.number().int().positive(),
          dwell: minutes,
          departures: z.array(z.number().int().min(0).max(1439)),
        }),
      ),
      stopIndex: z.number().int().nonnegative(),
      status: z.enum(["idle", "running", "dwelling", "blocked", "noRoute"]),
      route: z.array(z.union([seg, z.literal("reverse")])),
      departAt: minutes,
      retryAt: minutes,
      blockedBy: z.number().int().positive().nullable(),
      lastTownId: z.number().int().positive().nullable(),
    }),
  ),
});

export type SaveData = z.infer<typeof saveSchema>;

type SegTuple = [number, Seg["entry"], Seg["exit"]];

function segToTuple(s: Seg): SegTuple {
  return [s.tile, s.entry, s.exit];
}

function tupleToSeg([t, entry, exit]: SegTuple): Seg {
  return { tile: t, entry, exit };
}

export function serializeWorld(world: World): SaveData {
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    width: world.width,
    height: world.height,
    terrain: world.terrain.map((t) => TERRAIN_CODE[t]).join(""),
    track: Array.from(world.track, (m) => m.toString(16)).join(""),
    time: world.time,
    nextStationId: world.nextStationId,
    nextTrainId: world.nextTrainId,
    money: world.money,
    towns: world.towns.map((t) => ({ id: t.id, name: t.name, x: t.x, y: t.y, buildings: [...t.buildings] })),
    goal: world.goal ? { ...world.goal, connected: [...world.goal.connected] } : null,
    stations: [...world.stations.values()].map((s) => ({
      id: s.id,
      name: s.name,
      axis: s.axis,
      tiles: [...s.tiles],
      townId: s.townId,
    })),
    trains: world.trains.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      cars: t.cars,
      path: t.path.map(segToTuple),
      progress: t.progress,
      stops: t.stops.map((s) => ({ stationId: s.stationId, dwell: s.dwell, departures: [...s.departures] })),
      stopIndex: t.stopIndex,
      status: t.status,
      route: t.route.map((step) => (step === "reverse" ? step : segToTuple(step))),
      departAt: t.departAt,
      retryAt: t.retryAt,
      blockedBy: t.blockedBy,
      lastTownId: t.lastTownId,
    })),
  };
}

/**
 * Rebuilds a World from untrusted JSON. Beyond the schema it checks the cross-references the
 * simulation relies on (symmetric track, platforms on their own axis, stops naming real stations),
 * since a save that breaks them would fail later in confusing ways instead of now.
 */
export function deserializeWorld(json: unknown): Result<World> {
  const parsed = saveSchema.safeParse(json);
  if (!parsed.success) {
    const header = z.object({ format: z.literal(SAVE_FORMAT), version: z.number() }).safeParse(json);
    if (!header.success) return { ok: false, reason: "This is not a SimTrain save file" };
    if (header.data.version !== SAVE_VERSION) {
      return { ok: false, reason: `Save is version ${header.data.version}; this build reads version ${SAVE_VERSION}` };
    }
    const issue = parsed.error.issues[0];
    const where = issue && issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
    return { ok: false, reason: `Save file is damaged (${where}${issue?.message ?? "invalid"})` };
  }
  const data = parsed.data;
  if (data.version !== SAVE_VERSION) {
    return { ok: false, reason: `Save is version ${data.version}; this build reads version ${SAVE_VERSION}` };
  }
  const damaged = (why: string): Result<World> => ({ ok: false, reason: `Save file is damaged: ${why}` });
  const size = data.width * data.height;
  if (data.terrain.length !== size || data.track.length !== size) return damaged("map size mismatch");

  const world = new World(
    data.width,
    data.height,
    Array.from(data.terrain, (c) => TERRAIN_BY_CODE[c]!),
  );
  const inMap = (t: number) => t < size;

  for (let t = 0; t < size; t++) world.track[t] = parseInt(data.track[t]!, 16);
  for (let t = 0; t < size; t++) {
    for (const d of DIRS) {
      if ((world.track[t]! & bit(d)) === 0) continue;
      const n = world.neighbor(t, d);
      if (n < 0 || (world.track[n]! & bit(opposite(d))) === 0) return damaged("track does not join up");
    }
  }

  for (const [i, t] of data.towns.entries()) {
    if (t.id !== i + 1) return damaged(`town ids out of order`);
    if (world.index(t.x, t.y) < 0 || !t.buildings.every(inMap)) return damaged(`${t.name} is off the map`);
    try {
      world.addTown(t.name, t.x, t.y, t.buildings);
    } catch {
      return damaged(`${t.name} has overlapping houses`);
    }
  }
  const townExists = (id: number | null) => id === null || world.towns.some((t) => t.id === id);

  for (const s of data.stations) {
    if (world.stations.has(s.id) || s.id >= data.nextStationId) return damaged(`bad station id ${s.id}`);
    if (!s.tiles.every(inMap)) return damaged(`${s.name} is off the map`);
    const step = s.axis === "x" ? 1 : data.width;
    const aligned = s.tiles.every((t, i) => i === 0 || t - s.tiles[i - 1]! === step);
    const sameRow = s.axis === "y" || s.tiles.every((t) => Math.floor(t / data.width) === Math.floor(s.tiles[0]! / data.width));
    if (!aligned || !sameRow) return damaged(`${s.name} platform is not straight`);
    if (!townExists(s.townId)) return damaged(`${s.name} belongs to a missing town`);
    const station: Station = { id: s.id, name: s.name, axis: s.axis, tiles: [...s.tiles], townId: s.townId };
    for (const t of station.tiles) {
      if (world.stationOf[t] !== -1) return damaged(`${s.name} overlaps another station`);
      if (edgesOf(world.track[t]!).some((d) => axisOf(d) !== s.axis)) return damaged(`${s.name} has track branching off it`);
      world.stationOf[t] = s.id;
    }
    world.stations.set(s.id, station);
  }

  for (const t of data.trains) {
    if (world.trains.some((o) => o.id === t.id) || t.id >= data.nextTrainId) return damaged(`bad train id ${t.id}`);
    const segs = [...t.path, ...t.route.filter((r) => r !== "reverse")];
    if (!segs.every(([tl]) => inMap(tl))) return damaged(`${t.name} is off the map`);
    if (!t.stops.every((s) => world.stations.has(s.stationId))) return damaged(`${t.name} calls at a missing station`);
    if (t.stops.length > 0 ? t.stopIndex >= t.stops.length : t.stopIndex !== 0) return damaged(`${t.name} timetable`);
    if (!townExists(t.lastTownId)) return damaged(`${t.name} came from a missing town`);
    const train: Train = {
      id: t.id,
      name: t.name,
      color: t.color,
      cars: t.cars,
      path: t.path.map(tupleToSeg),
      progress: t.progress,
      stops: t.stops.map((s) => ({ ...s, departures: [...s.departures] })),
      stopIndex: t.stopIndex,
      status: t.status,
      route: t.route.map((r): RouteStep => (r === "reverse" ? r : tupleToSeg(r))),
      departAt: t.departAt,
      retryAt: t.retryAt,
      blockedBy: t.blockedBy,
      lastTownId: t.lastTownId,
    };
    world.trains.push(train);
  }

  if (data.goal && !data.goal.connected.every((id) => townExists(id))) return damaged("goal names a missing town");
  world.time = data.time;
  world.money = data.money;
  world.goal = data.goal ? { ...data.goal, connected: [...data.goal.connected] } : null;
  world.nextStationId = data.nextStationId;
  world.nextTrainId = data.nextTrainId;
  world.version++;
  return { ok: true, value: world };
}
