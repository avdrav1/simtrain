import { TESTER_PATTERN } from "./playtest";

/**
 * Where a visit came from, for the play statistics: the `?ref=` tag on a shared link (`?ref=reddit-webgames`), the page
 * that sent it on (`?via=trailer`, from the trailer's Play buttons), and the other site the browser says it came from.
 * Kept for the tab in session storage, so a reload or a Restart in the same tab still counts for the link that brought it.
 */
export interface Source {
  ref: string | null;
  via: string | null;
  referrer: string | null;
}

/** Same shape as a tester tag: lower-case letters, digits, `-` and `_`, up to 32 characters. */
export const REF_PATTERN = TESTER_PATTERN;
const SOURCE_KEY = "simtrain.source";

/** A tag as given in a link, trimmed and lower-cased, or null if it isn't one. */
export function sourceTag(raw: string | null): string | null {
  const tag = (raw ?? "").trim().toLowerCase();
  return REF_PATTERN.test(tag) ? tag : null;
}

/** The host of the page that linked here, unless it is this site or there is none. */
function referrerHost(): string | null {
  try {
    const host = new URL(document.referrer).hostname.replace(/^www\./, "");
    return host && host !== location.hostname.replace(/^www\./, "") ? host.slice(0, 100) : null;
  } catch {
    return null;
  }
}

/**
 * Where this visit came from. Reads `?ref=` and `?via=` and drops them from the address, leaving the rest of the link
 * for the page. What the new link doesn't say comes from what the tab remembered, so a visit that came to the trailer
 * from another site, and then pressed Play, still counts for that site in the game.
 */
export function rememberSource(): Source {
  const url = new URL(location.href);
  const given: Source = { ref: sourceTag(url.searchParams.get("ref")), via: sourceTag(url.searchParams.get("via")), referrer: referrerHost() };
  if (url.searchParams.has("ref") || url.searchParams.has("via")) {
    url.searchParams.delete("ref");
    url.searchParams.delete("via");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  try {
    const stored = JSON.parse(sessionStorage.getItem(SOURCE_KEY) ?? "null") as Source | null;
    const source: Source = { ref: given.ref ?? stored?.ref ?? null, via: given.via ?? stored?.via ?? null, referrer: given.referrer ?? stored?.referrer ?? null };
    sessionStorage.setItem(SOURCE_KEY, JSON.stringify(source));
    return source;
  } catch {
    // Storage blocked: this visit only.
    return given;
  }
}
