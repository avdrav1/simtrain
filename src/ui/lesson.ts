/**
 * Each map's lesson: a few tips about the one thing it teaches, each shown once it matters and gone
 * for good once the player has done what it says. Worked out from the map as it stands, like the
 * checklist (objectives.ts). The first campaign map teaches with the checklist instead; the steel
 * mission and the campaign's other maps each have a lesson here.
 */
import { CAMPAIGN } from "../sim/campaign";
import { factoryCargo } from "../sim/industry";
import type { Train } from "../sim/train";
import type { Station, World } from "../sim/world";

export type TipId = "stations" | "train" | "sell" | "stops" | "cars" | "borrow" | "bridge" | "freightStations" | "freightTrain" | "second" | "loop" | "ring" | "more" | "signals";

export interface Tip {
  id: TipId;
  title: string;
  text: string;
  /** Whether it matters yet: each follows from the one before. */
  relevant: boolean;
  done: boolean;
}

/** A map's tips, and the name its tips go by in play statistics ("steel-train", "map4-loop"). */
export interface Lesson {
  key: string;
  tips: Tip[];
}

/** Freight stations collecting from a factory that makes one of `cargoes`. */
function yardsFor(world: World, ...cargoes: string[]): Station[] {
  return [...world.stations.values()].filter((s) => {
    const factory = s.factoryId === null ? undefined : world.factories[s.factoryId - 1];
    return s.kind === "freight" && factory !== undefined && cargoes.includes(factoryCargo(factory, world));
  });
}

function playerTrains(world: World, kind: Train["kind"]): Train[] {
  return world.trains.filter((t) => !t.railway && t.kind === kind);
}

/** Whether a freight train of the player's loads at a station `from` accepts and unloads at one `to` accepts. */
function runs(world: World, from: (id: number) => boolean, to: (id: number) => boolean): boolean {
  return playerTrains(world, "freight").some(
    (t) => t.stops.some((s) => s.freight === "load" && from(s.stationId)) && t.stops.some((s) => s.freight === "unload" && to(s.stationId)),
  );
}

/** The steel works' lesson, up to making metal (the Coal and ore map), or on to selling it (the steel mission). */
function worksTips(world: World, sell: boolean): Tip[] {
  const works = new Set(yardsFor(world, "steel", "iron").filter((s) => world.worksOf(s)).map((s) => s.id));
  const coal = yardsFor(world, "coal");
  const ore = yardsFor(world, "ore");
  const mines = new Set([...coal, ...ore].map((s) => s.id));
  const stations = works.size > 0 && coal.length > 0 && ore.length > 0;
  const made = (world.goal?.steel?.made ?? 0) > 0;
  const fed = runs(world, (id) => mines.has(id), (id) => works.has(id));
  const tips: Tip[] = [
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
  ];
  if (!sell) return tips;
  tips.push({
    id: "sell",
    title: "Sell the steel",
    text: "The works are making steel. It piles up in their yard, and once the yard is full whatever more they make is wasted and doesn't count. Tap the works to see who buys steel; the eastern market, by the Main Line Depot, pays best. Load at the works, Unload at a buyer.",
    relevant: made,
    done: runs(
      world,
      (id) => works.has(id),
      (id) => {
        const s = world.stations.get(id);
        return s !== undefined && (s.townId !== null || world.isInterchange(s));
      },
    ),
  });
  return tips;
}

/** Full trains: one train calling at many towns, and longer trains. */
function ridersTips(world: World): Tip[] {
  const trains = playerTrains(world, "passenger");
  return [
    {
      id: "stops",
      title: "Call at every town",
      text: "Riders go from any town on a train's stops to any other, so one train can serve several towns. Build a station in each town, then give a train three or more of them as stops: + Add stop in its timetable.",
      relevant: true,
      done: trains.some((t) => new Set(t.stops.map((s) => s.stationId)).size >= 3),
    },
    {
      id: "cars",
      title: "Longer trains",
      text: "A full train leaves riders behind. Before you buy, set Cars per new train to 2 or 3 in the bar under the toolbar; each car adds seats, for a little more running cost.",
      relevant: trains.length > 0,
      done: trains.some((t) => t.cars >= 2),
    },
  ];
}

/** Across the water: borrowing for a bridge. */
function bridgeTips(world: World): Tip[] {
  let bridged = false;
  for (let t = 0; t < world.track.length && !bridged; t++) bridged = world.track[t] !== 0 && world.terrain[t] === "water" && !world.mainLine.has(t);
  return [
    {
      id: "borrow",
      title: "Borrow for the bridge",
      text: "The island town needs a bridge, and bridges cost far more than track: more than you have. Tap your money, then Borrow. Pay it back from there once the fares come in; finishing with no loan is a star.",
      relevant: true,
      done: world.loan > 0 || bridged,
    },
    {
      id: "bridge",
      title: "Bridge the water",
      text: "Drag track across the water from bank to bank: it bridges it, in a straight line. The price shows while you drag.",
      relevant: true,
      done: bridged,
    },
  ];
}

