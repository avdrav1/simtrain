/** Game time is measured in minutes since 00:00 on day 1. */
export const MINUTES_PER_DAY = 1440;

export function minuteOfDay(time: number): number {
  return ((time % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

export function formatClock(minutes: number): string {
  const m = Math.floor(minuteOfDay(minutes));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** A game year is twelve days, each counted as a month: day 1 is January of the start year, day 13 January of the next. */
export const YEAR_DAYS = 12;
export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

/** The eras a new game can start in; the default, and the year developed showcases start in. */
export const ERAS = [1835, 1856, 1875, 1890] as const;
export const DEFAULT_START_YEAR = 1875;
export const DEVELOPED_START_YEAR = 1890;
/** The earliest and latest start year a link or save may ask for. */
export const FIRST_START_YEAR = 1830;
export const LAST_START_YEAR = 1910;

/** "September 1875" for day `day` (1-based, as goals and unlocks count days) of a game that started in `startYear`; "Sep 1875" when `short`. */
export function dayName(day: number, startYear: number, short = false): string {
  const index = Math.max(0, day - 1);
  const month = MONTHS[index % YEAR_DAYS]!;
  return `${short ? month.slice(0, 3) : month} ${startYear + Math.floor(index / YEAR_DAYS)}`;
}

/** The year (from 1) that game time `time` falls in. */
export function yearOf(time: number): number {
  return Math.floor(Math.floor(time / MINUTES_PER_DAY) / YEAR_DAYS) + 1;
}

/** The calendar year game time `time` falls in, for a game that started in `startYear`. */
export function calendarYear(startYear: number, time: number): number {
  return startYear + yearOf(time) - 1;
}

/** The 1-based game day that is month `date` in a game that started in `startYear`; 0 or less before the start. */
export function dayOfDate(startYear: number, [year, month]: readonly [number, number]): number {
  return (year - startYear) * YEAR_DAYS + month;
}

/** "Mar 1875 08:00". */
export function formatDateTime(time: number, startYear: number): string {
  return `${dayName(Math.floor(time / MINUTES_PER_DAY) + 1, startYear, true)} ${formatClock(time)}`;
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

/**
 * Time left before a deadline, as a countdown that reads like the clock: "3 months left" while two
 * months or more remain (a game day is a month), then hours ("29 h left"), then minutes in the last
 * hour ("40 min left"). `short` gives "3 mo", "29 h" and "40 min", for the goal chip.
 */
export function timeLeft(minutes: number, short = false): string {
  const left = Math.max(0, minutes);
  const months = Math.floor(left / MINUTES_PER_DAY);
  if (months >= 2) return short ? `${months} mo` : `${months} months left`;
  const hours = Math.floor(left / 60);
  if (hours >= 1) return short ? `${hours} h` : `${hours} h left`;
  const mins = Math.floor(left);
  return short ? `${mins} min` : `${mins} min left`;
}
