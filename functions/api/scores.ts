import { DAY, MAX_SCORE_BYTES, acceptableScore, scoreSchema, utcDay, type BoardReply } from "../../src/leaderboard/shared";

interface Env {
  DB: D1Database;
}

/**
 * The daily run's board, by UTC day and host, so previews and local runs never mix with the live
 * game's. Anonymous: nothing about the player is kept beyond the run and Cloudflare's guess at their
 * country. The score is the game's word for it: a run can't be replayed here, so only the day, the
 * map and the shape are checked.
 */
async function board(db: D1Database, day: string, host: string): Promise<BoardReply> {
  const [counts, top] = await db.batch<{ played: number; completed: number; score: number }>([
    db.prepare("SELECT count(*) AS played, coalesce(sum(status = 'won'), 0) AS completed FROM scores WHERE day = ?1 AND host = ?2").bind(day, host),
    db.prepare("SELECT score FROM scores WHERE day = ?1 AND host = ?2 AND status = 'won' ORDER BY score DESC LIMIT 10").bind(day, host),
  ]);
  const row = counts!.results[0];
  return { played: row?.played ?? 0, completed: row?.completed ?? 0, top: top!.results.map((r) => r.score) };
}

/** POST /api/scores: a finished daily run. Answers with the day's board and the run's place on it. */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_SCORE_BYTES) return new Response(null, { status: 413 });
  const text = await request.text();
  if (text.length > MAX_SCORE_BYTES) return new Response(null, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = scoreSchema.safeParse(json);
  if (!parsed.success || !acceptableScore(parsed.data, utcDay(new Date()))) return new Response(null, { status: 400 });
  const entry = parsed.data;
  const host = new URL(request.url).hostname;
  const country = typeof request.cf?.country === "string" ? request.cf.country : "";
  await env.DB.prepare(
    "INSERT INTO scores (received_at, host, country, day, status, score, year, cards, build) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(Date.now(), host, country, entry.day, entry.status, entry.score, entry.year, JSON.stringify(entry.cards), entry.build)
    .run();
  const reply = await board(env.DB, entry.day, host);
  let rank: number | null = null;
  if (entry.status === "won") {
    const better = await env.DB.prepare("SELECT count(*) AS n FROM scores WHERE day = ?1 AND host = ?2 AND status = 'won' AND score > ?3")
      .bind(entry.day, host, entry.score)
      .first<{ n: number }>();
    rank = (better?.n ?? 0) + 1;
  }
  return Response.json({ ...reply, rank });
};

/** GET /api/scores?day=YYYY-MM-DD: that day's board. */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url);
  const day = url.searchParams.get("day") ?? "";
  if (!DAY.test(day)) return new Response(null, { status: 400 });
  return Response.json(await board(env.DB, day, url.hostname));
};
