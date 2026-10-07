import type { BoardReply, ScoreEntry, ScoreReply } from "./shared";

const ENDPOINT = "/api/scores";
/** A board that hasn't answered by now is treated as out of reach. */
const TIMEOUT_MS = 8_000;

/**
 * Talks to the daily run's board (functions/api/scores.ts). Both calls come back null on any
 * failure: offline, a slow or refused answer, or the Vite dev server, which has no functions.
 */
export async function postScore(entry: ScoreEntry): Promise<ScoreReply | null> {
  try {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(entry),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return response.ok ? board<ScoreReply>(await response.json()) : null;
  } catch {
    return null;
  }
}

/** A day's board, or null if it can't be had. */
export async function fetchBoard(day: string): Promise<BoardReply | null> {
  try {
    const response = await fetch(`${ENDPOINT}?day=${encodeURIComponent(day)}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    return response.ok ? board<BoardReply>(await response.json()) : null;
  } catch {
    return null;
  }
}

/** A reply with a board's figures in it, or null for anything else. */
function board<T extends BoardReply>(json: unknown): T | null {
  const reply = json as Partial<BoardReply> | null;
  return reply && typeof reply.played === "number" && typeof reply.completed === "number" && Array.isArray(reply.top) ? (reply as T) : null;
}
