import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MINUTES_PER_DAY } from "../src/sim/time";
import { lineNet } from "../src/sim/train";
import { World } from "../src/sim/world";
import { floatHeight } from "../src/render/effects";
import { linesPaidOn, railwayPayoff, townGrowth, trainPayoff, yardGrowth } from "../src/ui/payoff";

/** Just enough of an element for the panels in src/ui/payoff.ts: children, text, hidden, a class list and a style. */
class FakeElement {
  hidden = false;
  className = "";
  onclick: (() => void) | null = null;
  style: Record<string, string> = {};
  children: Array<FakeElement | string> = [];
  private readonly classes = new Set<string>();
  private ownText: string | null = null;
  constructor(readonly tagName: string) {}
  readonly classList = {
    toggle: (name: string, on: boolean) => (on ? this.classes.add(name) : this.classes.delete(name)),
    contains: (name: string) => this.classes.has(name),
  };
  append(...nodes: Array<FakeElement | string>): void {
    this.ownText = null;
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: Array<FakeElement | string>): void {
    this.ownText = null;
    this.children = [...nodes];
  }
  get textContent(): string {
    return this.ownText ?? this.children.map((c) => (typeof c === "string" ? c : c.textContent)).join("");
  }
  set textContent(text: string) {
    this.children = [];
    this.ownText = text;
  }
}

beforeAll(() => {
  vi.stubGlobal("document", { createElement: (tag: string) => new FakeElement(tag) });
});
afterAll(() => {
  vi.unstubAllGlobals();
});

function unwrap<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

/** A line on row 10 with a passenger station at x 6 and $5,000,000 in the bank, and a 1-car train bought there. */
function bought() {
  const world = new World(40, 16);
  world.money = 5_000_000;
  unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
  const station = unwrap(world.placeStation(6, 10, "x"));
  const train = unwrap(world.addTrain(station.id, 1));
  return { world, station, train };
}

const shown = (e: HTMLElement) => e as unknown as FakeElement;
/** A bar's track: the first thing in it. */
const track = (e: HTMLElement) => shown(e).children[0] as FakeElement;
const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;

describe("the train panel's payoff bar", () => {
  it("fills with what the line has made towards its train", () => {
    const { world, train } = bought();
    const invested = train.life!.invested;
    train.life!.earned = invested / 2;
    const { element, refresh } = trainPayoff(world, train);
    refresh();
    expect(shown(element).hidden).toBe(false);
    expect(track(element).hidden).toBe(false);
    expect((track(element).children[0] as FakeElement).style.width).toBe("50%");
    expect(shown(element).textContent).toBe(`Paid off 50% · ${dollars(invested / 2)} of ${dollars(invested)}`);
  });

  it("says 0% before it has made anything, and when the line is losing money", () => {
    const { world, train } = bought();
    const { element, refresh } = trainPayoff(world, train);
    refresh();
    expect(shown(element).textContent).toBe(`Paid off 0% · $0 of ${dollars(train.life!.invested)}`);
    train.life!.running = 500;
    refresh();
    expect(shown(element).textContent).toBe("Paid off 0% · losing money so far");
  });

  it("says when it paid for itself and what it has made since, without the bar", () => {
    const { world, train } = bought();
    train.life!.earned = train.life!.invested + 12_000;
    train.life!.paidAt = 3 * MINUTES_PER_DAY + 60;
    const { element, refresh } = trainPayoff(world, train);
    refresh();
    expect(track(element).hidden).toBe(true);
    expect(shown(element).classList.contains("done")).toBe(true);
    expect(shown(element).textContent).toBe(`✓ Paid for itself in ${world.dayName(4)} · +$12,000 since`);
  });

  it("is hidden where money is free, for an untracked train, and for one that cost nothing", () => {
    const { world, train } = bought();
    const { element, refresh } = trainPayoff(world, train);
    train.life!.invested = 0;
    refresh();
    expect(shown(element).hidden).toBe(true);
    train.life = null;
    refresh();
    expect(shown(element).hidden).toBe(true);
    const free = bought();
    free.world.money = null;
    const panel = trainPayoff(free.world, free.train);
    panel.refresh();
    expect(shown(panel.element).hidden).toBe(true);
  });

  it("is hidden with unlimited money, where a line never pays off, rather than stuck past 100%", () => {
    const { world, train } = bought();
    world.unlimitedMoney = true;
    train.life!.earned = 2 * train.life!.invested;
    expect(lineNet(train)).toBeGreaterThan(train.life!.invested);
    const { element, refresh } = trainPayoff(world, train);
    refresh();
    expect(shown(element).hidden).toBe(true);
  });
});

