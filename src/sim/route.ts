import { type Dir, bit, edgesOf, opposite } from "./dir";

/**
 * One tile's worth of travel: the train enters `tile` through edge `entry` and leaves through `exit`.
 * A train's position is always "some way along a segment".
 */
export interface Seg {
  tile: number;
  entry: Dir;
  exit: Dir;
}

/** The slice of world state routing needs; keeps route search independent of the World class. */
export interface TrackView {
  readonly width: number;
  readonly height: number;
  readonly track: Uint8Array;
  readonly stationOf: Int32Array;
  /** The railway's main line: only its own trains run along it; others may only cross it. */
  readonly mainLine: ReadonlySet<number>;
  neighbor(tile: number, d: Dir): number;
}

/**
 * Edges a train entering through `entry` may leave by. At a dead end (no other edge) the train may
 * run on to the far edge of the tile, which is what lets a terminus platform or buffer stop be reached.
 */
export function exitsFrom(mask: number, entry: Dir): Dir[] {
  const exits = edgesOf(mask).filter((d) => d !== entry);
  return exits.length > 0 ? exits : [opposite(entry)];
}

export function segIsValid(view: TrackView, seg: Seg): boolean {
  const mask = view.track[seg.tile] ?? 0;
  return (mask & bit(seg.entry)) !== 0 && exitsFrom(mask, seg.entry).includes(seg.exit);
}

/**
 * Segments reachable directly after `seg`, for the railway's own train (`railway`) or any other.
 * Where track crosses the main line, every train goes straight over; other than that the railway's
 * train never leaves the main line and no other train ever joins it.
 */
export function successors(view: TrackView, seg: Seg, railway = false): Seg[] {
  const next = view.neighbor(seg.tile, seg.exit);
  if (next < 0) return [];
  const entry = opposite(seg.exit);
  const mask = view.track[next] ?? 0;
  if ((mask & bit(entry)) === 0) return [];
  const onMain = view.mainLine.has(next);
  if (railway !== onMain && !(onMain && mask === 0b1111)) return [];
  if (onMain && mask === 0b1111) return [{ tile: next, entry, exit: opposite(entry) }];
  return exitsFrom(mask, entry).map((exit) => ({ tile: next, entry, exit }));
}

/** A train whose head finishes `seg` is berthed at `stationId`: on the platform, facing out of its end. */
export function isBerth(view: TrackView, seg: Seg, stationId: number): boolean {
  if (view.stationOf[seg.tile] !== stationId) return false;
  const beyond = view.neighbor(seg.tile, seg.exit);
  return beyond < 0 || view.stationOf[beyond] !== stationId;
}

/** One step of a planned route: enter the next segment, or stop and change ends. */
export type RouteStep = Seg | "reverse";

export function flip(seg: Seg): Seg {
  return { tile: seg.tile, entry: seg.exit, exit: seg.entry };
}

/**
 * Where a train may change ends without being told to: at the end of any platform, or at a buffer stop.
 * Reversing anywhere else would mean stopping on plain line, which trains here never do unprompted.
 */
function canReverseAt(view: TrackView, seg: Seg, railway: boolean): boolean {
  const station = view.stationOf[seg.tile]!;
  return (station >= 0 && isBerth(view, seg, station)) || successors(view, seg, railway).length === 0;
}

interface Node {
  /** Segments under the train, head first, with the head at the end of body[0]. */
  body: Seg[];
  step: RouteStep | null;
  prev: number | null;
}

/**
 * Shortest route that leaves the train berthed at `stationId`, given the segments under it now
 * (head first, head at the end of body[0]). Empty: already berthed. null: unreachable.
 *
 * Reversing swaps head and tail, so where the train ends up depends on its length; that is why the
 * search carries each state's body rather than just the head segment. Every step counts as one, so
 * BFS gives the shortest route, and forward moves are queued before reversals so ties go forward.
 */
export function findRoute(
  view: TrackView,
  body: readonly Seg[],
  stationId: number,
  mayReverseNow: boolean,
  railway = false,
  /** Tiles to route round, such as track other trains stand on. */
  avoid?: (tile: number) => boolean,
): RouteStep[] | null {
  const start = body[0]!;
  if (isBerth(view, start, stationId)) return [];
  const key = (s: Seg) => s.tile * 4 + s.exit;
  const nodes: Node[] = [{ body: [...body], step: null, prev: null }];
  const seen = new Set<number>([key(start)]);
  for (let i = 0; i < nodes.length; i++) {
    const current = nodes[i]!;
    const head = current.body[0]!;
    const next: Node[] = successors(view, head, railway)
      .filter((seg) => !avoid?.(seg.tile))
      .map((seg) => ({
      body: [seg, ...current.body.slice(0, -1)],
      step: seg,
      prev: i,
    }));
    if (i === 0 ? mayReverseNow : canReverseAt(view, head, railway)) {
      next.push({ body: current.body.map(flip).reverse(), step: "reverse", prev: i });
    }
    for (const node of next) {
      const k = key(node.body[0]!);
      if (seen.has(k)) continue;
      seen.add(k);
      nodes.push(node);
      if (isBerth(view, node.body[0]!, stationId)) {
        const route: RouteStep[] = [];
        for (let cursor: Node = node; cursor.prev !== null; cursor = nodes[cursor.prev]!) route.push(cursor.step!);
        return route.reverse();
      }
    }
  }
  return null;
}

/**
 * The nearest place a train can run on to, without changing ends, where it stands clear of every
 * tile `keepClear` says another train needs: the route there, or null if there is none. `length`
 * is how many tiles under it must be clear, the head's first. It never runs onto a tile `blocked`
 * says it can't, such as one another train stands on.
 */
export function findClearing(
  view: TrackView,
  body: readonly Seg[],
  keepClear: (tile: number) => boolean,
  length: number,
  railway = false,
  blocked: (tile: number) => boolean = () => false,
): RouteStep[] | null {
  const key = (s: Seg) => s.tile * 4 + s.exit;
  const nodes: Node[] = [{ body: [...body], step: null, prev: null }];
  const seen = new Set<number>([key(body[0]!)]);
  for (let i = 0; i < nodes.length; i++) {
    const current = nodes[i]!;
    if (i > 0 && current.body.every((s) => !keepClear(s.tile))) {
      const route: RouteStep[] = [];
      for (let cursor: Node = current; cursor.prev !== null; cursor = nodes[cursor.prev]!) route.push(cursor.step!);
      return route.reverse();
    }
    for (const seg of successors(view, current.body[0]!, railway)) {
      if (seen.has(key(seg)) || blocked(seg.tile)) continue;
      seen.add(key(seg));
      nodes.push({ body: [seg, ...current.body].slice(0, length), step: seg, prev: i });
    }
  }
  return null;
}