/** Building materials: freight from a sawmill or quarry to a town. */
function freightTips(world: World): Tip[] {
  const sources = new Set(yardsFor(world, "timber", "stone").map((s) => s.id));
  const towns = new Set([...world.stations.values()].filter((s) => s.kind === "freight" && s.townId !== null).map((s) => s.id));
  const stations = sources.size > 0 && towns.size > 0;
  return [
    {
      id: "freightStations",
      title: "Freight stations",
      text: "Towns build with timber and stone. Pick Station, then Freight station: build one inside the orange outline of a sawmill or quarry, and one in a town.",
      relevant: true,
      done: stations,
    },
    {
      id: "freightTrain",
      title: "A freight train",
      text: "Lay track between them, then open Trains and Buy a train: Freight. In its timetable, Load at the factory and Unload in the town. The town pays by the tonne, more the further it came, and builds with it.",
      relevant: stations,
      done: runs(world, (id) => sources.has(id), (id) => towns.has(id)),
    },
  ];
}

/** Sharing the line: more trains on one line, passing at a loop. */
function loopTips(world: World): Tip[] {
  const lines = trainsByLine(world);
  const shared = lines.filter((trains) => trains.length >= 2);
  return [
    {
      id: "second",
      title: "A second train on the line",
      text: "One train comes round too seldom, and riders give up waiting. Open your train and press Copy, other way: a second train runs the same stops from the far end.",
      relevant: lines.length > 0,
      done: shared.length > 0,
    },
    {
      id: "loop",
      title: "A passing loop",
      text: "Two trains facing each other on single track can't pass. Pick Track, choose Passing loop in the bar below the tools, and drag along a straight stretch of the line about halfway: it lays a second track beside it, joined at both ends. Each train waits there for the other, then goes on. If two trains are already stuck, open one and press Add a passing loop.",
      relevant: shared.length > 0,
      // Passed: every train sharing the line has got riders through, so none is stuck behind another.
      done: shared.some((trains) => trains.every((t) => t.carried > 0)),
    },
  ];
}

/** Passenger trains on the same round of stations, keyed by that round. */
function trainsByLine(world: World): Train[][] {
  const lines = new Map<string, Train[]>();
  for (const t of playerTrains(world, "passenger")) {
    if (t.stops.length < 2) continue;
    const key = [...new Set(t.stops.map((s) => s.stationId))].sort((a, b) => a - b).join(",");
    lines.set(key, [...(lines.get(key) ?? []), t]);
  }
  return [...lines.values()];
}

/** Every half hour: a ring through every town, more trains round it, and signals so they can follow each other. */
function ringTips(world: World): Tip[] {
  const everyTown = (t: Train) => new Set(t.stops.map((s) => world.stations.get(s.stationId)?.townId).filter((id) => id != null)).size >= world.towns.length;
  const ring = playerTrains(world, "passenger").some(everyTown);
  const lines = trainsByLine(world).filter((trains) => trains.some(everyTown));
  const most = Math.max(0, ...lines.map((trains) => trains.length));
  return [
    {
      id: "ring",
      title: "A ring line",
      text: "Put a station in each town, then lay track from one to the next and on round to the first again. A train calling at each town in turn goes the same way round, so it never meets another head-on.",
      relevant: true,
      done: ring,
    },
    {
      id: "more",
      title: "A train every half hour",
      text: "One train takes about two hours to go round, and only riders who get a train within half an hour count. Open your train and press Copy train to put more trains on the ring.",
      relevant: ring,
      done: most >= 3,
    },
    {
      id: "signals",
      title: "Signals",
      text: "Without signals, a stretch between two stations holds one train, so a third train on the ring gets them stuck. Pick Signal and click straight track along each stretch, every 10 tiles or so: trains going the same way then follow each other, a signal apart.",
      relevant: most >= 2,
      // Passed: three or more trains round the ring with signals, every one of them carrying riders.
      done: world.signals.size > 0 && lines.some((trains) => trains.length >= 3 && trains.every((t) => t.carried > 0)),
    },
  ];
}

/** The campaign's lessons, map by map; the first map teaches with the checklist. Kept in step with CAMPAIGN. */
const CAMPAIGN_LESSONS: ReadonlyArray<((world: World) => Tip[]) | null> = [null, ridersTips, bridgeTips, freightTips, loopTips, (world) => worksTips(world, false), ringTips];

/** The lesson for the map being played, or null where there is none (games, runs, the first campaign map). */
export function lessonFor(world: World): Lesson | null {
  if (world.mission) return { key: world.mission, tips: worksTips(world, true) };
  const level = world.campaign?.level;
  const tips = level === undefined || CAMPAIGN[level] === undefined ? null : CAMPAIGN_LESSONS[level];
  return tips ? { key: `map${level! + 1}`, tips: tips(world) } : null;
}
