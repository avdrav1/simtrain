/**
 * `pnpm playtest`: every bot on every mode over a range of seeds; writes playtest/reports/latest.md and .json.
 *
 * PLAYTEST_SEEDS=1-20   seeds to play (a range or a comma list)
 * PLAYTEST_BOTS=greedy,builder   bots to use (default: all)
 * PLAYTEST_MODES=scenario/normal,run/0,campaign   modes (default: scenario/normal, run/0, campaign)
 *   scenario/<small|normal|large|huge>, run/<heat 0–5>, campaign (all six levels, seed ignored)
 * PLAYTEST_OUT=playtest/reports/latest   where to write (no extension)
 */
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { it } from "vitest";
import { CAMPAIGN } from "../src/sim/campaign";
import type { MapSize } from "../src/sim/scenario";
import { BOTS } from "./bots";
import { type GameResult, type Mode, playGame } from "./harness";
import { report } from "./report";

function seeds(spec: string): number[] {
  return spec.split(",").flatMap((part) => {
    const [a, b] = part.split("-").map(Number);
    return b === undefined ? [a!] : Array.from({ length: b - a! + 1 }, (_, i) => a! + i);
  });
}

function modes(spec: string): Mode[] {
  return spec.split(",").flatMap((m): Mode[] => {
    const [kind, arg] = m.split("/");
    if (kind === "scenario") return [{ kind: "scenario", size: (arg ?? "normal") as MapSize }];
    if (kind === "run") return [{ kind: "run", heat: Number(arg ?? 0) }];
    if (kind === "campaign") return CAMPAIGN.map((_, level) => ({ kind: "campaign", level }));
    throw new Error(`unknown mode ${m}`);
  });
}

it("playtest", () => {
  const seedList = seeds(process.env.PLAYTEST_SEEDS ?? "1-20");
  const botList = (process.env.PLAYTEST_BOTS ?? Object.keys(BOTS).join(",")).split(",").map((name) => {
    const bot = BOTS[name];
    if (!bot) throw new Error(`unknown bot ${name}; have ${Object.keys(BOTS).join(", ")}`);
    return bot;
  });
  const modeList = modes(process.env.PLAYTEST_MODES ?? "scenario/normal,run/0,campaign");
  const out = process.env.PLAYTEST_OUT ?? "playtest/reports/latest";
  const results: GameResult[] = [];
  const started = Date.now();
  for (const mode of modeList) {
    // A campaign level is one fixed map: one game per bot.
    const seedsHere = mode.kind === "campaign" ? [0] : seedList;
    for (const seed of seedsHere) for (const bot of botList) results.push(playGame(bot, mode, seed));
  }
  let commit = "unknown";
  try {
    commit = execSync("git rev-parse --short HEAD").toString().trim();
  } catch {}
  const md = report(results, botList, { commit, date: new Date().toISOString().slice(0, 10), seeds: seedList });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(`${out}.md`, md);
  writeFileSync(`${out}.json`, JSON.stringify(results, null, 1));
  console.log(`${results.length} games in ${((Date.now() - started) / 1000).toFixed(0)} s → ${out}.md`);
});
