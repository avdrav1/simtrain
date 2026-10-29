import { z } from "zod";
import { TESTER_PATTERN } from "./playtest";

/**
 * The shape of a batch of play events, as the game sends it to /api/events and the Pages Function
 * (functions/api/events.ts) checks it. Shared by both, so they can't drift apart.
 */

export const EVENT_NAMES = [
  /** The page loaded a game: new, resumed (under the start menu), campaign, mission or showcase, or "menu" for the start menu with no saved game; `intro` when the intro was shown. */
  "session_start",
  /** The opening tour closed, at the end or skipped part way. */
  "tour_end",
  /** A checklist step, or a mission's tip ("steel-…"), was ticked off. */
  "step_done",
  /** The goal was won or lost: connecting the towns, or a mission's. */
  "goal_end",
  /** Bankrupt with no goal in play (a showcase, or after winning). */
  "bankrupt",
  /** A year's books closed. */
  "year_closed",
  /** The page was left. */
  "session_end",
  /** An uncaught error or rejected promise. */
  "error",
  /** A card was picked in a run, from the three on offer. */
  "card_pick",
  /** A run was completed or lost. */
  "run_end",
  /** Every 5 minutes while the page is visible: the state of play, so visits that end without a session_end still count. */
  "heartbeat",
  /** The player changed the clock's speed. */
  "speed_change",
  /** The first fare or freight pay of a game came in. */
  "first_fare",
  /** A contract or the world's offer: made (shown), accepted, declined (Not now), met, or ended unmet. */
  "offer",
  /** The trailer page (/trailer) was opened: where from. */
  "trailer_view",
  /** The trailer started playing, the first time on that page. */
  "trailer_play",
  /** A Play button on the trailer page was pressed, and how much had been watched. */
  "trailer_click",
  /** The trailer page was left, and how much had been watched. */
  "trailer_end",
  /** An era card (a panic, a new engine, steel rails) was answered, by the player or by default. */
  "era_beat",
  /** The intro (opening the page with no link to a game) was shown: whether over a saved game, and where the visit came from. */
  "intro_view",
  /** The intro's first tap or key press: Begin, which starts the music and brings up the choices. */
  "intro_begin",
  /** A button on the intro was pressed: Play, More ways to play, Back from the dialog, Continue or New game. */
  "intro_click",
  /** The page was left from the intro without starting or continuing a game, and at which stage. */
  "intro_end",
] as const;

export type EventName = (typeof EVENT_NAMES)[number];
export type PropValue = string | number | boolean | null;
export type Props = Record<string, PropValue>;

/** Largest request body the endpoint reads, in bytes. */
export const MAX_BODY_BYTES = 32_768;
/** Most events in one batch; the client splits longer queues. */
export const MAX_EVENTS = 50;
/** Most properties on one event. */
export const MAX_PROPS = 20;
/** Longest string property, in characters (room for a trimmed stack trace). */
export const MAX_STRING = 2000;

// Zod numbers refuse NaN and Infinity already.
const value = z.union([z.string().max(MAX_STRING), z.number(), z.boolean(), z.null()]);

const event = z.object({
  name: z.enum(EVENT_NAMES),
  /** Milliseconds since the page loaded. */
  t: z.number().int().nonnegative(),
  props: z.record(z.string().max(40), value).refine((p) => Object.keys(p).length <= MAX_PROPS, "too many properties"),
});

export const batchSchema = z.object({
  /** A random UUID made when the page loads. */
  session: z.uuid(),
  /** The commit the game was built from. */
  build: z.string().min(1).max(40),
  /** The tester tag the browser carries, from a `?tester=` link; missing or null for everyone else. */
  tester: z.string().regex(TESTER_PATTERN).nullish(),
  events: z.array(event).min(1).max(MAX_EVENTS),
});

export type Batch = z.infer<typeof batchSchema>;
export type TelemetryEvent = Batch["events"][number];
