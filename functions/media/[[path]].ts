interface Env {
  MEDIA: R2Bucket;
}

/**
 * GET /media/*: files too big for Pages (over 25 MiB), such as the trailer, from the `carnegie-media` R2 bucket. Byte
 * ranges are answered as ranges, so video seeks and Safari plays it.
 */
export const onRequest: PagesFunction<Env> = async ({ request, env, params }) => {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  const key = (params.path as string[] | undefined)?.join("/") ?? "";
  if (!key) return new Response("Not found", { status: 404 });
  const object = await env.MEDIA.get(key, { range: request.headers, onlyIf: request.headers });
  if (object === null) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "public, max-age=86400");
  // A failed precondition (If-None-Match and the like) comes back without a body.
  if (!("body" in object)) return new Response(null, { status: 304, headers });
  const range = object.range as { offset?: number; length?: number; suffix?: number } | undefined;
  if (!range || !request.headers.has("Range")) {
    headers.set("Content-Length", String(object.size));
    return new Response(request.method === "HEAD" ? null : object.body, { status: 200, headers });
  }
  const start = range.suffix !== undefined ? object.size - range.suffix : (range.offset ?? 0);
  const length = range.suffix !== undefined ? range.suffix : (range.length ?? object.size - start);
  headers.set("Content-Range", `bytes ${start}-${start + length - 1}/${object.size}`);
  headers.set("Content-Length", String(length));
  return new Response(request.method === "HEAD" ? null : object.body, { status: 206, headers });
};
