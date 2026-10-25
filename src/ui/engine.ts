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

/** The panels' glass behind a picture (`--surface`, near black), and the outline drawn round dark parts so they read on it. */
export const PANEL_BG = 0x12191f;
export const ENGINE_OUTLINE = 0x8a8f96;
/** Parts with less contrast than this against the panel get the outline. */
const OUTLINE_BELOW = 2.5;

function luminance(color: number): number {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((color >> 16) & 255) + 0.7152 * lin((color >> 8) & 255) + 0.0722 * lin(color & 255);
}

/** WCAG contrast ratio between two colours. */
export function contrast(a: number, b: number): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * How `model`'s picture is painted, in order: first an outline layer (the dark parts again, stroked
 * light), so the black engines' boilers and frames keep an edge on the dark panel, then every part.
 */
export function enginePaint(model: ModelId, color: number): Array<{ part: ProfilePart; fill: number; outline: boolean }> {
  const look = ENGINE_LOOKS[model];
  const fills: Record<ProfilePart["fill"], number> = {
    boiler: look.boilerColor,
    line: color,
    dark: 0x2a2a2a,
    brass: BRASS,
    coal: 0x222222,
    red: 0x8a2b20,
    wheel: 0x1c1c1c,
  };
  const parts = engineProfile(model).map((part) => ({ part, fill: fills[part.fill], outline: false }));
  // Wheels carry their own rim.
  const halo = parts.filter((p) => p.part.kind !== "circle" && contrast(p.fill, PANEL_BG) < OUTLINE_BELOW).map((p) => ({ ...p, outline: true }));
  return [...halo, ...parts];
}

/** A picture of `model`'s engine and tender side on, painted in line colour `color`, `width` pixels wide. */
export function engineSvg(model: ModelId, color: number, width: number): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 100 40");
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(Math.round(width * 0.4)));
  svg.setAttribute("class", "engine-look");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", MODELS[model].name);
  for (const { part, fill, outline } of enginePaint(model, color)) {
    let shape: SVGElement;
    if (part.kind === "rect") {
      shape = document.createElementNS(SVG_NS, "rect");
      for (const [k, v] of [["x", part.x], ["y", part.y], ["width", part.w], ["height", part.h], ["rx", part.rx ?? 0]] as const) shape.setAttribute(k, String(v));
    } else if (part.kind === "circle") {
      shape = document.createElementNS(SVG_NS, "circle");
      for (const [k, v] of [["cx", part.cx], ["cy", part.cy], ["r", part.r]] as const) shape.setAttribute(k, String(v));
      // A rim, so the wheels read on a dark panel.
      shape.setAttribute("stroke", hex(ENGINE_OUTLINE));
      shape.setAttribute("stroke-width", "0.8");
    } else {
      shape = document.createElementNS(SVG_NS, "polygon");
      shape.setAttribute("points", part.points.join(" "));
    }
    if (outline) {
      // Two screen pixels wide at any size, half of it hidden under the part drawn over it: a one-pixel edge.
      shape.setAttribute("stroke", hex(ENGINE_OUTLINE));
      shape.setAttribute("stroke-width", "2");
      shape.setAttribute("stroke-linejoin", "round");
      shape.setAttribute("vector-effect", "non-scaling-stroke");
    }
    shape.setAttribute("fill", hex(fill));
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
