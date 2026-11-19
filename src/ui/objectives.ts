import { DIRS, bit } from "../sim/dir";
import { offers } from "../sim/campaign";
import { operatingProfit, serviceOf } from "../sim/economy";
import { exitsFrom, findRoute } from "../sim/route";
import type { TrainKind } from "../sim/train";
import type { Station, World } from "../sim/world";

/** What a checklist step's button does; the HUD carries it out. */
export type StepAction =
  | { kind: "tool"; tool: "station"; stationKind: "passenger" | "freight" }
  | { kind: "tool"; tool: "track" }
  | { kind: "tool"; tool: "train"; trainKind: TrainKind }
  | { kind: "train"; trainId: number };

export interface Step {
  id: string;
  title: string;
  /** How to do it, shown while this is the step to work on. */
  detail: string;
  done: boolean;
  action: { label: string; do: StepAction } | null;
  /** The train this step is about, so the HUD can say what it is doing. */
  trainId?: number | undefined;
}

export interface Objectives {
  /** Steps that lead to the first two towns being connected, then the rest. */
  steps: Step[];
  /** Making the railway pay: shown once the first line runs, where there is money at all. */
  profit: Step | null;
  /** Optional steps, listed apart under Bonus: freight and town growth (where the map offers freight), and good passenger service. */
  bonus: Step | null;
  service: Step;
}

/** A bonus step named as one, where it is said away from its Bonus heading: "Bonus: good service". */
export function bonusTitle(step: Step): string {
  return `Bonus: ${step.title.toLowerCase()}`;
}

/** Stations the player built, not the railway's depot or the map exits. */
export function playerStations(world: World): Station[] {
  const railway = new Set(world.trains.filter((t) => t.railway).flatMap((t) => t.stops.map((s) => s.stationId)));
  return [...world.stations.values()].filter((s) => s.kind !== "exit" && !railway.has(s.id));
}

/**
 * Whether a train standing on `from` could run to `to`, by the same rules trains route by: straight
 * over the main line where track crosses it, and changing ends only at a platform end or buffer stop.
 * Tiles merely touching isn't enough, or the step ticks for track the train then can't use.
 */
export function routable(world: World, from: Station, to: Station): boolean {
  for (const tile of from.tiles) {
    const mask = world.track[tile] ?? 0;
    for (const entry of DIRS) {
      if ((mask & bit(entry)) === 0) continue;
      for (const exit of exitsFrom(mask, entry)) {
        if (findRoute(world, [{ tile, entry, exit }], to.id, true) !== null) return true;
      }
    }
  }
  return false;
}

/** Two stations of one kind serving different towns, joined by track a train can run on, if there are any. */
function joinedPair(world: World, stations: Station[]): [Station, Station] | null {
  for (const a of stations) {
    for (const b of stations) {
      if (a.id >= b.id || a.kind !== b.kind || a.townId === null || b.townId === null || a.townId === b.townId) continue;
      if (routable(world, a, b)) return [a, b];
    }
  }
  return null;
}

/**
 * The goal as a checklist: the first steps walk a new player through connecting two towns, and the
 * last one counts every town. Each step is worked out from the world as it stands, so building,
 * demolishing or loading a game moves the checklist with it. Once two towns are connected the
 * walkthrough steps stay ticked.
 */
