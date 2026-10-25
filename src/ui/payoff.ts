import { operatingProfit } from "../sim/economy";
import { MINUTES_PER_DAY } from "../sim/time";
import { type Train, lineNet } from "../sim/train";
import type { Station, Town, World } from "../sim/world";
import type { Selection } from "./controller";
import { formatMoney } from "./format";

/**
 * Seeing the railway pay: a train's bar filling towards paying for its train, the same for everything
 * built in Finances, and what towns have built with the freight a yard brought them.
 */

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: Array<Node | string> = []): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** How far `net` has got towards `cost`, from 0 to 1. */
export function payoffShare(net: number, cost: number): number {
  return cost <= 0 ? 0 : Math.min(1, Math.max(0, net / cost));
}

/** A slim gold bar with a line under it; `set` fills it (null hides the bar, for a line already paid). */
function bar(): { element: HTMLElement; set: (share: number | null, text: string) => void } {
  const fill = el("div");
  const track = el("div", { className: "payoff-bar" }, [fill]);
  const label = el("div");
  const element = el("div", { className: "payoff" }, [track, label]);
  return {
    element,
    set: (share, text) => {
      track.hidden = share === null;
      element.classList.toggle("done", share === null);
      if (share !== null) fill.style.width = `${Math.round(share * 100)}%`;
      if (label.textContent !== text) label.textContent = text;
    },
  };
}

/** A train's progress towards paying for itself: hidden where money is free or unlimited (it never pays off there), for trains not tracked, and for ones that cost nothing. */
export function trainPayoff(world: World, train: Train): { element: HTMLElement; refresh: () => void } {
  const b = bar();
  const refresh = () => {
    const life = train.life;
    b.element.hidden = world.money === null || world.unlimitedMoney || !life || life.invested === 0;
    if (b.element.hidden || !life) return;
    const net = lineNet(train);
    if (life.paidAt !== null) {
      const since = net - life.invested;
      const when = world.dayName(Math.floor(life.paidAt / MINUTES_PER_DAY) + 1);
      b.set(null, `✓ Paid for itself in ${when}${since > 0 ? ` · +${formatMoney(since)} since` : ""}`);
      return;
    }
    const share = payoffShare(net, life.invested);
    b.set(share, net < 0 ? "Paid off 0% · losing money so far" : `Paid off ${Math.floor(share * 100)}% · ${formatMoney(net)} of ${formatMoney(life.invested)}`);
  };
  return { element: b.element, refresh };
}

/** Finances' "Paid back": what running the railway has earned against all it has built. */
export function railwayPayoff(world: World): { element: HTMLElement; refresh: () => void } {
  const b = bar();
  const element = el("div", { className: "payoff-row" }, [el("h3", {}, ["Paid back"]), b.element]);
  const refresh = () => {
    const life = world.lifetime();
    const done = world.milestones?.find((m) => m.id === "paid-off");
    element.hidden = world.money === null || world.unlimitedMoney || (life.building <= 0 && !done);
    if (element.hidden) return;
    if (done) {
      b.set(null, done.day === null ? "✓ Paid for itself" : `✓ Paid for itself in ${world.dayName(done.day)}`);
      return;
    }
    const share = payoffShare(operatingProfit(life), life.building);
    b.set(share, `${Math.floor(share * 100)}% of the ${formatMoney(life.building)} you've built`);
  };
  return { element, refresh };
}

/** A town freight station's "Built in Ashford: 14 this month · 120 in all"; hidden until its town has built with it. */
export function yardGrowth(world: World, station: Station): { element: HTMLElement; refresh: () => void } {
  const element = el("p", { className: "status" });
  const town = world.towns.find((t) => t.id === station.townId);
  const refresh = () => {
    element.hidden = !town || station.kind !== "freight" || station.fed.total === 0;
    if (element.hidden || !town) return;
    const text = `Built in ${town.name}: ${station.fed.today.toLocaleString("en-US")} this month · ${station.fed.total.toLocaleString("en-US")} in all`;
    if (element.textContent !== text) element.textContent = text;
  };
  return { element, refresh };
}

/** A town's "Built with your freight: 14 this month", with the yards it came from; hidden on a month it has built nothing with it. */
export function townGrowth(world: World, town: Town, select: (selection: Selection) => void): { element: HTMLElement; refresh: () => void } {
  const element = el("p", { className: "status" });
  let shown = "";
  const refresh = () => {
    const yards = [...world.stations.values()].filter((s) => s.townId === town.id && s.kind === "freight" && s.fed.today > 0);
    const built = yards.reduce((sum, s) => sum + s.fed.today, 0);
    element.hidden = built === 0;
    const key = `${built}:${yards.map((s) => `${s.id}=${s.name}`).join(",")}`;
    if (built === 0 || key === shown) return;
    shown = key;
    element.replaceChildren(
      `Built with your freight: ${built.toLocaleString("en-US")} this month · from `,
      ...yards.flatMap((s, i) => [
        i === 0 ? "" : i === yards.length - 1 ? " and " : ", ",
        el("button", { className: "link", onclick: () => select({ kind: "station", id: s.id }) }, [s.name]),
      ]),
    );
  };
  return { element, refresh };
}

/** How many lines paid for their trains on game day `day`, for the day's summary. */
export function linesPaidOn(world: World, day: number): number {
  return world.milestones?.filter((m) => m.id.startsWith("line-paid:") && m.day === day).length ?? 0;
}
