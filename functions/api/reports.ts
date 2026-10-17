import { MAX_REPORT_BYTES, reportSchema } from "../../src/telemetry/playtest";

interface Env {
  DB: D1Database;
}

/**
 * POST /api/reports: a problem report from the game's Report a problem dialog (src/ui/hud.ts),
 * kept in D1 for the /admin page with the save file it came with. Anything malformed or oversized
 * is refused whole.
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_REPORT_BYTES) return new Response(null, { status: 413 });
  const text = await request.text();
  if (text.length > MAX_REPORT_BYTES) return new Response(null, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = reportSchema.safeParse(json);
  if (!parsed.success) return new Response(null, { status: 400 });
  const report = parsed.data;
  const save = report.save === null ? null : Uint8Array.from(atob(report.save), (c) => c.charCodeAt(0));
  // Only a gzip stream is kept: its first two bytes are 1f 8b.
  if (save !== null && !(save[0] === 0x1f && save[1] === 0x8b)) return new Response(null, { status: 400 });
  const host = new URL(request.url).hostname;
  const country = typeof request.cf?.country === "string" ? request.cf.country : "";
  await env.DB.prepare(
    "INSERT INTO reports (received_at, host, country, build, session, tester, note, context, save) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(Date.now(), host, country, report.build, report.session, report.tester, report.note, JSON.stringify(report.context), save?.buffer ?? null)
    .run();
  return new Response(null, { status: 204 });
};
