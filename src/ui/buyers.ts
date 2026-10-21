import { metalBuyers } from "../sim/buyers";
import { SKYSCRAPER_PEOPLE } from "../sim/growth";
import { SKYSCRAPERS } from "../sim/history";
import { CARGO_INFO, type Factory, factoryCargo } from "../sim/industry";
import { dayOfDate } from "../sim/time";
import type { World } from "../sim/world";
import type { Selection } from "./controller";
import type { Tone } from "./lines";
import { routable } from "./objectives";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: Array<Node | string> = []): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/**
 * "Steel sells to", for a steel works' panel and its yards': each buyer of its metal (the eastern market
 * by each depot, then the towns), what it does with it, and how far your railway gets it there, from
 * supplied by a train down to no station yet. The map outlines the same buyers (see Renderer).
 */
export function buyersSection(world: World, works: Factory, select: (selection: Selection) => void): HTMLElement[] {
  const metal = CARGO_INFO[factoryCargo(works, world)].name;
  const yards = [...world.stations.values()].filter((s) => s.factoryId === works.id);
  const link = (text: string, selection: Selection) => el("button", { className: "link", onclick: () => select(selection) }, [text]);
  const rows = metalBuyers(world, works).map((b) => {
    const reach: [string, Tone] = b.supplied
      ? ["✓ Supplied", "good"]
      : b.stations.some((s) => yards.some((y) => routable(world, y, s)))
        ? ["On your track", "warn"]
        : b.stations.length > 0
          ? ["Not on your track", "warn"]
          : [b.depot ? "No interchange" : "No freight station", "idle"];
    const use =
      b.use === "market"
        ? ["pays most, at an interchange by ", link(b.depot!.name, { kind: "station", id: b.depot!.id })]
        : b.use === "stone"
          ? ["builds with it for stone"]
          : b.use === "skyscrapers"
            ? ["builds skyscrapers"]
            : [
                world.reached(SKYSCRAPERS)
                  ? `stores it: skyscrapers once it has homes for ${SKYSCRAPER_PEOPLE.toLocaleString("en-US")}`
                  : `stores it: skyscrapers from ${world.dayName(dayOfDate(world.startYear, SKYSCRAPERS))}`,
              ];
    return el("li", { className: "buyer" }, [
      el("span", { className: `chip ${reach[1]}` }, [reach[0]]),
      el("span", {}, [b.town ? link(b.town.name, { kind: "town", id: b.town.id }) : "Eastern market", " · ", ...use]),
    ]);
  });
  return [
    el("h3", {}, [`${metal} sells to`]),
    el("ul", { className: "buyers" }, rows),
    el("p", { className: "hint" }, [`Outlined on the map. A freight train that loads at the works' yard and unloads at one sells its ${metal.toLowerCase()} there.`]),
  ];
}
