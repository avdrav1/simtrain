import { z } from "zod";

/**
 * Playtesting: the tag a tester's browser carries (from a `?tester=` link) and the problem reports
 * players send from the game to /api/reports (functions/api/reports.ts). Shared by the game and the
 * Pages Functions, so they can't drift apart.
 */

/** A tester tag: lower-case letters, digits, `-` and `_`, up to 32 characters. */
export const TESTER_PATTERN = /^[a-z0-9_-]{1,32}$/;

/**
 * What a `?tester=` value asks for: a tag to remember (trimmed and lower-cased), `null` to forget the
 * one remembered (an empty value or `off`), or `undefined` when the value isn't a usable tag.
 */
export function testerTag(raw: string): string | null | undefined {
  const tag = raw.trim().toLowerCase();
  if (tag === "" || tag === "off") return null;
  return TESTER_PATTERN.test(tag) ? tag : undefined;
}

/** Largest report body the endpoint reads, in bytes: room for a big game's save, gzipped. */
export const MAX_REPORT_BYTES = 1_000_000;
/** Longest note, in characters. */
export const MAX_NOTE = 4000;

const contextValue = z.union([z.string().max(200), z.number(), z.boolean(), z.null()]);

export const reportSchema = z.object({
  /** The visit's id, as its play events carry it. */
  session: z.uuid(),
  build: z.string().min(1).max(40),
  tester: z.string().regex(TESTER_PATTERN).nullable(),
  note: z.string().trim().min(1).max(MAX_NOTE),
  /** The state of play and the device, flat. */
  context: z.record(z.string().max(40), contextValue).refine((c) => Object.keys(c).length <= 30, "too many fields"),
  /** The game's save file, gzipped and base64-encoded; null when the player left it out. */
  save: z.base64().nullable(),
});

export type Report = z.infer<typeof reportSchema>;
