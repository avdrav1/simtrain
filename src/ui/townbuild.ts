import { PEOPLE_PER_STOREY } from "../sim/economy";
import { SKYSCRAPER_PEOPLE } from "../sim/growth";
import { SKYSCRAPERS } from "../sim/history";
import { CARGO_INFO, STANDS_IN } from "../sim/industry";
import { type MaterialUse, type PlannedJob, jobLabel, materialUses } from "../sim/materials";
import type { Town, World } from "../sim/world";
import { icon } from "./icons";

/**
 * A town's materials, for its panel: a card for each cargo it builds with (its icon, what it builds and
 * what its freight yards hold of it), and the building job it takes next.
 */

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: Array<Node | string> = []): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const lower = (cargo: keyof typeof CARGO_INFO) => CARGO_INFO[cargo].name.toLowerCase();

/** "houses, storeys 1–2", "storeys 3–4, or for timber", "skyscrapers from 1885": what a cargo builds in a town. */
export function useLabel(use: MaterialUse): string {
  const storeys = use.from === use.to ? `storey ${use.from}` : `storeys ${use.from}–${use.to}`;
  const builds =
    use.from === 0
      ? ""
      : use.skyscrapers
        ? use.locked === "date"
          ? `skyscrapers from ${SKYSCRAPERS[0]}`
          : use.locked === "size"
            ? `skyscrapers at homes for ${SKYSCRAPER_PEOPLE.toLocaleString("en-US")}`
            : `skyscrapers, ${storeys}`
        : use.from === 1
          ? `houses, ${storeys}`
          : storeys;
  const standsIn = use.standsInFor.length > 0 ? `${builds ? ", or " : ""}for ${use.standsInFor.map(lower).join(" or ")} when short` : "";
  return builds + standsIn;
}

/** "Next: a 3rd storey · 30 t stone", or "Next: a new house, needs 10 t timber" when the yards are short of it. */
export function outlookLabel(outlook: { next: PlannedJob | null; wanted: PlannedJob | null }, yards: number): string {
  if (outlook.next) return `Next: ${jobLabel(outlook.next)} · ${outlook.next.cost} t ${lower(outlook.next.cargo)}`;
  if (!outlook.wanted) return "No room left to build.";
  const standIn = STANDS_IN[outlook.wanted.cargo];
  const needs = `${outlook.wanted.cost} t ${lower(outlook.wanted.cargo)}${standIn ? ` (or ${lower(standIn)})` : ""}`;
  return yards === 0
    ? `Next: ${jobLabel(outlook.wanted)}, needs ${needs} · no freight station yet`
    : `Next: ${jobLabel(outlook.wanted)}, needs ${needs}.`;
}

/** "Room for 800 people: 15 to each storey of its homes." for the "homes for" tooltip. */
export function homesTitle(capacity: number): string {
  return `Room for ${capacity.toLocaleString("en-US")} people: ${PEOPLE_PER_STOREY} to each storey of its homes. New houses and storeys add room; good service and links fill it.`;
}

export function townMaterials(world: World, town: Town): { element: HTMLElement; refresh: () => void } {
  const cards = el("div", { className: "recipe materials" });
  const next = el("p", { className: "meta" });
  const element = el("div", {}, [el("h3", {}, ["Builds with"]), cards, next]);
  let shown = "";
  const refresh = () => {
    const key = `${world.time}:${world.version}`;
    if (key === shown) return;
    shown = key;
    const uses = materialUses({ dateReached: world.reached(SKYSCRAPERS), bigEnough: world.capacity(town) >= SKYSCRAPER_PEOPLE });
    const stock = world.yardStock(town);
    const yards = world.townYards(town).length;
    cards.replaceChildren(
      ...uses.map((use) => {
        const held = yards === 0 ? "" : ` · ${stock[use.cargo].toLocaleString("en-US")} t`;
        const card = el("div", { className: "ingredient", title: yards === 0 ? "" : `${stock[use.cargo]} t in its freight yards` }, [
          icon(use.cargo),
          el("span", { className: "name" }, [CARGO_INFO[use.cargo].name, held]),
          el("span", { className: "amount" }, [useLabel(use)]),
        ]);
        card.classList.toggle("locked", use.locked !== null);
        return card;
      }),
    );
    next.textContent = outlookLabel(world.buildingOutlook(town), yards);
  };
  return { element, refresh };
}