export function objectives(world: World): Objectives {
  const goal = world.goal;
  const total = world.towns.length;
  const connected = goal?.connected.length ?? 0;
  const started = connected >= 2;
  const stations = playerStations(world);
  const townStations = stations.filter((s) => s.townId !== null);
  const servedTowns = new Set(townStations.map((s) => s.townId));
  const pair = joinedPair(world, townStations);
  const trains = world.trains.filter((t) => !t.railway);
  const townOf = (stationId: number) => world.stations.get(stationId)?.townId ?? null;
  const townsCalledAt = (stops: ReadonlyArray<{ stationId: number }>) =>
    new Set(stops.map((s) => townOf(s.stationId)).filter((id) => id !== null)).size;
  const runner = trains.find((t) => townsCalledAt(t.stops) >= 2);
  const kind = pair?.[0].kind === "freight" ? "freight" : "passenger";

  const steps: Step[] = [
    {
      id: "station",
      title: "Build a station in a town",
      detail: "Pick Station, then tap inside the outline round a town to put down a 3-tile platform.",
      done: started || servedTowns.size >= 1,
      action: { label: "Station tool", do: { kind: "tool", tool: "station", stationKind: "passenger" } },
    },
    {
      id: "second",
      title: "Build a station in a second town",
      detail: "The pointer shows the town cheapest to link to the first one by track.",
      done: started || servedTowns.size >= 2,
      action: { label: "Station tool", do: { kind: "tool", tool: "station", stationKind: "passenger" } },
    },
    {
      id: "track",
      title: "Lay track between the two stations",
      detail:
        "Pick Track and drag from one station to the other. The track takes the cheapest way round houses, woods and hills; drag in shorter pieces to choose your own way. Trains only turn back at the ends of a platform or track.",
      done: started || pair !== null,
      action: { label: "Track tool", do: { kind: "tool", tool: "track" } },
    },
    {
      id: "train",
      title: "Put a train on a station",
      detail: `Open Trains, press Buy a train and tap one of the stations. A ${kind} train suits ${kind} stations; one car is enough for the goal.`,
      done: started || trains.length > 0,
      action: { label: "Buy a train", do: { kind: "tool", tool: "train", trainKind: kind } },
    },
    {
      id: "timetable",
      title: "Give it stops in both towns",
      detail: "Tap the train to open its timetable, then use + Add stop until it calls at both stations.",
      done: started || runner !== undefined,
      action: trains[0] ? { label: `Open ${trains[0].name}`, do: { kind: "train", trainId: trains[0].id } } : null,
      trainId: trains[0]?.id,
    },
    {
      id: "run",
      title: "Run it from one town to the other",
      detail: "Two towns count as connected when the train arrives at one having last called at the other.",
      done: started,
      action: runner ? { label: `Open ${runner.name}`, do: { kind: "train", trainId: runner.id } } : null,
      trainId: runner?.id,
    },
    {
      id: "all",
      title: `Connect every town (${connected}/${total})`,
      detail: goal
        ? `A town counts once one of your trains runs between it and another town; track alone isn't enough. Get all ${total} counted before the end of ${world.dayName(goal.deadlineDay)}. Tap a town below to look at it.`
        : "",
      done: total > 0 && connected === total,
      action: null,
    },
  ];

  const growing = trains.some(
    (t) =>
      t.kind === "freight" &&
      t.stops.some((s) => s.freight === "unload" && world.stations.get(s.stationId)?.kind === "freight" && townOf(s.stationId) !== null),
  );
  const bonus: Step | null = offers(world, "freight")
    ? {
        id: "grow",
        title: "Grow a town",
        detail:
          "Build a freight station in a town and one beside a factory or the railway's depot, join them with track, then run a freight train that loads there and unloads at the town. Towns build with what you bring.",
        done: growing,
        action: { label: "Freight station", do: { kind: "tool", tool: "station", stationKind: "freight" } },
      }
    : null;
  const profit: Step | null =
    world.money === null
      ? null
      : {
          id: "profit",
          title: "Turn a profit",
          detail:
            "Earn more in fares and freight than your trains, track and stations cost in a day. Tap your money to see the books; more riders come from bigger, well-served towns.",
          done: operatingProfit(world.ledger.yesterday) > 0,
          action: null,
        };
  const service: Step = {
    id: "service",
    title: "Good service",
    detail:
      "Get a town's service rating to Good: trains often enough, with seats enough, that its riders hardly wait. Tap a town's houses to see how it is doing.",
    done: world.towns.some((t) => serviceOf(t.rating) === "good"),
    action: null,
  };
  return { steps, profit, bonus, service };
}
