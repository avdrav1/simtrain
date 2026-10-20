/** Turns a pile of playtest games into a Markdown report a person can read in five minutes. */
import { CARDS, type CardId } from "../src/sim/cards";
import type { Bot, GameResult } from "./harness";

const pct = (n: number, of: number) => (of === 0 ? "–" : `${Math.round((100 * n) / of)}%`);
const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n) / 1000).toLocaleString("en-US")}k`;
const median = (xs: number[]) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const fmt = (n: number | null, digits = 1) => (n === null ? "–" : n.toFixed(digits));

function groupBy<T>(xs: T[], key: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const x of xs) {
    const k = key(x);
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push(x);
  }
  return out;
}

export function report(results: GameResult[], bots: Bot[], meta: { commit: string; date: string; seeds: number[] }): string {
  const lines: string[] = [];
  lines.push(`# Carnegie playtest report`);
  lines.push("");
  lines.push(`${meta.date} · commit \`${meta.commit}\` · ${results.length} games · seeds ${meta.seeds[0]}–${meta.seeds.at(-1)}`);
  lines.push("");

  // Things that should never happen.
  const errors = results.filter((r) => r.errors.length > 0);
  const refLost = results.filter((r) => r.bot === "reference" && r.goal === "lost");
  const idleWon = results.filter((r) => r.bot === "idle" && r.goal === "won");
  lines.push(`## Red flags`);
  lines.push("");
  if (errors.length + refLost.length + idleWon.length === 0) lines.push("None: no crashes, every map was winnable by the generator's own plan, and no idle game was won.");
  for (const r of errors) lines.push(`- **Crash** in ${r.mode} seed ${r.seed} (${r.bot}): ${r.errors[0]}`);
  for (const r of refLost) lines.push(`- **Reference plan lost the goal** on ${r.mode} seed ${r.seed}${r.bankrupt ? " (bankrupt)" : ""}: the generator promises every map can be won this way.`);
  for (const r of idleWon) lines.push(`- **Idle bot won** ${r.mode} seed ${r.seed}.`);
  lines.push("");

  // Outcomes by mode and bot.
  lines.push(`## Outcomes`);
  lines.push("");
  lines.push("| Mode | Bot | Games | Goal won | Median win day | Bankrupt | Run won | Median years | Median end cash | Lowest cash (median) | Stuck trains |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|---|");
  for (const [mode, ofMode] of groupBy(results, (r) => r.mode)) {
    for (const bot of bots) {
      const rs = ofMode.filter((r) => r.bot === bot.name);
      if (rs.length === 0) continue;
      const won = rs.filter((r) => r.goal === "won");
      const runs = rs.filter((r) => r.run);
      lines.push(
        `| ${mode} | ${bot.name} | ${rs.length} | ${pct(won.length, rs.length)} | ${fmt(median(won.map((r) => r.goalDay!)), 2)} | ${pct(rs.filter((r) => r.bankrupt).length, rs.length)} | ${runs.length ? pct(runs.filter((r) => r.run!.status === "won").length, runs.length) : "–"} | ${runs.length ? fmt(median(runs.map((r) => r.run!.years)), 0) : "–"} | ${money(median(rs.map((r) => r.finalMoney))!)} | ${money(median(rs.map((r) => r.minMoney))!)} | ${pct(rs.filter((r) => r.stuck.length > 0).length, rs.length)} |`,
      );
    }
  }
  lines.push("");
  const stars = results.filter((r) => r.stars !== null);
  if (stars.length) {
    lines.push("Campaign stars (0–3) by level and bot:");
    lines.push("");
    lines.push(`| Level | ${bots.map((b) => b.name).join(" | ")} |`);
    lines.push(`|---|${bots.map(() => "---").join("|")}|`);
    for (const [mode, rs] of groupBy(stars, (r) => r.mode)) {
      lines.push(`| ${mode} | ${bots.map((b) => rs.find((r) => r.bot === b.name)?.stars ?? "–").join(" | ")} |`);
    }
    lines.push("");
  }

  // Why runs end.
  const runs = results.filter((r) => r.run);
  if (runs.length) {
    lines.push(`## How runs end`);
    lines.push("");
    lines.push("| Bot | Lost: goal | Lost: bankrupt | Lost: targets | Won | Missed targets (count) |");
    lines.push("|---|---|---|---|---|---|");
    for (const bot of bots) {
      const rs = runs.filter((r) => r.bot === bot.name);
      if (!rs.length) continue;
      const missed = new Map<string, number>();
      for (const r of rs) for (const y of r.yearTargets) for (const m of y.missed) {
        const k = m.replace(/[\d,$]+/g, "#");
        missed.set(k, (missed.get(k) ?? 0) + 1);
      }
      const by = (reason: string) => rs.filter((r) => r.run!.reason === reason).length;
      lines.push(
        `| ${bot.name} | ${by("goal")} | ${by("bankrupt")} | ${by("targets")} | ${rs.filter((r) => r.run!.status === "won").length} | ${[...missed].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (${n})`).join("; ") || "–"} |`,
      );
    }
    lines.push("");

    // Year one's net-worth target against what the company actually gained.
    const year1 = runs.flatMap((r) => {
      const y = r.yearTargets.find((t) => t.year === 1);
      const name = y && [...y.met, ...y.missed].find((n) => n.startsWith("Net worth of"));
      const start = r.days.find((d) => d.day === 1);
      const end = r.days.find((d) => d.day === 12);
      if (!name || !start || !end) return [];
      const target = Number(name.replace(/\D/g, ""));
      return [{ bot: r.bot, asked: target - start.netWorth, gained: end.netWorth - start.netWorth, met: y!.met.includes(name) }];
    });
    if (year1.length) {
      lines.push("Year one's net-worth target, measured from the first morning after the goal:");
      lines.push("");
      lines.push("| Bot | Runs | Gain asked (median) | Gain made (median) | Met |");
      lines.push("|---|---|---|---|---|");
      for (const [bot, ys] of groupBy(year1, (y) => y.bot)) {
        lines.push(`| ${bot} | ${ys.length} | ${money(median(ys.map((y) => y.asked))!)} | ${money(median(ys.map((y) => y.gained))!)} | ${ys.filter((y) => y.met).length} |`);
      }
      lines.push("");
    }

    // Cards: only meaningful for bots that get past the goal.
    const carded = runs.filter((r) => r.goal === "won");
    if (carded.length) {
      lines.push(`## Cards (runs where the goal was won)`);
      lines.push("");
      lines.push("Each row: games where the card was held at the end, how many years those runs lasted, and how they ended. Cards are picked at random by the harness, so this shows each card's effect only roughly; run more seeds for firmer numbers.");
      lines.push("");
      lines.push("| Card | Kind | Held | Median years | Bankrupt | Won |");
      lines.push("|---|---|---|---|---|---|");
      const ids = Object.keys(CARDS) as CardId[];
      const rows = ids
        .map((id) => {
          const rs = carded.filter((r) => r.run!.cards.includes(id));
          return { id, rs };
        })
        .filter((x) => x.rs.length > 0)
        .sort((a, b) => median(b.rs.map((r) => r.run!.years))! - median(a.rs.map((r) => r.run!.years))!);
      for (const { id, rs } of rows) {
        lines.push(
          `| ${CARDS[id].name} | ${CARDS[id].kind} | ${rs.length} | ${fmt(median(rs.map((r) => r.run!.years)), 0)} | ${pct(rs.filter((r) => r.bankrupt).length, rs.length)} | ${pct(rs.filter((r) => r.run!.status === "won").length, rs.length)} |`,
        );
      }
      lines.push("");
    }
  }

  // Money: where it goes, for bots that build.
  lines.push(`## Where the money went (median per game)`);
  lines.push("");
  lines.push("| Mode | Bot | Fares | Freight | Running | Upkeep | Interest | Building |");
  lines.push("|---|---|---|---|---|---|---|---|");
  for (const [mode, ofMode] of groupBy(results, (r) => r.mode)) {
    for (const bot of bots) {
      const rs = ofMode.filter((r) => r.bot === bot.name);
      if (!rs.length || bot.name === "idle") continue;
      const m = (k: string) => money(median(rs.map((r) => r.ledger[k] ?? 0))!);
      lines.push(`| ${mode} | ${bot.name} | ${m("fares")} | ${m("freight")} | ${m("running")} | ${m("upkeep")} | ${m("interest")} | ${m("building")} |`);
    }
  }
  lines.push("");

  // Per-train economics: which kinds of service pay.
  const trains = results.flatMap((r) => r.trainYear.map((t) => ({ ...t, bot: r.bot })));
  if (trains.length) {
    lines.push(`## Do trains pay for themselves? (whole-game books, all games)`);
    lines.push("");
    lines.push("Running cost only: track and station upkeep come on top.");
    lines.push("");
    lines.push("| Bot | Train | Count | Earning more than running cost | Median earned − running |");
    lines.push("|---|---|---|---|---|");
    for (const [key, ts] of groupBy(trains, (t) => `${t.bot} | ${t.kind}, ${t.cars} car${t.cars === 1 ? "" : "s"}`)) {
      lines.push(`| ${key} | ${ts.length} | ${pct(ts.filter((t) => t.earned > t.running).length, ts.length)} | ${money(median(ts.map((t) => t.earned - t.running))!)} |`);
    }
    lines.push("");
  }

  // What the game told players.
  const news = new Map<string, { n: number; example: string }>();
  for (const r of results) for (const text of r.badNews) {
    const key = text.replace(/^day [\d.]+: /, "").replace(/[\d,.$]+/g, "#").replace(/(from|in|at|to) [A-Z][\w ]+/g, "$1 …");
    const e = news.get(key) ?? { n: 0, example: text };
    e.n++;
    news.set(key, e);
  }
  lines.push(`## Bad news players saw (games it appeared in)`);
  lines.push("");
  if (news.size === 0) lines.push("None.");
  for (const [, { n, example }] of [...news].sort((a, b) => b[1].n - a[1].n).slice(0, 15)) lines.push(`- ${n}× — ${example.replace(/^day [\d.]+: /, "")}`);
  lines.push("");

  // Stuck trains vs. whether the game said anything.
  const stuck = results.filter((r) => r.stuck.length > 0);
  if (stuck.length) {
    lines.push(`## Stuck trains`);
    lines.push("");
    lines.push(`${stuck.length} games had a train blocked or without a route for 6+ game hours. Did the game's news mention it? Check the bad-news list above.`);
    lines.push("");
    for (const r of stuck.slice(0, 10)) {
      lines.push(`- ${r.mode} seed ${r.seed} (${r.bot}): ${r.stuck.map((s) => `${s.trainName} ${s.status} from day ${s.fromDay.toFixed(1)} for ${Math.round(s.hours)} h`).join("; ")}${r.bankrupt ? " → bankrupt" : ""}`);
    }
    lines.push("");
  }

  // The bots' own notes on what got in their way.
  const notes = new Map<string, number>();
  for (const r of results) for (const l of new Set(r.botLog.map((l) => l.replace(/^day [\d.]+: /, "").replace(/\$[\d,]+|\d+(\.\d+)?/g, "#").replace(/(?<=\S )[A-Z][a-z]+( [A-Z][a-z]+)*/g, "…")))) notes.set(l, (notes.get(l) ?? 0) + 1);
  lines.push(`## Bot notes (games each came up in)`);
  lines.push("");
  for (const [l, n] of [...notes].sort((a, b) => b[1] - a[1]).slice(0, 20)) lines.push(`- ${n}× ${l}`);
  lines.push("");

  lines.push(`## The bots`);
  lines.push("");
  for (const b of bots) lines.push(`- **${b.name}**: ${b.description}`);
  lines.push("");
  return lines.join("\n");
}
