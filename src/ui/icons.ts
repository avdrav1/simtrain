import type { Cargo } from "../sim/industry";

/**
 * The HUD's icons: small line drawings on a 24-unit grid, drawn with the button's text colour so
 * they follow its state (active, disabled, danger) like the label beside them.
 */

export type IconName =
  | "select"
  | "track"
  | "station"
  | "bulldoze"
  | "signal"
  | "business"
  | "land"
  | "train"
  | "undo"
  | "play"
  | "pause"
  | "speed"
  | "menu"
  | "money"
  | "flag"
  | "people"
  | "close"
  | "clock"
  | "rising"
  | "trendingDown"
  | "cargo"
  | "lock"
  | "pencil"
  | "coin"
  | "offer"
  | "bridge"
  | "tunnel"
  | "loop"
  | "timetable"
  | "works"
  | Cargo;

/** Each icon as SVG path data (stroked, round caps and joins); the map's markers draw them too. */
export const PATHS: Record<IconName, string[]> = {
  select: ["M5 3l13 8-6 1.5L9.5 19z"],
  pencil: ["M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17z", "M13.5 6.5l3 3"],
  track: ["M8 3L6 21", "M16 3l2 18", "M6.5 7h11", "M6 12h12", "M5.5 17h13"],
  station: ["M3 21h18", "M5 21V10l7-6 7 6v11", "M9 21v-6h6v6"],
  bulldoze: ["M4 7h16", "M9 7V4h6v3", "M6 7l1 13h10l1-13", "M10 11v6", "M14 11v6"],
  signal: ["M12 21v-5", "M9 3h6a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z", "M12 6.5h.01", "M12 11.5h.01"],
  business: ["M4 9l1.5-5h13L20 9", "M4 9h16v2a3 3 0 0 1-5.3 1.9A3 3 0 0 1 12 14a3 3 0 0 1-2.7-1.1A3 3 0 0 1 4 11z", "M5.5 13.5V20h13v-6.5", "M10 20v-4h4v4"],
  land: ["M3 17l9-4.5 9 4.5-9 4.5z", "M12 17V3", "M12 3h6l-2 2.5 2 2.5h-6"],
  train: ["M7 3h10a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z", "M4 10h16", "M8 14.5h.01", "M16 14.5h.01", "M8 18l-2 3", "M16 18l2 3"],
  undo: ["M9 14L4 9l5-5", "M4 9h11a5 5 0 0 1 0 10h-3"],
  play: ["M7 4l13 8-13 8z"],
  pause: ["M8 4v16", "M16 4v16"],
  speed: ["M4 6l8 6-8 6z", "M12 6l8 6-8 6z"],
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  money: ["M12 3v18", "M16.5 7.5c0-1.7-2-3-4.5-3s-4.5 1.3-4.5 3 2 2.6 4.5 3 4.5 1.4 4.5 3.2-2 3.3-4.5 3.3-4.5-1.4-4.5-3"],
  flag: ["M5 21V4", "M5 4h12l-2 4 2 4H5"],
  people: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M5 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0", "M22 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  clock: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0", "M12 7v5l3 2"],
  rising: ["M12 20V5", "M5 11l7-7 7 7"],
  trendingDown: ["M3 7l6 6 4-4 8 8", "M15 17h6v-6"],
  cargo: ["M12 3l8 4.5v9L12 21l-8-4.5v-9z", "M4 7.5l8 4.5 8-4.5", "M12 12v9"],
  lock: ["M6 11h12v10H6z", "M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11"],
  coin: ["M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0", "M7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0"],
  // An envelope: an offer from a town or a factory.
  offer: ["M3 6h18v12H3z", "M3 6l9 7 9-7"],
  // A deck on two piers with an arch under it.
  bridge: ["M2 8h20", "M5 8v12", "M19 8v12", "M5 17a7 6 0 0 1 14 0"],
  // A hill with a portal in its foot.
  tunnel: ["M2 20h20", "M3 20l6-13 3 4 2-3 7 12", "M9 20v-3a3 3 0 0 1 6 0v3"],
  // A line with a second track beside it, joined at both ends.
  loop: ["M2 16h20", "M5 16l3-6h8l3 6"],
  // A sheet of times.
  timetable: ["M5 3h14v18H5z", "M8 8h2", "M12 8h4", "M8 12h2", "M12 12h4", "M8 16h2", "M12 16h4"],
  // A works with a chimney and a saw-tooth roof.
  works: ["M3 21h18", "M4 21V12l5 3v-3l5 3V4h4v17", "M8 18h.01", "M12 18h.01"],
  // The six cargoes: a laden coal tub, a lump of ore, an ingot of iron, a steel girder end on, logs, cut stone.
  coal: ["M3 11h18l-2.5 7h-13z", "M5 11l2.5-4 3 2 2.5-4 3 3.5 2.5-1 1.5 3.5", "M8 21h.01", "M16 21h.01"],
  ore: ["M4 16l2-8 6-4 6 3 2 8-7 4z", "M10 10h.01", "M14.5 12.5h.01", "M9.5 15h.01"],
  iron: ["M6.5 8h11l3.5 7H3z", "M3 15v3h18v-3"],
  steel: ["M5 4h14", "M5 20h14", "M12 4v16", "M8 4v2", "M16 4v2", "M8 20v-2", "M16 20v-2"],
  timber: [
    "M3.6 17.5a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0",
    "M9.6 17.5a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0",
    "M15.6 17.5a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0",
    "M6.6 12.3a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0",
    "M12.6 12.3a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0",
  ],
  stone: ["M3 13h8v7H3z", "M13 13h8v7h-8z", "M8 6h8v7H8z"],
};

const SVG_NS = "http://www.w3.org/2000/svg";

/** An icon element, sized by CSS (`.icon`), in the current text colour. */
export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", `icon icon-${name}`);
  svg.setAttribute("aria-hidden", "true");
  for (const d of PATHS[name]) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
