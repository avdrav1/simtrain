import {
  BEAT_ICON,
  type Choice,
  type EraBeat,
  type EraItem,
  CHOICE_NAME,
  activeBeats,
  beatChips,
  beatRecap,
  beatStamp,
  beatText,
  choiceOptions,
  eraChip,
  itemTitle,
  relayCost,
  tradeInFor,
  tradeInTrains,
} from "../sim/era";
import { MODELS } from "../sim/models";
import type { Train } from "../sim/train";
import type { World } from "../sim/world";
import type { Controller } from "./controller";
import { formatMoney } from "./format";
import { icon } from "./icons";

/**
 * The era's cards and controls (see sim/era.ts): the card a panic, a new engine or steel rails opens
 * with its two choices, the chip by the clock, the checklist's This era rows with their buttons, and
 * a train's trade-in button. The HUD places them.
 */

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: Array<Node | string> = []): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** A beat's card: its stamp, what happened, its chips and the two choices; `choose` answers it. */
export function beatCard(world: World, beat: EraBeat, choose: (choice: Choice) => void): { stamp: HTMLElement; body: Array<string | Node> } {
  const stamp = el("div", { className: "era-stamp" }, [icon(BEAT_ICON[beat.kind]), beatStamp(world, beat)]);
  const chips = el(
    "div",
    { className: "era-chips" },
    beatChips(world, beat).map((c) => el("span", {}, [icon(c.icon), c.text])),
  );
  const options = choiceOptions(world, beat);
  const cards = el(
    "div",
    { className: "cards era-choices" },
    options.map((o, i) =>
      el("button", { className: `card ${i === 0 ? "era-a" : "era-b"}`, disabled: o.disabled !== null, onclick: () => choose(o.choice) }, [
        el("strong", {}, [o.name]),
        el("span", { className: "card-text" }, [o.disabled ?? o.effect]),
      ]),
    ),
  );
  return { stamp, body: [...beatText(world, beat), chips, cards] };
}

/** Relay now and Trade in all, as buttons; null where the item has none. */
function itemButton(world: World, item: EraItem, controller: Controller): HTMLButtonElement | null {
  if (item.kind === "rails") {
    return el("button", {
      className: "primary",
      onclick: () => {
        const result = world.relayIronNow();
        if (result.ok) controller.say(`✓ Relaid in steel: ${formatMoney(result.value)}`);
        else controller.refuse(result.reason);
      },
    }, [`Relay now ${formatMoney(relayCost(world))}`]);
  }
  if (item.kind === "tradeIn") {
    const beat = item.beat!;
    return el("button", {
      className: "primary",
      title: "Every train it names that is standing at a platform now",
      onclick: () => {
        const result = world.tradeInAll(beat.id);
        if (!result.ok) {
          controller.refuse(result.reason);
          return;
        }
        const { changed, cost } = result.value;
        controller.say(`✓ Traded in ${changed} ${changed === 1 ? "train" : "trains"} for ${formatMoney(cost)}`);
        controller.sound.play("train");
      },
    }, ["Trade in all at platforms"]);
  }
  return null;
}

/** One row per thing in force: its title, what it does and how long it has left, and its button. */
function itemRows(world: World, controller: Controller): { rows: HTMLElement[]; live: () => void } {
  const updates: Array<() => void> = [];
  const rows = activeBeats(world).map((item) => {
    const recap = el("p", {});
    updates.push(() => {
      const text = beatRecap(world, item);
      if (recap.textContent !== text) recap.textContent = text;
    });
    const button = itemButton(world, item, controller);
    return el("li", { className: "era-row" }, [el("span", { className: "title" }, [itemTitle(item)]), recap, ...(button ? [button] : [])]);
  });
  const live = () => {
    for (const u of updates) u();
  };
  live();
  return { rows, live };
}

/** The checklist's This era section, above Contracts; nothing while nothing is in force. */
export function eraSection(world: World, controller: Controller): { nodes: HTMLElement[]; live: () => void } {
  const { rows, live } = itemRows(world, controller);
  if (rows.length === 0) return { nodes: [], live };
  return { nodes: [el("div", { className: "guide-head sub" }, [el("strong", {}, ["This era"])]), el("ol", { className: "steps" }, rows)], live };
}

/** What the chip by the clock opens: each thing in force, with its button, and the choice taken. */
export function eraRecap(world: World, controller: Controller): Array<string | Node> {
  const { rows } = itemRows(world, controller);
  const chosen = activeBeats(world)
    .map((item) => item.beat)
    .filter((b): b is EraBeat => b !== null && b.choice !== null)
    .map((b) => `${b.name}: you chose ${CHOICE_NAME[b.choice!]}.`);
  return [...chosen, el("ol", { className: "steps era-recap" }, rows)];
}

/** The chip in the Time island: the most urgent thing in force, hidden when nothing is. */
export class EraChip {
  readonly button: HTMLButtonElement;
  private readonly label = el("span", { className: "label" });
  private readonly short = el("span", { className: "short" });
  private shown = "";

  constructor(onclick: () => void) {
    this.button = el("button", { className: "era-chip", hidden: true, onclick }, []);
  }

  update(world: World): void {
    const item = activeBeats(world)[0];
    const chip = item ? eraChip(world, item) : null;
    const key = chip ? `${chip.icon}:${chip.text}` : "";
    if (key === this.shown) return;
    this.shown = key;
    this.button.hidden = chip === null;
    if (!chip) return;
    this.label.textContent = chip.text;
    this.short.textContent = chip.short;
    this.button.replaceChildren(icon(chip.icon), this.label, this.short);
    this.button.title = `${chip.text}: tap for what history has in store`;
  }
}

/** On a train's panel, during a trade-in offer that covers it: the button that trades it in, kept current. */
export function tradeInButton(world: World, train: Train, controller: Controller): { element: HTMLElement; refresh: () => void } {
  const button = el("button", { className: "primary trade-in" });
  const note = el("span", { className: "meta" });
  const element = el("div", { className: "model-change" }, [button, note]);
  let target: EraBeat | undefined;
  button.onclick = () => {
    if (!target?.to) return;
    const result = world.changeModel(train.id, target.to);
    if (!result.ok) {
      controller.refuse(result.reason);
      return;
    }
    controller.say(`✓ ${train.name} is now a ${MODELS[train.model].name}, for ${formatMoney(result.value)}`);
    controller.sound.play("train");
  };
  const refresh = () => {
    target = world.era.beats.find((b) => b.kind === "loco" && b.to !== null && tradeInFor(world, train, b.to) === b);
    element.hidden = target === undefined;
    if (!target?.to) return;
    const cost = world.modelChangeCost(train.id, target.to);
    const text = `Trade in for a ${MODELS[target.to].name}${cost.ok ? ` ${formatMoney(cost.value)}` : ""}`;
    if (button.textContent !== text) button.textContent = text;
    button.disabled = !cost.ok;
    note.textContent = cost.ok ? "" : cost.reason;
  };
  refresh();
  return { element, refresh };
}

/** Whether a train is one a trade-in offer covers now, for the Trains list's tag. */
export function onTradeIn(world: World, train: Train): boolean {
  return world.era.beats.some((b) => b.kind === "loco" && b.to !== null && tradeInFor(world, train, b.to) === b && tradeInTrains(world, b).includes(train));
}
