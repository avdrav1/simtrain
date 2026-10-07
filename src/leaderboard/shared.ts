import { z } from "zod";

/**
 * The daily run's rules shared by the game and the scores endpoint (functions/api/scores.ts): the
 * day's map, and the shape of a score posted to the board. Imports only zod, so the Pages Function
 * can use it.
 */

/** A UTC day, "2026-10-07". */
export const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The UTC day `date` falls on. */
export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The UTC day before `day`. */
export function previousDay(day: string): string {
  return utcDay(new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000));
}

/** Today's map for everyone: FNV-1a (32-bit) of `simtrain-daily:${day}`, mod 1,000,000. */
export function dailySeed(day: string): number {
  let hash = 0x811c9dc5;
  for (const c of `simtrain-daily:${day}`) {
    hash ^= c.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % 1_000_000;
}

/** Largest score body the endpoint reads, in bytes. */
export const MAX_SCORE_BYTES = 4_096;

export const scoreSchema = z
  .object({
    day: z.string().regex(DAY),
    seed: z.number().int().nonnegative(),
    status: z.enum(["won", "lost"]),
    /** Net worth at the end of a completed run; null for a run that was lost. */
    score: z.number().int().min(-1e12).max(1e12).nullable(),
    /** The year the run reached. */
    year: z.number().int().min(1).max(10),
    cards: z.array(z.string().max(40)).max(10),
    /** The commit the game was built from. */
    build: z.string().min(1).max(40),
  })
  .refine((s) => (s.status === "won") === (s.score !== null), "a completed run has a score, and only one");

export type ScoreEntry = z.infer<typeof scoreSchema>;

/** A day's board: runs posted, runs completed, and the best scores, highest first. */
export interface BoardReply {
  played: number;
  completed: number;
  top: number[];
}

/** The board after posting, with the run's place among those completed (null for a run that was lost). */
export interface ScoreReply extends BoardReply {
  rank: number | null;
}

/** A score the board takes on `today`: today's or yesterday's daily run, on that day's map. */
export function acceptableScore(s: ScoreEntry, today: string): boolean {
  return (s.day === today || s.day === previousDay(today)) && s.seed === dailySeed(s.day);
}
