interface Env {
  DB: D1Database;
}

type Row = Record<string, string | number | null>;

/** The live game; other hosts are previews, local runs, and simtrain.pages.dev before 17 October 2026. */
const PRODUCTION = "carnegiegame.com";
const DAY_MS = 86_400_000;
/** Game minutes in a game day (src/sim/time.ts). */
const MINUTES_PER_DAY = 1440;
const PERIODS = [
  ["1", "24 hours"],
  ["7", "7 days"],
  ["30", "30 days"],
  ["90", "90 days"],
  ["all", "All time"],
] as const;
/** How a visit began (session_start's kind), in display order. */
const KINDS = [
  ["new", "New map"],
  ["campaign", "Campaign"],
  ["mission", "Mission"],
  ["resumed", "Resumed"],
  ["showcase", "Showcase"],
  ["showcase-developed", "Developed showcase"],
  ["run", "Run"],
  ["daily", "Daily run"],
  ["menu", "Start menu only"],
] as const;
/** Time-on-page bands for visits, upper bounds in seconds. */
const LENGTHS = [
  [30, "Under 30 s"],
  [120, "30 s – 2 min"],
  [600, "2 – 10 min"],
  [1800, "10 – 30 min"],
  [Infinity, "30 min or more"],
] as const;

/**
 * How far a game on a new or campaign map got, in the order the checklist walks a player through it.
 * Each stage is the event that marks it, as a condition on an events row.
 */
const STAGES = [
  ["Started a map", "name = 'session_start'"],
  ["Built a station", "name = 'step_done' AND json_extract(props, '$.step') = 'station'"],
  ["Built a second station", "name = 'step_done' AND json_extract(props, '$.step') = 'second'"],
  ["Laid track between them", "name = 'step_done' AND json_extract(props, '$.step') = 'track'"],
  ["Put a train on", "name = 'step_done' AND json_extract(props, '$.step') = 'train'"],
  ["Gave it stops in both towns", "name = 'step_done' AND json_extract(props, '$.step') = 'timetable'"],
  ["Ran it from town to town", "name = 'step_done' AND json_extract(props, '$.step') = 'run'"],
  ["Earned the first fare", "name = 'first_fare'"],
  ["Turned a profit for a day", "name = 'step_done' AND json_extract(props, '$.step') = 'profit'"],
  ["Won the goal", "name = 'goal_end' AND json_extract(props, '$.status') = 'won'"],
  ["Closed a year's books", "name = 'year_closed'"],
] as const;

// Every query but hosts, testers and refs takes ?1 = earliest received_at, ?2 = host ('' for every host),
// ?3 = tester tag ('' for everyone), ?4 = one visit's id ('' for every visit) and ?5 = a `?ref=` tag ('' for every
// source): the visits whose game, or trailer page, was opened from a link carrying it.
const WHERE = `received_at >= ?1 AND (?2 = '' OR host = ?2) AND (?3 = '' OR tester = ?3) AND (?4 = '' OR session = ?4)
  AND (?5 = '' OR session IN (SELECT session FROM events WHERE name IN ('session_start', 'trailer_view') AND json_extract(props, '$.ref') = ?5))`;
/** The game's own events: the trailer page (/trailer) sends events of its own, and a look at it isn't a visit to the game. */
const GAME = "substr(name, 1, 8) <> 'trailer_'";
/**
 * One row per visit: its longest time on the page, from session_end or the latest heartbeat, so a
 * visit whose tab was killed still counts. A bare column beside max() comes from the row holding the
 * maximum, so `props` is the state of play at that moment.
 */
const VISITS = `SELECT session, max(json_extract(props, '$.seconds')) AS seconds, props FROM events WHERE ${WHERE} AND name IN ('session_end', 'heartbeat') GROUP BY session`;
/** Each event that marks a stage, with the stage's index and when in the visit it came (ms since the page loaded). */
const STAGE_ROWS = `SELECT session, t, CASE ${STAGES.map(([, when], i) => `WHEN ${when} THEN ${i}`).join(" ")} END AS stage
  FROM events WHERE ${WHERE} AND name IN ('session_start', 'step_done', 'first_fare', 'goal_end', 'year_closed')`;
