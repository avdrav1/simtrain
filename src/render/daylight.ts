/**
 * Day and night on the map. Full daylight from 07:00 to 17:00, night from 21:00 to 05:00, and a
 * smooth fade through dusk (17:00–21:00) and dawn (05:00–07:00). The map is tinted towards a
 * moonlit blue as it darkens, and town windows light up.
 */

const DAWN_START = 5 * 60;
const DAWN_END = 7 * 60;
const DUSK_START = 17 * 60;
const DUSK_END = 21 * 60;

/** The tint of the map at full night. */
export const NIGHT_TINT = 0x4a5a8c;

/** How light it is at `minuteOfDay`: 1 by day, 0 at night. */
export function daylight(minuteOfDay: number): number {
  const m = ((minuteOfDay % 1440) + 1440) % 1440;
  const ease = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;
  if (m < DAWN_START || m >= DUSK_END) return 0;
  if (m < DAWN_END) return ease((m - DAWN_START) / (DAWN_END - DAWN_START));
  if (m < DUSK_START) return 1;
  return 1 - ease((m - DUSK_START) / (DUSK_END - DUSK_START));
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
