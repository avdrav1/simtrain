import { BRASS, ENGINE_LOOKS, type ProfilePart, engineProfile } from "../render/engines";
import { VETERAN_MILES, engineLabel, formatMiles, isVeteran } from "../sim/engines";
import { MODELS, type ModelId } from "../sim/models";
import { MINUTES_PER_DAY } from "../sim/time";
import type { Train } from "../sim/train";
import type { World } from "../sim/world";

const SVG_NS = "http://www.w3.org/2000/svg";

const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: Array<Node | string> = []): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** A picture of `model`'s engine and tender side on, painted in line colour `color`, `width` pixels wide. */
export function engineSvg(model: ModelId, color: number, width: number): SVGSVGElement {
  const look = ENGINE_LOOKS[model];
  const fills: Record<ProfilePart["fill"], string> = {
    boiler: hex(look.boilerColor),
    line: hex(color),
    dark: "#2a2a2a",
    brass: hex(BRASS),
    coal: "#222222",
    red: "#8a2b20",
    wheel: "#1c1c1c",
  };
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 100 40");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(Math.round(width * 0.4)));
  svg.setAttribute("class", "engine-look");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", MODELS[model].name);
  for (const part of engineProfile(model)) {
    let shape: SVGElement;
    if (part.kind === "rect") {
      shape = document.createElementNS(SVG_NS, "rect");
      for (const [k, v] of [["x", part.x], ["y", part.y], ["width", part.w], ["height", part.h], ["rx", part.rx ?? 0]] as const) shape.setAttribute(k, String(v));
    } else if (part.kind === "circle") {
      shape = document.createElementNS(SVG_NS, "circle");
      for (const [k, v] of [["cx", part.cx], ["cy", part.cy], ["r", part.r]] as const) shape.setAttribute(k, String(v));
      // A rim, so the wheels read on a dark panel.
      shape.setAttribute("stroke", "#8a8f96");
      shape.setAttribute("stroke-width", "0.8");
    } else {
      shape = document.createElementNS(SVG_NS, "polygon");
      shape.setAttribute("points", part.points.join(" "));
    }
    shape.setAttribute("fill", fills[part.fill]);
    svg.append(shape);
  }
  return svg;
}

/**
 * The head of a train's panel: its engine's picture beside its number and name (★ for a Veteran),
 * its model and when and where it was built, and the miles it has run, kept current by `refresh`.
 */
export function engineHead(world: World, train: Train): { element: HTMLElement; refresh: () => void } {
  const e = train.engine;
  const town = e.home === null ? undefined : world.towns.find((t) => t.id === e.home);
  const built = `built ${world.dayName(Math.floor(e.since / MINUTES_PER_DAY) + 1, true)}${town ? ` at ${town.name}` : ""}`;
  const star = el("span", { className: "veteran", title: `Veteran: ${VETERAN_MILES.toLocaleString("en-US")} miles on the line` }, [" ★"]);
  // On a phone the miles join the name's line, to keep the head short.
  const shortMiles = el("span", { className: "engine-miles-short" });
  const miles = el("div", { className: "meta engine-miles" });
  const refresh = () => {
    star.hidden = !isVeteran(e);
    const text = `${formatMiles(e.miles)} miles`;
    if (miles.textContent === text) return;
    miles.textContent = text;
    shortMiles.textContent = ` · ${formatMiles(e.miles)} mi`;
  };
  refresh();
  const element = el("div", { className: "engine-head" }, [
    engineSvg(train.model, train.color, 96),
    el("div", {}, [
      el("div", { className: "engine-name" }, [engineLabel(e), star, shortMiles]),
      el("div", { className: "meta" }, [`${MODELS[train.model].name} · ${built}`]),
      miles,
    ]),
  ]);
  return { element, refresh };
}