describe("Finances' Paid back", () => {
  it("fills with running profit against all that was built, then says when it paid", () => {
    const { world } = bought();
    world.beginRecords();
    const built = world.lifetime().building;
    world.ledger.today.fares = built / 4;
    const { element, refresh } = railwayPayoff(world);
    refresh();
    expect(shown(element).hidden).toBe(false);
    expect(shown(element).textContent).toBe(`Paid back25% of the ${dollars(built)} you've built`);
    const done = { id: "paid-off", day: 5 as number | null, text: "Your railway has paid for itself" };
    world.milestones!.push(done);
    refresh();
    expect(shown(element).textContent).toBe(`Paid back✓ Paid for itself in ${world.dayName(5)}`);
    done.day = null;
    refresh();
    expect(shown(element).textContent).toBe("Paid back✓ Paid for itself");
  });

  it("is hidden with nothing built, with unlimited money, and where money is free", () => {
    const empty = new World(20, 10);
    empty.money = 1_000;
    const a = railwayPayoff(empty);
    a.refresh();
    expect(shown(a.element).hidden).toBe(true);
    const { world } = bought();
    const b = railwayPayoff(world);
    b.refresh();
    expect(shown(b.element).hidden).toBe(false);
    world.unlimitedMoney = true;
    b.refresh();
    expect(shown(b.element).hidden).toBe(true);
    world.unlimitedMoney = false;
    world.money = null;
    b.refresh();
    expect(shown(b.element).hidden).toBe(true);
  });
});

describe("what towns built with your freight", () => {
  function yards() {
    const world = new World(40, 16);
    world.money = 1_000_000;
    const town = world.addTown("Ashford", 20, 4, [world.index(20, 4)]);
    unwrap(world.layTrack(World.trackPath(2, 10, 36, 10)));
    const make = (x: number, name: string) => {
      const s = unwrap(world.placeStation(x, 10, "x"));
      s.kind = "freight";
      s.townId = town.id;
      s.name = name;
      return s;
    };
    return { world, town, south: make(6, "South Yard"), north: make(16, "North Yard"), east: make(26, "East Yard") };
  }

  it("shows a yard's builds this month and in all, hidden until it has built any", () => {
    const { world, south } = yards();
    const { element, refresh } = yardGrowth(world, south);
    refresh();
    expect(shown(element).hidden).toBe(true);
    south.fed = { today: 14, total: 1_200 };
    refresh();
    expect(shown(element).hidden).toBe(false);
    expect(shown(element).textContent).toBe("Built in Ashford: 14 this month · 1,200 in all");
  });

  it("names each yard the town built with this month, joined with commas and an and", () => {
    const { world, town, south, north, east } = yards();
    const picked: unknown[] = [];
    const { element, refresh } = townGrowth(world, town, (s) => picked.push(s));
    refresh();
    expect(shown(element).hidden).toBe(true);
    south.fed = { today: 3, total: 3 };
    refresh();
    expect(shown(element).textContent).toBe("Built with your freight: 3 this month · from South Yard");
    north.fed = { today: 2, total: 2 };
    refresh();
    expect(shown(element).textContent).toBe("Built with your freight: 5 this month · from South Yard and North Yard");
    east.fed = { today: 1, total: 9 };
    refresh();
    expect(shown(element).textContent).toBe("Built with your freight: 6 this month · from South Yard, North Yard and East Yard");
    const link = shown(element).children.find((c): c is FakeElement => typeof c !== "string" && c.textContent === "North Yard")!;
    link.onclick!();
    expect(picked).toEqual([{ kind: "station", id: north.id }]);
    for (const s of [south, north, east]) s.fed.today = 0;
    refresh();
    expect(shown(element).hidden).toBe(true);
  });
});

describe("the day summary", () => {
  it("counts the lines that paid for their trains that day", () => {
    const world = new World(20, 10);
    expect(linesPaidOn(world, 3)).toBe(0);
    world.beginRecords();
    world.milestones!.push(
      { id: "line-paid:1", day: 3, text: "" },
      { id: "line-paid:2", day: 3, text: "" },
      { id: "line-paid:3", day: 4, text: "" },
      { id: "paid-off", day: 3, text: "" },
    );
    expect(linesPaidOn(world, 3)).toBe(2);
  });
});

describe("cheers over the map", () => {
  it("stay clear above the takings they come with, all the way up", () => {
    for (let age = 0; age <= 1_500; age += 50) {
      // Labels stand on their anchor; a takings line is at most 22 px tall.
      expect(floatHeight("cheer", age) - floatHeight("earned", age)).toBeGreaterThanOrEqual(26);
    }
  });
});