/** Visits that started a new or campaign map: the ones with the checklist and a goal. */
const GAME_STARTS = `SELECT session FROM events WHERE ${WHERE} AND name = 'session_start' AND json_extract(props, '$.kind') IN ('new', 'campaign')`;
const QUERIES = {
  hosts: `SELECT host, count(DISTINCT session) AS visits FROM events WHERE received_at >= ?1 AND ${GAME} GROUP BY host ORDER BY visits DESC`,
  testers: `SELECT tester, count(DISTINCT session) AS visits, max(received_at) AS last FROM events
    WHERE received_at >= ?1 AND tester IS NOT NULL GROUP BY tester ORDER BY last DESC`,
  refs: `SELECT json_extract(props, '$.ref') AS ref, count(DISTINCT session) AS visits FROM events
    WHERE received_at >= ?1 AND name IN ('session_start', 'trailer_view') AND json_extract(props, '$.ref') IS NOT NULL
    GROUP BY ref ORDER BY visits DESC LIMIT 30`,
  overview: `SELECT count(DISTINCT session) AS visits, sum(name = 'error') AS errors,
      count(DISTINCT CASE WHEN name = 'error' THEN session END) AS errorVisits, sum(name = 'bankrupt') AS bankrupt,
      min(received_at) AS first, max(received_at) AS last
    FROM events WHERE ${WHERE} AND ${GAME}`,
  daily: `SELECT date(received_at / 1000, 'unixepoch') AS day, json_extract(props, '$.kind') AS kind, count(*) AS n
    FROM events WHERE ${WHERE} AND name = 'session_start' GROUP BY day, kind ORDER BY day DESC LIMIT 1000`,
  medianSeconds: `SELECT seconds FROM (${VISITS}) ORDER BY seconds LIMIT 1 OFFSET (SELECT count(*) / 2 FROM (${VISITS}))`,
  lengths: `SELECT CASE ${LENGTHS.slice(0, -1)
    .map(([max], i) => `WHEN seconds < ${max} THEN ${i}`)
    .join(" ")} ELSE ${LENGTHS.length - 1} END AS band, count(*) AS n
    FROM (${VISITS}) GROUP BY band`,
  endings: `SELECT s.kind AS kind, count(*) AS ended, sum(json_extract(v.props, '$.stations') > 0) AS stations,
      sum(json_extract(v.props, '$.trains') > 0) AS trains, avg(json_extract(v.props, '$.day')) AS day
    FROM (${VISITS}) v JOIN (SELECT session, json_extract(props, '$.kind') AS kind FROM events WHERE ${WHERE} AND name = 'session_start') s
      ON s.session = v.session
    GROUP BY s.kind`,
  // The first time each game-starting visit reached each stage.
  progress: `SELECT p.session, p.stage, min(p.t) AS t FROM (${STAGE_ROWS}) p JOIN (${GAME_STARTS}) s ON s.session = p.session
    WHERE p.stage IS NOT NULL GROUP BY p.session, p.stage`,
  recent: `SELECT s.received_at, s.country, s.kind, s.campaign, s.mission, s.touch, s.towns, s.ref, s.via, s.referrer, v.seconds,
      json_extract(v.props, '$.day') AS day, json_extract(v.props, '$.connected') AS connected, json_extract(v.props, '$.stations') AS stations,
      json_extract(v.props, '$.trains') AS trains, json_extract(v.props, '$.goal') AS goal, f.furthest
    FROM (SELECT session, received_at, country, json_extract(props, '$.kind') AS kind, json_extract(props, '$.campaign') AS campaign,
        json_extract(props, '$.mission') AS mission, json_extract(props, '$.touch') AS touch, json_extract(props, '$.towns') AS towns,
        json_extract(props, '$.ref') AS ref, json_extract(props, '$.via') AS via, json_extract(props, '$.referrer') AS referrer
      FROM events WHERE ${WHERE} AND name = 'session_start') s
    LEFT JOIN (${VISITS}) v ON v.session = s.session
    LEFT JOIN (SELECT session, max(stage) AS furthest FROM (${STAGE_ROWS}) GROUP BY session) f ON f.session = s.session
    ORDER BY s.received_at DESC LIMIT 50`,
  tour: `SELECT json_extract(props, '$.tour') AS tour, json_extract(props, '$.full') AS full, json_extract(props, '$.completed') AS completed,
      json_extract(props, '$.stop') AS stop, json_extract(props, '$.stops') AS stops, count(*) AS n
    FROM events WHERE ${WHERE} AND name = 'tour_end' GROUP BY 1, 2, 3, 4, 5 ORDER BY tour, full DESC, stop`,
  steps: `SELECT json_extract(props, '$.step') AS step, count(DISTINCT session) AS visits, avg(json_extract(props, '$.minutes')) AS minutes
    FROM events WHERE ${WHERE} AND name = 'step_done' GROUP BY step ORDER BY visits DESC`,
  firstFare: `SELECT json_extract(props, '$.kind') AS kind, count(*) AS n, avg(json_extract(props, '$.minutes')) AS minutes
    FROM events WHERE ${WHERE} AND name = 'first_fare' GROUP BY kind`,
  speeds: `SELECT json_extract(props, '$.speed') AS speed, count(DISTINCT session) AS visits
    FROM events WHERE ${WHERE} AND name = 'speed_change' GROUP BY speed ORDER BY speed`,
  campaignStarts: `SELECT json_extract(props, '$.campaign') AS level, json_extract(props, '$.mission') AS mission, count(*) AS n
    FROM events WHERE ${WHERE} AND name = 'session_start' AND json_extract(props, '$.kind') IN ('new', 'campaign', 'mission') GROUP BY 1, 2`,
  goals: `SELECT json_extract(props, '$.campaign') AS level, json_extract(props, '$.mission') AS mission, json_extract(props, '$.status') AS status,
      json_extract(props, '$.bankrupt') AS bankrupt, count(*) AS n, avg(json_extract(props, '$.stars')) AS stars,
      avg(json_extract(props, '$.minutes')) AS minutes
    FROM events WHERE ${WHERE} AND name = 'goal_end' GROUP BY 1, 2, 3, 4`,
  years: `SELECT json_extract(props, '$.year') AS year, count(DISTINCT session) AS visits, avg(json_extract(props, '$.profit')) AS profit,
      avg(json_extract(props, '$.netWorth')) AS netWorth, avg(json_extract(props, '$.riders')) AS riders
    FROM events WHERE ${WHERE} AND name = 'year_closed' GROUP BY year ORDER BY year`,
  devices: `SELECT json_extract(props, '$.touch') AS touch, count(*) AS n FROM events WHERE ${WHERE} AND name = 'session_start' GROUP BY touch`,
  // Where visits came from: each game visit with its source and how far it got, and each look at the trailer page.
  sourceVisits: `SELECT s.session, s.ref, s.via, s.referrer, s.kind, v.seconds, json_extract(v.props, '$.stations') AS stations,
      EXISTS (SELECT 1 FROM events f WHERE f.session = s.session AND f.name = 'first_fare') AS fare
    FROM (SELECT session, json_extract(props, '$.ref') AS ref, json_extract(props, '$.via') AS via, json_extract(props, '$.referrer') AS referrer,
        json_extract(props, '$.kind') AS kind
      FROM events WHERE ${WHERE} AND name = 'session_start') s
    LEFT JOIN (${VISITS}) v ON v.session = s.session
    LIMIT 20000`,
  trailerViews: `SELECT session, max(CASE WHEN name = 'trailer_view' THEN json_extract(props, '$.ref') END) AS ref,
      max(CASE WHEN name = 'trailer_view' THEN json_extract(props, '$.referrer') END) AS referrer, max(name = 'trailer_view') AS viewed,
      max(name = 'trailer_play') AS played, max(name = 'trailer_click') AS clicked, max(json_extract(props, '$.watched')) AS watched
    FROM events WHERE ${WHERE} AND name IN ('trailer_view', 'trailer_play', 'trailer_click', 'trailer_end') GROUP BY session LIMIT 20000`,
  countries: `SELECT country, count(DISTINCT session) AS visits FROM events WHERE ${WHERE} AND ${GAME} GROUP BY country ORDER BY visits DESC LIMIT 15`,
  builds: `SELECT build, count(DISTINCT session) AS visits, count(DISTINCT CASE WHEN name = 'error' THEN session END) AS errorVisits,
      min(received_at) AS first, max(received_at) AS last
    FROM events WHERE ${WHERE} AND ${GAME} GROUP BY build ORDER BY last DESC LIMIT 15`,
  // A bare column beside max() takes its value from the row holding the maximum: the latest stack.
  errors: `SELECT json_extract(props, '$.message') AS message, count(*) AS n, count(DISTINCT session) AS visits,
      group_concat(DISTINCT build) AS builds, max(received_at) AS last, json_extract(props, '$.stack') AS stack
    FROM events WHERE ${WHERE} AND name = 'error' GROUP BY message ORDER BY n DESC LIMIT 20`,
  reports: `SELECT id, received_at, country, build, session, tester, note, context, length(save) AS saveBytes
    FROM reports WHERE ${WHERE} ORDER BY received_at DESC LIMIT 50`,
  // Event by event, only when looking at one tester or one visit.
  log: `SELECT session, received_at, t, name, props FROM events WHERE ${WHERE} AND (?3 <> '' OR ?4 <> '')
    ORDER BY session, t LIMIT 3000`,
};

