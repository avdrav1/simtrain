interface Env {
  /** Set with `wrangler pages secret put ADMIN_PASSWORD --project-name simtrain`; `.dev.vars` locally. */
  ADMIN_PASSWORD?: string;
}

const REALM = 'Basic realm="Carnegie admin", charset="UTF-8"';

/** Headers on every /admin response: never cached, indexed or framed. */
function guard(response: Response): Response {
  const guarded = new Response(response.body, response);
  guarded.headers.set("Cache-Control", "no-store");
  guarded.headers.set("X-Robots-Tag", "noindex");
  guarded.headers.set("X-Frame-Options", "DENY");
  guarded.headers.set("Referrer-Policy", "no-referrer");
  return guarded;
}

/** True when the request's Basic credentials carry the admin password; any user name will do. */
async function authorized(header: string | null, password: string): Promise<boolean> {
  if (!header?.startsWith("Basic ")) return false;
  let decoded: string;
  try {
    decoded = new TextDecoder().decode(Uint8Array.from(atob(header.slice(6).trim()), (c) => c.charCodeAt(0)));
  } catch {
    return false;
  }
  const colon = decoded.indexOf(":");
  if (colon < 0) return false;
  // Hashing first gives equal lengths, so the comparison takes the same time whatever was sent.
  const encoder = new TextEncoder();
  const [given, expected] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(decoded.slice(colon + 1))),
    crypto.subtle.digest("SHA-256", encoder.encode(password)),
  ]);
  return crypto.subtle.timingSafeEqual(given, expected);
}

/**
 * Everything under /admin asks for the admin password (HTTP Basic auth). With no password set the
 * pages stay shut rather than open.
 */
export const onRequest: PagesFunction<Env> = async ({ request, env, next }) => {
  const password = env.ADMIN_PASSWORD;
  if (!password) return guard(new Response("The admin password is not set.\n", { status: 503 }));
  if (!(await authorized(request.headers.get("Authorization"), password))) {
    return guard(new Response("Admin password required.\n", { status: 401, headers: { "WWW-Authenticate": REALM } }));
  }
  return guard(await next());
};
