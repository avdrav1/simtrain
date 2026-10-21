/**
 * Playing the same goal game again from the start, and going on to the next campaign map. A game
 * started from a link (?seed=N…) is remembered by that link, with a mark of the map it made; a later
 * visit that resumes the saved game on that same map can follow the link again for a fresh start. The
 * saved game itself doesn't hold its link, so a game resumed from elsewhere (an imported file, an older
 * save) has none, except a campaign map, which its number names.
 */

import { CAMPAIGN } from "../sim/campaign";
import { mapSalt } from "../sim/requests";
import type { World } from "../sim/world";
import { scenarioQuery } from "./scenario";

const KEY = "simtrain.restart";

/** Remembers the link `query` started `world` from. */
export function rememberStart(query: string, world: World): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ query, map: mapSalt(world), year: world.startYear }));
  } catch {
    // Storage blocked: a seeded game just can't be restarted.
  }
}

/** The link that starts this goal game again from day 1, or null when it isn't one or isn't known. Runs have their own way on. */
export function restartQuery(world: World): string | null {
  if (!world.goal || world.run) return null;
  if (world.campaign) return scenarioQuery({ mode: "campaign", seed: null, money: "free", level: world.campaign.level, cheat: world.unlimitedMoney }, () => 0);
  if (world.mission) return scenarioQuery({ mode: "mission", seed: null, money: "free" }, () => 0);
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as { query?: unknown; map?: unknown; year?: unknown } | null;
    if (raw && typeof raw.query === "string" && raw.map === mapSalt(world) && raw.year === world.startYear) return raw.query;
  } catch {
    // Unreadable: nothing to restart from.
  }
  return null;
}

/** The link to the campaign map after this one, once this one is won (winning opens it); null otherwise. */
export function nextMapQuery(world: World): string | null {
  const campaign = world.campaign;
  if (!campaign || world.goal?.status !== "won" || !CAMPAIGN[campaign.level + 1]) return null;
  return scenarioQuery({ mode: "campaign", seed: null, money: "free", level: campaign.level + 1 }, () => 0);
}
