interface Env {
  ASSETS: Fetcher;
}

/**
 * GET /music/*: the music (`src/ui/sound.ts`) with byte ranges. Pages' static assets answer every
 * range request with the whole file, and Safari won't play media from a server that does that.
 */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const asset = await env.ASSETS.fetch(request.url);
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") ?? "");
  const headers = new Headers(asset.headers);
  headers.set("Accept-Ranges", "bytes");
  if (!asset.ok || !range || (range[1] === "" && range[2] === "")) return new Response(asset.body, { status: asset.status, headers });
  // The assets binding streams without a length, so read the file to know where its end is.
  const file = await asset.arrayBuffer();
  const size = file.byteLength;
  // "bytes=-N" is the last N bytes.
  const start = range[1] === "" ? Math.max(0, size - Number(range[2])) : Number(range[1]);
  const end = range[1] === "" || range[2] === "" ? size - 1 : Math.min(Number(range[2]), size - 1);
  if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(new Uint8Array(file, start, end - start + 1), { status: 206, headers });
};
