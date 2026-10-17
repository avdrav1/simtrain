interface Env {
  DB: D1Database;
}

/**
 * GET /admin/reports/:id: the save file a problem report came with, unzipped, as a download that
 * the game's Import (in the Game menu) opens. The password check is in ../_middleware.ts.
 */
export const onRequestGet: PagesFunction<Env> = async ({ params, env }) => {
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return new Response("No such report.\n", { status: 404 });
  const row = await env.DB.prepare("SELECT save FROM reports WHERE id = ?").bind(id).first<{ save: ArrayBuffer | number[] | null }>();
  if (!row) return new Response("No such report.\n", { status: 404 });
  if (row.save === null) return new Response("This report came without a save file.\n", { status: 404 });
  const gzipped = new Uint8Array(row.save);
  const json = new Blob([gzipped]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(json, {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="carnegie-report-${id}.json"`,
    },
  });
};
