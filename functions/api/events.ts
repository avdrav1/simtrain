import { MAX_BODY_BYTES, batchSchema } from "../../src/telemetry/batch";

interface Env {
  DB: D1Database;
}

/**
 * POST /api/events: stores a batch of play events from the game (src/telemetry/client.ts) in D1.
 * Anything malformed or oversized is refused whole; nothing about the player beyond the batch is
 * kept except Cloudflare's guess at their country.
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return new Response(null, { status: 413 });
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return new Response(null, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = batchSchema.safeParse(json);
  if (!parsed.success) return new Response(null, { status: 400 });
  const { session, build, tester, events } = parsed.data;
  const now = Date.now();
  const host = new URL(request.url).hostname;
  const country = typeof request.cf?.country === "string" ? request.cf.country : "";
  const insert = env.DB.prepare(
    "INSERT INTO events (received_at, session, build, host, country, name, t, props, tester) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  await env.DB.batch(events.map((e) => insert.bind(now, session, build, host, country, e.name, e.t, JSON.stringify(e.props), tester ?? null)));
  return new Response(null, { status: 204 });
};
