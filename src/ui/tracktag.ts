import type { Train } from "../sim/train";
import type { RailKind, TrackQuote, World } from "../sim/world";
import { formatMoney, formatShortMoney } from "./format";

/** The key that switches the Track tool between plain and Level track (L is the Land tool's). */
export const LEVEL_KEY = "e";

/** A Track drag's cheapest route and, where there is one worth showing, the route that keeps off hills (see Controller.dragPlans). */
export interface TrackPlans {
  cheapest: Array<[number, number]>;
  level: Array<[number, number]> | null;
}

/** Parts of a bill smaller than this share of it go into "other". */
const SMALL_PART = 0.05;
/** The most parts named on the tag's second line, "other" included. */
const MAX_PARTS = 3;

/** Game minutes of climbing, to the nearest half minute and at least half a minute. */
function halfMinutes(minutes: number): string {
  const rounded = Math.max(0.5, Math.round(minutes * 2) / 2);
  return `${rounded} min`;
}

/**
 * The price tag beside a Track drag, at most three lines: the whole price, first, since the touch Build bar shows that line;
 * then the big parts of the bill in short money ("bridge ×3 $90k · hills ×4 $16k · track $40k") where it is more than plain
 * track; then the upkeep, how long its hills hold a train up ("still" when Level track couldn't keep off them), and `extra`
 * (the level way's price). Null where money doesn't count. The hills are said in words: the ▲ marks on the line are drawn,
 * not written.
 */
export function trackTag(world: World, quote: TrackQuote, extra = "", still = false): string | null {
  if (world.money === null) return null;
  const lines = [formatMoney(quote.cost)];
  const parts: Array<{ text: string; amount: number }> = [
    { text: `bridge ×${quote.bridgeSpans}`, amount: quote.bridge },
    { text: `tunnel ×${quote.tunnelTiles}`, amount: quote.tunnel },
    { text: `hills ×${quote.newHillTiles}`, amount: quote.hills },
    { text: "track", amount: quote.track },
    { text: "ground", amount: quote.ground },
  ].filter((p) => p.amount > 0);
  if (parts.some((p) => p.text !== "track")) {
    const big = parts.filter((p) => p.amount >= quote.cost * SMALL_PART);
    const room = big.length < parts.length || big.length > MAX_PARTS ? MAX_PARTS - 1 : MAX_PARTS;
    const named = big.slice(0, room);
    const other = parts.filter((p) => !named.includes(p)).reduce((sum, p) => sum + p.amount, 0);
    const shown = named.map((p) => `${p.text} ${formatShortMoney(p.amount)}`);
    if (other > 0) shown.push(`other ${formatShortMoney(other)}`);
    lines.push(shown.join(" · "));
  }
  const last: string[] = [];
  if (quote.upkeep > 0) last.push(`+${formatMoney(quote.upkeep)} a day to keep`);
  if (quote.hillTiles > 0) last.push(`${still ? "still " : ""}${quote.hillTiles} hill${quote.hillTiles > 1 ? "s" : ""}: +${halfMinutes(world.hillDelay(quote.hillTiles))} each way`);
  if (extra) last.push(extra);
  if (last.length > 0) lines.push(last.join(" · "));
  return lines.join("\n");
}

/**
 * What the tag says about going round the hills: in Track mode, what the level way costs more ("level way +$38k"), and in
 * Level mode whether hills are left that it couldn't keep off (`still`). Nothing when the cheapest way lays onto no new hill,
 * or, in Track mode, when there is no level way over fewer hills.
 */
export function levelNote(world: World, plans: TrackPlans, levelMode: boolean, rail: RailKind): { extra: string; still: boolean } {
  const cheapest = world.trackQuote(plans.cheapest, rail);
  const none = { extra: "", still: false };
  if (cheapest.newHillTiles === 0) return none;
  if (levelMode) return { extra: "", still: (plans.level ? world.trackQuote(plans.level, rail) : cheapest).hillTiles > 0 };
  if (!plans.level) return none;
  const more = world.trackQuote(plans.level, rail).cost - cheapest.cost;
  return { extra: `level way ${more >= 0 ? "+" : ""}${formatShortMoney(more)}`, still: false };
}

/** A train panel's line on the hills its line climbs, "▲ 6 hill tiles on its line: about +4 min a round trip"; empty with none, and for the railway's trains. */
export function trainHillsText(world: World, train: Train): string {
  const { tiles, minutes } = world.lineHills(train);
  if (tiles === 0) return "";
  return `▲ ${tiles} hill tile${tiles > 1 ? "s" : ""} on its line: about +${Math.max(1, Math.round(minutes))} min a round trip`;
}