type Results = { [K in keyof typeof QUERIES]: Row[] };

function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function int(value: unknown): string {
  return Math.round(num(value)).toLocaleString("en-US");
}

/** `part` as a share of `whole`, or a dash when there is nothing to share. */
function pct(part: unknown, whole: unknown): string {
  return num(whole) > 0 ? `${Math.round((100 * num(part)) / num(whole))}%` : "–";
}

function dollars(value: unknown): string {
  const n = Math.round(num(value));
  return `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US")}`;
}

function duration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
  const minutes = Math.round(s / 60);
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** The median of `values`, or null for none. */
function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function when(ms: unknown): string {
  return ms === null || ms === undefined ? "–" : `${new Date(num(ms)).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** The game day a count of game minutes falls on. */
function gameDay(minutes: unknown): string {
  return minutes === null ? "–" : `day ${Math.floor(num(minutes) / MINUTES_PER_DAY) + 1}`;
}

function bar(value: number, max: number, cls = ""): string {
  return `<span class="bar ${cls}" style="width:${max > 0 ? ((100 * value) / max).toFixed(1) : 0}%"></span>`;
}

function table(head: string[], rows: string[][], empty = "Nothing yet."): string {
  if (rows.length === 0) return `<p class="empty">${empty}</p>`;
  return `<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;
}

function link(params: URLSearchParams, key: string, value: string, label: string): string {
  const next = new URLSearchParams(params);
  next.set(key, value);
  const current = params.get(key) === value;
  return `<a href="?${esc(next)}"${current ? ' class="current" aria-current="true"' : ""}>${esc(label)}</a>`;
}

