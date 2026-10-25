/**
 * Milestones: towns passing sizes, lines carrying their thousandth rider and more, and the company's
 * firsts, recorded the midnight they are reached and announced as news. Kept in World.milestones and
 * saved. A game's records begin with the map as it stands (World.beginRecords), so a town that
 * starts big isn't announced for it.
 */
import { operatingProfit, serviceOf } from "./economy";
import { VETERAN_MILES, engineLabel } from "./engines";
import { MINUTES_PER_DAY } from "./time";
import type { NewsCue, Station, Town, World } from "./world";

export interface Milestone {
  id: string;
  /** Day it was reached; null if already reached when records began. */
  day: number | null;
  text: string;
}

/** Populations a town is announced passing. */
export const TOWN_MILESTONES = [1_000, 2_000, 5_000, 10_000, 20_000];
/** Riders a line is announced having carried. */
export const LINE_MILESTONES = [1_000, 10_000, 100_000];

/** A milestone reached: `great` ones get a gold toast, and `cue` a sound of its own. */
interface Reached {
  id: string;
  text: string;
  group: string;
  great?: boolean;
  cue?: NewsCue;
}

/**
 * What a town owes its growth to, for its milestones: the freight station whose materials built most
 * of it, else the passenger station that boarded most riders yesterday, else nothing.
 */
function townCredit(world: World, town: Town): string {
  const stations = [...world.stations.values()].filter((s) => s.townId === town.id);
  const fed = stations.filter((s) => s.kind === "freight" && s.fed.total > 0).sort((a, b) => b.fed.total - a.fed.total)[0];
  if (fed) return `, fed by ${fed.name}`;
  const boarded = (s: Station) => world.trains.reduce((sum, t) => sum + (t.railway ? 0 : (t.stats.yesterday.stops[s.id]?.on ?? 0)), 0);
  let busiest: Station | undefined;
  let most = 0;
  for (const s of stations) {
    if (s.kind !== "passenger") continue;
    const n = boarded(s);
    if (n > most) [busiest, most] = [s, n];
  }
  return busiest ? `, served by ${busiest.name}` : "";
}

/**
 * Every milestone the map stands past now, each with its group: of a town's or a line's new ones only
 * the highest is announced, and each of the company's has a group of its own.
 */
function reached(world: World): Reached[] {
  const out: Reached[] = [];
  for (const town of world.towns) {
    const people = world.population(town);
    if (people < TOWN_MILESTONES[0]!) continue;
    const credit = townCredit(world, town);
    for (const n of TOWN_MILESTONES) {
      if (people < n) break;
      out.push({
        id: `town:${town.id}:${n}`,
        text: (n === 5_000 ? `${town.name} becomes a city: 5,000 people` : `${town.name} passes ${n.toLocaleString("en-US")} people`) + credit,
        group: `town:${town.id}`,
      });
    }
  }
  for (const train of world.trains) {
    if (train.railway) continue;
    for (const n of LINE_MILESTONES) {
      if (train.carried < n) break;
      out.push({ id: `line:${train.id}:${n}`, text: `${train.name} has carried ${n.toLocaleString("en-US")} riders`, group: `line:${train.id}` });
    }
    // Kept by engine number, so a new engine on the line earns its own.
    const { engine } = train;
    if (engine.miles >= VETERAN_MILES) {
      out.push({ id: `engine:${engine.no}:veteran`, text: `${engineLabel(engine)} is a veteran: ${VETERAN_MILES.toLocaleString("en-US")} miles`, group: `engine:${engine.no}` });
    }
  }
  const company = (id: string, text: string, tone?: Pick<Reached, "great" | "cue">) => out.push({ id, text, group: id, ...tone });
  if (world.money !== null) {
    if (operatingProfit(world.ledger.yesterday) > 0) company("profit-day", "First day in profit");
    if (world.years.some((y) => y.operatingProfit > 0)) company("profit-year", "First profitable year");
    // Track, stations and trains and all: what was spent on building, earned back by running the railway.
    const life = world.lifetime();
    if (!world.unlimitedMoney && life.building > 0 && operatingProfit(life) >= life.building) {
      company("paid-off", "Your railway has paid for itself", { great: true, cue: "payoff" });
    }
  }
  const rated = world.towns.filter((t) => t.rating !== null);
  if (rated.length >= 2 && rated.every((t) => serviceOf(t.rating) === "good")) company("all-good", "Every town you serve at Good service");
  return out;
}

/** Records every milestone already reached, silently. */
export function seedMilestones(world: World): void {
  world.milestones = reached(world).map(({ id, text }) => ({ id, day: null, text }));
}

/** At midnight: records milestones newly reached and announces each town's and line's highest, and each of the company's. Seeds silently first if records never began. */
export function checkMilestones(world: World, at: number): void {
  if (world.milestones === null) {
    seedMilestones(world);
    return;
  }
  const recorded = new Set(world.milestones.map((m) => m.id));
  const day = Math.round(at / MINUTES_PER_DAY);
  const highest = new Map<string, Reached>();
  for (const r of reached(world)) {
    if (recorded.has(r.id)) continue;
    world.milestones.push({ id: r.id, day, text: r.text });
    // Listed lowest first, so the last new one in a group is its highest.
    highest.set(r.group, r);
  }
  for (const r of highest.values()) world.announce(`★ ${r.text}`, r.great ? "great" : "good", r.cue);
}
