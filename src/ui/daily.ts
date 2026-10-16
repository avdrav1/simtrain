/** The daily run's result as a few lines to share, and the place words it uses. */
import { RUN_TARGETS_NEEDED, RUN_YEARS } from "../sim/cards";
import { calendarYear } from "../sim/time";
import type { World } from "../sim/world";
import { formatMoney } from "./format";
import type { DailyEntry } from "./progress";

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st… */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

/**
 * "Carnegie daily 2026-10-07", a square for each year (🟩 every target met, 🟨 enough, 🟥 too few, ⬜ a
 * year with no targets, ⬛ not reached), the score or where the run ended with its place on the board
 * when `entry` has one, and the link to play.
 */
export function dailyShareText(world: World, entry: DailyEntry | null): string {
  const run = world.run!;
  const squares = Array.from({ length: RUN_YEARS }, (_, i) => {
    const report = world.years.find((y) => y.year === i + 1);
    if (!report) return "⬛";
    const met = report.targets.filter((t) => t.met).length;
    if (report.targets.length === 0) return "⬜";
    return met === report.targets.length ? "🟩" : met >= RUN_TARGETS_NEEDED ? "🟨" : "🟥";
  }).join("");
  const result = run.status === "won" ? formatMoney(run.score!) : `Run over in ${calendarYear(world.startYear, Math.max(0, (run.endedAt ?? world.time) - 1))}`;
  const place = entry?.rank ? ` · ${ordinal(entry.rank)} of ${entry.completed}` : "";
  return [`Carnegie daily ${run.daily}`, squares, `${result}${place}`, `${location.host}/?daily`].join("\n");
}