/** A visit's source, to group by: its `?ref=` tag, else the site the browser says sent it, else nothing known. */
function sourceKey(row: Row): string {
  return row.ref ? `ref:${row.ref}` : row.referrer ? `site:${row.referrer}` : "";
}

/** A source as the dashboard shows it, the ref tags linking to every figure for that tag. */
function sourceLabel(key: string, params: URLSearchParams): string {
  if (key.startsWith("ref:")) {
    const only = new URLSearchParams(params);
    only.set("ref", key.slice(4));
    return `<a href="?${esc(only)}"><code>${esc(key.slice(4))}</code></a>`;
  }
  return key.startsWith("site:") ? `from ${esc(key.slice(5))}` : `<span class="muted">Direct or unknown</span>`;
}

function render(r: Results, params: URLSearchParams): string {
  const overview = r.overview[0] ?? {};
  const starts = new Map<string, number>();
  for (const row of r.daily) starts.set(String(row.kind), (starts.get(String(row.kind)) ?? 0) + num(row.n));
  const median = r.medianSeconds[0]?.seconds;

  const cards = [
    ["Visits", int(overview.visits), "page loads that sent anything"],
    ["New maps", int(starts.get("new")), "games started on a new map"],
    ["Campaign", int(starts.get("campaign")), "campaign maps started"],
    ["Missions", int(starts.get("mission")), "missions started"],
    ["Resumed", int(starts.get("resumed")), "saved games continued"],
    ["Median visit", median === undefined || median === null ? "–" : duration(num(median)), "time on the page"],
    ["Visits with an error", int(overview.errorVisits), `${int(overview.errors)} errors in all`],
    ["Bankruptcies", int(overview.bankrupt), "outside a goal"],
  ]
    .map(([title, value, note]) => `<div class="card"><div class="label">${title}</div><div class="value">${value}</div><div class="note">${note}</div></div>`)
    .join("");

  // Visits by day, one stacked bar per day.
  const days = new Map<string, Map<string, number>>();
  for (const row of r.daily) {
    const day = days.get(String(row.day)) ?? new Map<string, number>();
    day.set(String(row.kind), num(row.n));
    days.set(String(row.day), day);
  }
  const busiest = Math.max(0, ...[...days.values()].map((d) => [...d.values()].reduce((a, b) => a + b, 0)));
  const dailyRows = [...days].map(([day, kinds]) => {
    const total = [...kinds.values()].reduce((a, b) => a + b, 0);
    const known = KINDS.map(([k]) => k as string);
    const other = [...kinds].filter(([k]) => !known.includes(k)).reduce((a, [, n]) => a + n, 0);
    const stack = KINDS.map(([k]) => bar(kinds.get(k) ?? 0, busiest, `k-${k}`)).join("") + bar(other, busiest, "k-other");
    return [esc(day), `<div class="stack">${stack}</div>`, int(total)];
  });
  const legend = KINDS.map(([k, label]) => `<span class="key"><span class="swatch k-${k}"></span>${label}</span>`).join("");

  const lengthCounts = LENGTHS.map((_, i) => num(r.lengths.find((row) => row.band === i)?.n));
  const ended = lengthCounts.reduce((a, b) => a + b, 0);
  const longest = Math.max(0, ...lengthCounts);
  const lengthRows = LENGTHS.map(([, label], i) => [label, int(lengthCounts[i]), pct(lengthCounts[i], ended), bar(lengthCounts[i]!, longest)]);

  const endingRows = KINDS.map(([k, label]) => [label, r.endings.find((row) => row.kind === k)] as const)
    .filter(([, row]) => row !== undefined)
    .map(([label, row]) => [label, int(row!.ended), pct(row!.stations, row!.ended), pct(row!.trains, row!.ended), row!.day === null ? "–" : `day ${num(row!.day).toFixed(1)}`]);

  // Rows with no tour kind come from before the first game had a tour of its own.
  const TOURS: Record<string, string> = { first: "First game", welcome: "Welcome card", full: "Full tour" };
  const tourRows = r.tour.map((row) => [
    row.tour === null ? (num(row.full) ? "Full (before)" : "Short (before)") : esc(TOURS[String(row.tour)] ?? row.tour),
    num(row.completed) ? "Finished" : `Closed at stop ${int(row.stop)} of ${int(row.stops)}`,
    int(row.n),
  ]);

  const newMaps = (starts.get("new") ?? 0) + (starts.get("campaign") ?? 0);
  const topStep = Math.max(0, ...r.steps.map((row) => num(row.visits)));
  const stepRows = r.steps.map((row) => [`<code>${esc(row.step)}</code>`, int(row.visits), pct(row.visits, newMaps), gameDay(row.minutes), bar(num(row.visits), topStep)]);
  const firstFareRows = r.firstFare.map((row) => [row.kind === "freight" ? "Freight pay" : "Fares", int(row.n), gameDay(row.minutes)]);
  const speedRows = r.speeds.map((row) => [`${esc(row.speed)}×`, int(row.visits)]);

  // One row per campaign level and per mission, and one for goals on a plain new map.
  const levels = new Set<string>([...r.campaignStarts, ...r.goals].map((row) => JSON.stringify([row.level, row.mission ?? null])));
  const goalRows = [...levels]
    .map((key) => JSON.parse(key) as [number | null, string | null])
    .sort(([a, m], [b, n]) => (m ?? "").localeCompare(n ?? "") || (a ?? 0) - (b ?? 0))
    .map(([level, mission]) => {
      const same = (row: Row) => row.level === level && (row.mission ?? null) === mission;
      const goals = r.goals.filter(same);
      const count = (match: (row: Row) => boolean) => goals.filter(match).reduce((a, row) => a + num(row.n), 0);
      const won = goals.find((row) => row.status === "won");
      return [
        mission !== null ? `Mission: ${esc(mission)}` : level === null ? "New map" : `Campaign ${esc(level)}`,
        int(r.campaignStarts.find(same)?.n),
        int(count((row) => row.status === "won")),
        int(count((row) => row.status === "lost" && !num(row.bankrupt))),
        int(count((row) => row.status === "lost" && num(row.bankrupt) > 0)),
        won ? gameDay(won.minutes) : "–",
        won?.stars === null || won === undefined ? "–" : num(won.stars).toFixed(1),
      ];
    });

  // How far each game got: the stages it reached, when, and the furthest. Only games whose start is in
  // the period count, so every stage is a share of the same starts.
  const reached = new Map<string, Map<number, number>>();
  for (const row of r.progress) {
    const stages = reached.get(String(row.session)) ?? new Map<number, number>();
    stages.set(num(row.stage), num(row.t));
    reached.set(String(row.session), stages);
  }
  const games = [...reached.values()].filter((stages) => stages.has(0));
  const furthest = games.map((stages) => Math.max(...stages.keys()));
  const progressRows = STAGES.map(([label], i) => {
    const times = games.flatMap((stages) => (stages.has(i) ? [stages.get(i)!] : []));
    const before = i === 0 ? null : games.filter((stages) => stages.has(i - 1)).length;
    const typical = medianOf(times);
    return [
      label,
      int(times.length),
      pct(times.length, games.length),
      before === null ? "–" : pct(times.length, before),
      i === 0 || typical === null ? "–" : duration(typical / 1000),
      int(furthest.filter((f) => f === i).length),
      bar(times.length, games.length),
    ];
  });

  const kindLabels: Record<string, string> = Object.fromEntries(KINDS);
  const GOALS: Record<string, string> = { playing: "Playing", won: "Won", lost: "Lost" };
  const recentRows = r.recent.map((row) => {
    const checklist = row.kind === "new" || row.kind === "campaign";
    // The start menu's map is scenery: its state of play says nothing about the visitor.
    const played = row.kind !== "menu" && row.seconds !== null;
    return [
      new Date(num(row.received_at)).toISOString().slice(5, 16).replace("T", " "),
      esc(kindLabels[String(row.kind)] ?? row.kind) + (row.campaign === null ? "" : ` ${esc(row.campaign)}`) + (row.mission ? `: ${esc(row.mission)}` : ""),
      num(row.touch) ? "Touch" : "Mouse",
      esc(row.country || "–"),
      sourceLabel(sourceKey(row), params) + (row.via === "trailer" ? ` <span class="muted">via trailer</span>` : ""),
      row.seconds === null ? "–" : duration(num(row.seconds)),
      checklist && row.furthest !== null ? esc(STAGES[num(row.furthest)]?.[0]) : "–",
      played ? `${int(row.stations)} / ${int(row.trains)}` : "–",
      played && row.connected !== null ? `${int(row.connected)} of ${int(row.towns)}` : "–",
      played && row.day !== null ? `day ${int(row.day)}` : "–",
      played ? esc(GOALS[String(row.goal)] ?? "–") : "–",
    ];
  });

  // Where visits came from, one row per source: the trailer page's funnel, then the game visits it and the rest brought.
  type Tally = { views: number; played: number; watched: number[]; clicked: number; visits: number; viaTrailer: number; started: number; stations: number; fares: number; seconds: number[] };
  const sources = new Map<string, Tally>();
  const tally = (key: string): Tally => {
    let t = sources.get(key);
    if (!t) sources.set(key, (t = { views: 0, played: 0, watched: [], clicked: 0, visits: 0, viaTrailer: 0, started: 0, stations: 0, fares: 0, seconds: [] }));
    return t;
  };
  for (const row of r.trailerViews) {
    if (!num(row.viewed)) continue;
    const t = tally(sourceKey(row));
    t.views++;
    if (num(row.played)) {
      t.played++;
      t.watched.push(num(row.watched));
    }
    if (num(row.clicked)) t.clicked++;
  }
  for (const row of r.sourceVisits) {
    const t = tally(sourceKey(row));
    t.visits++;
    if (row.via === "trailer") t.viaTrailer++;
    if (["new", "campaign", "mission"].includes(String(row.kind))) t.started++;
    if (num(row.stations) > 0) t.stations++;
    if (num(row.fare)) t.fares++;
    if (row.seconds !== null) t.seconds.push(num(row.seconds));
  }
  const sourceRows = [...sources]
    .sort(([a, x], [b, y]) => y.visits + y.views - (x.visits + x.views) || a.localeCompare(b))
    .map(([key, t]) => {
      const watched = medianOf(t.watched);
      const time = medianOf(t.seconds);
      return [
        sourceLabel(key, params),
        int(t.views),
        `${int(t.played)} <span class="muted">${pct(t.played, t.views)}</span>`,
        watched === null ? "–" : duration(watched),
        `${int(t.clicked)} <span class="muted">${pct(t.clicked, t.views)}</span>`,
        int(t.visits),
        int(t.viaTrailer),
        `${int(t.started)} <span class="muted">${pct(t.started, t.visits)}</span>`,
        `${int(t.stations)} <span class="muted">${pct(t.stations, t.visits)}</span>`,
        `${int(t.fares)} <span class="muted">${pct(t.fares, t.visits)}</span>`,
        time === null ? "–" : duration(time),
      ];
    });

  const yearRows = r.years.map((row) => [esc(row.year), int(row.visits), dollars(row.profit), dollars(row.netWorth), int(row.riders)]);

  const touchTotal = r.devices.reduce((a, row) => a + num(row.n), 0);
  const deviceRows = r.devices.map((row) => [num(row.touch) ? "Touch screen" : "Mouse", int(row.n), pct(row.n, touchTotal)]);
  const countryRows = r.countries.map((row) => [esc(row.country || "unknown"), int(row.visits), pct(row.visits, overview.visits)]);

  const buildRows = r.builds.map((row) => [`<code>${esc(row.build)}</code>`, int(row.visits), pct(row.errorVisits, row.visits), when(row.first), when(row.last)]);
  const errorRows = r.errors.map((row) => [
    `<details><summary>${esc(row.message)}</summary><pre>${esc(row.stack)}</pre></details>`,
    int(row.n),
    int(row.visits),
    String(row.builds ?? "")
      .split(",")
      .map((b) => `<code>${esc(b)}</code>`)
      .join(" "),
    when(row.last),
  ]);

  const reportRows = r.reports.map((row) => {
    const context = JSON.parse(String(row.context)) as Record<string, unknown>;
    const visit = new URLSearchParams({ days: "all", host: "all", visit: String(row.session) });
    return [
      when(row.received_at),
      row.tester === null ? "–" : `<code>${esc(row.tester)}</code>`,
      `<div class="note-text">${esc(row.note)}</div>`,
      Object.entries(context)
        .map(([key, value]) => `${esc(key)}: ${esc(value)}`)
        .join(" · "),
      row.saveBytes === null ? "–" : `<a href="/admin/reports/${num(row.id)}">Download</a> <span class="muted">(${Math.ceil(num(row.saveBytes) / 1024)} KB zipped)</span>`,
      `<a href="?${esc(visit)}">Events</a> <code>${esc(String(row.session).slice(0, 8))}</code><br><code>${esc(row.build)}</code> ${esc(row.country || "")}`,
    ];
  });

  // The visit log: each visit's events in order, newest visit first.
  const visits = new Map<string, Row[]>();
  for (const row of r.log) {
    const list = visits.get(String(row.session));
    if (list) list.push(row);
    else visits.set(String(row.session), [row]);
  }
  const logBlocks = [...visits]
    .map(([session, rows]) => ({ session, rows, first: Math.min(...rows.map((row) => num(row.received_at))) }))
    .sort((a, b) => b.first - a.first)
    .map(({ session, rows, first }, i) => {
      const start = rows.find((row) => row.name === "session_start");
      const kind = start ? String((JSON.parse(String(start.props)) as Record<string, unknown>).kind) : "?";
      const longest = Math.max(...rows.map((row) => num(row.t)));
      const only = new URLSearchParams({ days: "all", host: "all", visit: session });
      const eventRows = rows.map((row) => {
        const props = JSON.parse(String(row.props)) as Record<string, unknown>;
        const { stack, ...rest } = props;
        const details = Object.entries(rest)
          .map(([key, value]) => `${esc(key)}: ${esc(value)}`)
          .join(" · ");
        return [duration(num(row.t) / 1000), `<code>${esc(row.name)}</code>`, stack ? `<details><summary>${details}</summary><pre>${esc(stack)}</pre></details>` : details];
      });
      return `<details${i === 0 ? " open" : ""}><summary>${when(first)} · ${esc(kindLabels[kind] ?? kind)} · ${duration(longest / 1000)} on the page · ${int(rows.length)} events · <code>${esc(session.slice(0, 8))}</code> <a href="?${esc(only)}">only this visit</a></summary>${table(["Time on page", "Event", "Details"], eventRows)}</details>`;
    })
    .join("");

  const periodLinks = PERIODS.map(([value, label]) => link(params, "days", value, label)).join("");
  const hostLinks = [link(params, "host", "all", "All hosts"), ...r.hosts.map((row) => link(params, "host", String(row.host), `${row.host} (${int(row.visits)})`))].join("");
  const testerLinks = r.testers.length
    ? [link(params, "tester", "", "Everyone"), ...r.testers.map((row) => link(params, "tester", String(row.tester), `${row.tester} (${int(row.visits)})`))].join("")
    : "";
  const refLinks = r.refs.length
    ? [link(params, "ref", "", "Every source"), ...r.refs.map((row) => link(params, "ref", String(row.ref), `${row.ref} (${int(row.visits)})`))].join("")
    : "";
  const everyVisit = new URLSearchParams(params);
  everyVisit.delete("visit");
  const visitNote = params.get("visit") ? `<p>Showing one visit, <code>${esc(params.get("visit"))}</code>: <a href="?${esc(everyVisit)}">show every visit</a></p>` : "";
  const filtered = params.get("tester") || params.get("visit");
  const range = overview.first === null || overview.first === undefined ? "No events in this period." : `Events from ${when(overview.first)} to ${when(overview.last)}.`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="robots" content="noindex" />
<title>Carnegie play statistics</title>
<style>
* { box-sizing: border-box; }
body { margin: 0; background: #1a2229; color: #e8ecef; font: 15px/1.5 system-ui, sans-serif; }
main { max-width: 1100px; margin: 0 auto; padding: 24px 20px 64px; }
h1 { margin: 0 0 4px; font-size: 26px; }
h2 { margin: 36px 0 8px; font-size: 19px; }
p { margin: 4px 0 12px; }
a { color: #8cc4ff; }
code { font: 13px ui-monospace, monospace; }
.muted, .empty, .note { opacity: 0.7; }
.filters { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 12px 0; }
.filters div { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.filters a { padding: 2px 10px; border-radius: 6px; background: #26323c; text-decoration: none; }
.filters a.current { background: #3d6ea8; color: #fff; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; margin-top: 16px; }
.card { background: #222c35; border-radius: 8px; padding: 10px 12px; }
.card .label { font-size: 13px; opacity: 0.8; }
.card .value { font-size: 24px; font-weight: 600; }
.card .note { font-size: 12px; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 0 32px; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid #2c3842; vertical-align: top; }
th { font-weight: 600; font-size: 13px; opacity: 0.8; }
td:has(.bar), td:has(.stack) { width: 40%; }
.bar { display: inline-block; height: 12px; background: #5b8fd0; border-radius: 2px; vertical-align: middle; }
.stack { display: flex; height: 12px; }
.stack .bar { border-radius: 0; height: 12px; }
.key { margin-right: 14px; font-size: 13px; }
.swatch { display: inline-block; width: 10px; height: 10px; margin-right: 5px; border-radius: 2px; }
.k-new { background: #5b8fd0; } .k-campaign { background: #e0a43a; } .k-mission { background: #c9d65b; } .k-resumed { background: #5fb36b; }
.k-showcase { background: #b07fd6; } .k-showcase-developed { background: #8a5fb8; } .k-run { background: #d6705b; } .k-daily { background: #4fc1b8; } .k-menu { background: #7d8a95; } .k-other { background: #c95f5f; }
details summary { cursor: pointer; }
pre { white-space: pre-wrap; font-size: 12px; background: #11181d; padding: 8px; border-radius: 6px; max-height: 240px; overflow: auto; }
.note-text { white-space: pre-wrap; max-width: 420px; }
details > table { margin: 4px 0 16px; }
</style>
</head>
<body>
<main>
<h1>Carnegie play statistics</h1>
<p class="muted">${range} Visits are page loads; players who turned off Share play statistics, or whose browser asks not to be tracked, send nothing.</p>
<nav class="filters"><div>${periodLinks}</div><div>${hostLinks}</div>${testerLinks ? `<div><span class="muted">Playtesters:</span> ${testerLinks}</div>` : ""}${refLinks ? `<div><span class="muted">Sources:</span> ${refLinks}</div>` : ""}</nav>
${visitNote}
<div class="cards">${cards}</div>

<h2>Problem reports</h2>
<p class="muted">Sent from the game’s Game menu → Report a problem, newest first. Download a report’s save and open it with Game → Import to see the game as it was.</p>
${table(["Received", "Tester", "Note", "State of play", "Save", "Visit"], reportRows, "No reports.")}
${
  filtered
    ? `<h2>Visit log</h2>
<p class="muted">Every event from ${params.get("visit") ? "this visit" : `the playtester’s visits`}, in order${r.log.length >= 3000 ? " (the first 3,000 only)" : ""}. Time on page counts from when the page loaded.</p>
${logBlocks || '<p class="empty">Nothing yet.</p>'}`
    : ""
}

<h2>Where visits came from</h2>
<p class="muted">By the <code>?ref=</code> tag on the link (<code>carnegiegame.com/trailer?ref=reddit-webgames</code>, or the game's own address), else the site the browser says sent the visitor; many apps send none. Trailer: page opened, trailer started, median time watched of those who started it, and Play pressed. Game: visits, those that came from the trailer's Play buttons, games started (a new map, campaign or mission), visits that built a station and that earned money, and the median time on the page. Tap a tag to see every figure for it.</p>
${table(["Source", "Trailer views", "Watched", "Median watched", "Pressed Play", "Game visits", "Via trailer", "Started a game", "Built a station", "Earned money", "Median visit"], sourceRows)}

<h2>How far players get</h2>
<p class="muted">Every visit that started a new or campaign map (${int(games.length)}), by the steps of the checklist and beyond. “Of those before” is the share of visits that reached the step above and went on to this one; “Typical time” is the median time on the page when it happened; “Stopped here” counts the visits for which this was the furthest they got.</p>
${table(["Step", "Visits", "Of starts", "Of those before", "Typical time", "Stopped here", ""], games.length ? progressRows : [])}

<h2>Recent visits</h2>
<p class="muted">The latest 50 page loads, newest first, as their last heartbeat or leaving the page left them. Stations and trains are the player’s own.</p>
${table(["Started (UTC)", "How", "Device", "Country", "Source", "Time on page", "Furthest step", "Stations / trains", "Towns linked", "Game day", "Goal"], recentRows)}

<h2>Visits by day (UTC)</h2>
<p>${legend}</p>
${table(["Day", "How they started", "Visits"], dailyRows)}

<div class="grid">
<section>
<h2>Time on the page</h2>
${table(["Visit length", "Visits", "Share", ""], ended ? lengthRows : [])}
</section>
<section>
<h2>Where visits got to</h2>
<p class="muted">By the last word from the page: leaving it, or its latest heartbeat.</p>
${table(["Started as", "Visits", "Built a station", "Ran a train", "Average game day"], endingRows)}
</section>
</div>

<div class="grid">
<section>
<h2>Opening tour</h2>
${table(["Tour", "Outcome", "Visits"], tourRows)}
</section>
<section>
<h2>Checklist</h2>
<p class="muted">Share of new and campaign maps started (${int(newMaps)}).</p>
${table(["Step", "Visits", "Share", "Average when", ""], stepRows)}
</section>
</div>

<div class="grid">
<section>
<h2>First money earned</h2>
${table(["Kind", "Visits", "Average when"], firstFareRows)}
</section>
<section>
<h2>Speed</h2>
<p class="muted">Visits that picked each speed at least once.</p>
${table(["Speed", "Visits"], speedRows)}
</section>
</div>

<h2>Goals</h2>
${table(["Map", "Started", "Won", "Ran out of time", "Went bankrupt", "Average win", "Average stars"], goalRows)}

<h2>Years closed</h2>
${table(["Year", "Visits", "Average profit", "Average net worth", "Average riders"], yearRows)}

<div class="grid">
<section>
<h2>Devices</h2>
${table(["Pointer", "Visits", "Share"], deviceRows)}
</section>
<section>
<h2>Countries</h2>
${table(["Country", "Visits", "Share"], countryRows)}
</section>
</div>

<h2>Builds</h2>
${table(["Build", "Visits", "Visits with an error", "First seen", "Last seen"], buildRows)}

<h2>Errors</h2>
${table(["Message", "Times", "Visits", "Builds", "Last seen"], errorRows, "No errors.")}
</main>
</body>
</html>`;
}

/**
 * GET /admin: the play statistics in D1 (see functions/api/events.ts) and the problem reports
 * (functions/api/reports.ts), drawn as one page. `days` picks the period, `host` the site
 * (production by default, `all` for every host), `ref` the visits one `?ref=` tag brought, `tester` one playtester
 * and `visit` one visit, either of which adds the visit log. The password check is in _middleware.ts.
 */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const params = new URL(request.url).searchParams;
  const days = PERIODS.some(([value]) => value === params.get("days")) ? params.get("days")! : "30";
  const hostParam = params.get("host") ?? PRODUCTION;
  const host = hostParam === "all" ? "" : hostParam;
  params.set("days", days);
  params.set("host", hostParam);
  // `tester` narrows every figure to one playtester's visits, `visit` to one visit.
  const tester = (params.get("tester") ?? "").trim().toLowerCase();
  const visit = (params.get("visit") ?? "").trim();
  params.set("tester", tester);
  if (visit) params.set("visit", visit);
  else params.delete("visit");
  // `ref` narrows every figure to the visits a `?ref=` tag brought.
  const ref = (params.get("ref") ?? "").trim().toLowerCase();
  params.set("ref", ref);
  const since = days === "all" ? 0 : Date.now() - Number(days) * DAY_MS;

  const names = Object.keys(QUERIES) as (keyof typeof QUERIES)[];
  const results = await env.DB.batch<Row>(
    names.map((name) => env.DB.prepare(QUERIES[name]).bind(...(name === "hosts" || name === "testers" || name === "refs" ? [since] : [since, host, tester, visit, ref]))),
  );
  const r = Object.fromEntries(names.map((name, i) => [name, results[i]!.results])) as Results;

  return new Response(render(r, params), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
  });
};
