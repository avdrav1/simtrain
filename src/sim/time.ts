/** Game time is measured in minutes since 00:00 on day 1. */
export const MINUTES_PER_DAY = 1440;

export function minuteOfDay(time: number): number {
  return ((time % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

export function formatClock(minutes: number): string {
  const m = Math.floor(minuteOfDay(minutes));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function formatDateTime(time: number): string {
  return `Day ${Math.floor(time / MINUTES_PER_DAY) + 1} ${formatClock(time)}`;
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
