import { RIVAL_LINE_EVERY_DAYS, RIVAL_SHARE, type RivalLine, rivalContested, rivalMaxLines, rivalService, rivalShare } from "../sim/rival";
import type { Town, World } from "../sim/world";
import type { Selection } from "./controller";
import { icon } from "./icons";

/**
 * The rival railroad in the HUD (see src/sim/rival.ts): its panel, its line in a town's panel and its
 * survey under Happening now in the checklist.
 */

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: Array<Node | string> = []): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const SERVICE_NAME = { good: "Good", fair: "Fair", poor: "Poor" } as const;

/** Its flag, in its colour. */
export function rivalFlag(): SVGSVGElement {
  const flag = icon("flag");
  flag.classList.add("rival-flag");
  return flag;
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

function townName(world: World, id: number): string {
  return world.towns.find((t) => t.id === id)?.name ?? "?";
}

/** "Ashford ↔ Kingsbury", for the checklist and the survey. */
function between(world: World, from: number, to: number): string {
  return `${townName(world, from)} ↔ ${townName(world, to)}`;
}

/** Everyone it took riders from yesterday. */
function takenYesterday(world: World): number {
  return Object.values(world.rival?.takenYesterday ?? {}).reduce((a, b) => a + b, 0);
}

/**
 * What a line takes of the riders between its towns, by the service in each: "Takes 25% of riders
 * between them · your service Good", or, where the two towns' service differs, the share from each.
 */
export function rivalShareText(world: World, line: Pick<RivalLine, "fromTownId" | "toTownId">): string {
  const rating = (id: number) => world.towns.find((t) => t.id === id)?.rating ?? null;
  const [from, to] = [rivalService(rating(line.fromTownId)), rivalService(rating(line.toTownId))];
  if (from === to) return `Takes ${percent(rivalShare(world, line.fromTownId, line.toTownId))} of riders between them · your service ${SERVICE_NAME[from]}`;
  const part = (id: number, service: keyof typeof SERVICE_NAME, other: number) =>
    `${percent(rivalShare(world, id, other))} from ${townName(world, id)} (${SERVICE_NAME[service]})`;
  return `Takes ${part(line.fromTownId, from, line.toTownId)}, ${part(line.toTownId, to, line.fromTownId)}`;
}

/**
 * What it is up to next: the line it is surveying, when it plans its next, that it is still looking
 * for room for one (when its last try found none, so there is no date to give), or nothing more.
 */
export function rivalNextText(world: World): string {
  const rival = world.rival;
  if (!rival) return "No more lines planned";
  const survey = rival.survey;
  if (survey) return `Surveying ${between(world, survey.fromTownId, survey.toTownId)} · opens ${world.dayName(survey.buildDay, true)}`;
  if (rival.lines.length >= rivalMaxLines(world) || rival.nextSurveyDay === null) return "No more lines planned";
  // Its next survey is half a year after its last opening; any other date is a retry after a try that found no room.
  const last = rival.lines.at(-1);
  if (!last || rival.nextSurveyDay !== last.openedDay + RIVAL_LINE_EVERY_DAYS) return "Looking for room for another line: none found yet";
  return `Plans another line about ${world.dayName(rival.nextSurveyDay, true)}`;
}

/**
 * The Rival panel: its name by its flag, what it has taken, each line with how much it takes there
 * and why, and what it is up to next. `look` centres the map on a town and opens it.
 */
export function rivalPanel(world: World, look: (town: Town) => void): { nodes: HTMLElement[]; live: () => void } {
  const rival = world.rival;
  if (!rival) return { nodes: [el("h2", {}, ["No rival railroad"])], live: () => {} };
  const tile = (label: string) => {
    const value = el("div", { className: "value" });
    return { value, tile: el("div", { className: "tile" }, [el("div", { className: "label" }, [label]), value]) };
  };
  const tiles = [tile("Lines"), tile("Riders taken this year"), tile("Yesterday")];
  const townLink = (id: number) => {
    const town = world.towns.find((t) => t.id === id);
    return el("button", { className: "link", onclick: () => town && look(town) }, [town?.name ?? "?"]);
  };
  const shares = rival.lines.map(() => el("p", { className: "hint" }));
  const lines = rival.lines.map((line, i) =>
    el("li", { className: "rival-line" }, [
      el("span", {}, [townLink(line.fromTownId), " ↔ ", townLink(line.toTownId), ` · since ${world.dayName(line.openedDay, true)}`]),
      shares[i]!,
    ]),
  );
  const next = el("p", { className: "meta" });
  const live = () => {
    const values = [rival.lines.length, rival.takenYear, takenYesterday(world)];
    tiles.forEach((t, i) => (t.value.textContent = values[i]!.toLocaleString("en-US")));
    const routes = world.routes();
    rival.lines.forEach((line, i) => {
      const text = rivalContested(world, line, routes) ? rivalShareText(world, line) : "You don't run this route: it takes none of your riders";
      if (shares[i]!.textContent !== text) shares[i]!.textContent = text;
    });
    next.textContent = rivalNextText(world);
  };
  live();
  return {
    nodes: [
      el("h2", { className: "rival-name" }, [rivalFlag(), `${rival.name ?? "Rival"} Railroad`]),
      el("div", { className: "tiles" }, tiles.map((t) => t.tile)),
      ...(lines.length > 0 ? [el("h3", {}, ["Lines"]), el("ul", { className: "rival-lines" }, lines)] : []),
      el("h3", {}, ["Next"]),
      next,
      el("p", { className: "hint" }, [`It takes riders on the routes it shares with you. Good service holds it to ${percent(RIVAL_SHARE.good)}.`]),
    ],
    live,
  };
}

/**
 * A town's panel line where the rival has a platform: what it takes of the riders to its other town
 * when you run that route, else just where it runs. Opens the Rival panel.
 */
export function rivalTownLine(world: World, town: Town, select: (selection: Selection) => void): HTMLElement | null {
  const line = world.rival?.lines.find((l) => l.fromTownId === town.id || l.toTownId === town.id);
  if (!line) return null;
  const other = line.fromTownId === town.id ? line.toTownId : line.fromTownId;
  const short = world.rival!.short;
  const text = rivalContested(world, line)
    ? `${short} to ${townName(world, other)}: takes ${percent(rivalShare(world, town.id, other))} of those riders (${percent(RIVAL_SHARE.good)} at Good) · ${(world.rival!.takenYesterday[town.id] ?? 0).toLocaleString("en-US")} yesterday`
    : `${short} runs to ${townName(world, other)}`;
  return el("p", { className: "status rival-town" }, [
    el("button", { className: "link", title: "The rival railroad", onclick: () => select({ kind: "rival", id: 0 }) }, [rivalFlag(), text]),
  ]);
}

/** The checklist's Happening now row while it surveys a line: where, and when it opens. */
export function rivalSurveyRow(world: World): HTMLElement | null {
  const survey = world.rival?.survey;
  if (!survey) return null;
  return el("li", { className: "happening" }, [
    el("span", { className: "title" }, [`${world.rival!.short} surveying ${between(world, survey.fromTownId, survey.toTownId)}`]),
    el("p", {}, [`Opens ${world.dayName(survey.buildDay)}`]),
  ]);
}
