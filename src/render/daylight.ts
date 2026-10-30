/**
 * Day and night on the map. Full daylight from 07:00 to 17:00, night from 21:00 to 05:00, and a
 * smooth fade through dusk (17:00–21:00) and dawn (05:00–07:00). The map is tinted towards a
 * moonlit blue as it darkens, and town windows light up (see lights.ts). Dusk moves with the
 * season, up to 45 minutes earlier in winter and later in summer; dawn stays put, so the
 * morning rush looks the same all year.
 */

const DAWN_START = 5 * 60;
const DAWN_END = 7 * 60;
const DUSK_START = 17 * 60;
const DUSK_END = 21 * 60;

/** The tint of the map at full night. */
export const NIGHT_TINT = 0x4a5a8c;

/**
 * Minutes the evening comes early (below 0) or late in `month` (0 = January; -1 with seasons
 * off): 45 earlier in December and January, 45 later in June and July, in steps of five.
 */
export function duskShift(month: number): number {
  return month < 0 ? 0 : 5 * Math.round(-9 * Math.cos((Math.PI * (month + 0.5)) / 6));
}

/** How light it is at `minuteOfDay` in `month` (see duskShift): 1 by day, 0 at night. */
export function daylight(minuteOfDay: number, month = -1): number {
  const m = ((minuteOfDay % 1440) + 1440) % 1440;
  const ease = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;
  const shift = duskShift(month);
  const duskStart = DUSK_START + shift;
  const duskEnd = DUSK_END + shift;
  if (m < DAWN_START || m >= duskEnd) return 0;
  if (m < DAWN_END) return ease((m - DAWN_START) / (DAWN_END - DAWN_START));
  if (m < duskStart) return 1;
  return 1 - ease((m - duskStart) / (duskEnd - duskStart));
}

/** Each channel of `color` scaled by the matching channel of `by`, as a tint does. */
export function multiply(color: number, by: number): number {
  const ch = (shift: number) => Math.round((((color >> shift) & 0xff) * ((by >> shift) & 0xff)) / 255);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** The tint for the map at `light` (0–1): white by day, NIGHT_TINT at night. */
export function skyTint(light: number): number {
  const ch = (shift: number) => {
    const night = (NIGHT_TINT >> shift) & 0xff;
    return Math.round(night + (255 - night) * light);
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
