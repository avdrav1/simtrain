/** Game time is measured in minutes since 00:00 on day 1. */
export const MINUTES_PER_DAY = 1440;

export function minuteOfDay(time: number): number {
  return ((time % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

export function formatClock(minutes: number): string {
  const m = Math.floor(minuteOfDay(minutes));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** A game year is twelve days, each counted as a month: day 1 is January of Year 1, day 13 January of Year 2. */
export const YEAR_DAYS = 12;
export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

/** "September, Year 1" for day `day` (1-based, as goals and unlocks count days); "Sep, Year 1" when `short`. */
export function dayName(day: number, short = false): string {
  const index = Math.max(0, day - 1);
  const month = MONTHS[index % YEAR_DAYS]!;
  return `${short ? month.slice(0, 3) : month}, Year ${Math.floor(index / YEAR_DAYS) + 1}`;
}

/** The year (from 1) that game time `time` falls in. */
export function yearOf(time: number): number {
  return Math.floor(Math.floor(time / MINUTES_PER_DAY) / YEAR_DAYS) + 1;
}

export function formatDateTime(time: number): string {
  return `${dayName(Math.floor(time / MINUTES_PER_DAY) + 1, true)} ${formatClock(time)}`;
}

/**
 * Parses a departure list such as "06:00, 6:30 18:15" into sorted unique minutes-of-day.
 * Returns null when any entry is not a valid HH:MM.
 */
export function parseDepartures(text: string): number[] | null {
  const parts = text.split(/[\s,]+/).filter((p) => p.length > 0);
  const out = new Set<number>();
  for (const part of parts) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(part);
    if (!match) return null;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h > 23 || m > 59) return null;
    out.add(h * 60 + m);
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * First scheduled departure at or after `earliest` (absolute minutes).
 * An empty schedule means "leave as soon as the dwell is over".
 */
export function nextDeparture(earliest: number, departures: readonly number[]): number {
  const first = departures[0];
  if (first === undefined) return earliest;
  const dayStart = earliest - minuteOfDay(earliest);
  const offset = earliest - dayStart;
  const sameDay = departures.find((d) => d >= offset);
  return sameDay !== undefined ? dayStart + sameDay : dayStart + MINUTES_PER_DAY + first;
}

/**
 * Departure times every `every` minutes from `first` up to and including `last` (minutes of the
 * day): `departuresEvery(360, 60, 1380)` is 06:00, 07:00, … 23:00.
 */
export function departuresEvery(first: number, every: number, last: number): number[] {
  const times: number[] = [];
  if (every <= 0) return times;
  for (let t = first; t <= last && t < MINUTES_PER_DAY; t += every) times.push(t);
  return times;
}
