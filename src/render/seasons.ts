/**
 * Seasons on the map. Each game day is a month, so the land turns through the year a month at a
 * time: snow from December to February, a thaw in March, fresh green and blossom in April and May,
 * full summer, drying grass in August, turning leaves from September and bare branches in November.
 * Everything follows from the month, so nothing is saved for it.
 */
import { MINUTES_PER_DAY, YEAR_DAYS } from "../sim/time";

export type Leaves = readonly [dark: number, light: number];

export interface Season {
  /** Which month the palette is for (0 = January), or -1 for the plain summer look with seasons off. */
  month: number;
  /** Open ground and grass leans towards `hue` by `turn`… */
  hue: number;
  turn: number;
  /** …and is then covered by snow this much (0–1), patchily; roofs and treetops take snow from 0.4. */
  snow: number;
  /** How far water turns to a grey, icy blue (0–1). */
  ice: number;
  /** Colours of the broadleaf trees; several are picked between tree by tree, as in autumn. */
  leaves: readonly Leaves[];
  /** Broadleaf trees in flower: pink and white blossom, picked for some trees. */
  blossom: Leaves | null;
  /** How tall a peak must stand to be capped with snow, and how far down its cap comes (0–1). */
  capFrom: number;
  cap: number;
}

const SNOW = 0xeef2f5;
const ICE = 0xaec4d2;
const WINTER = 0x9b9c80;
/** Broadleaf trees in winter: bare branches, drawn slimmer than trees in leaf. */
export const BARE: Leaves = [0x6e5e4e, 0x86745f];
/** Broadleaf trees in summer. */
const SUMMER: Leaves = [0x3d7530, 0x548f3f];

const MONTHLY: ReadonlyArray<Omit<Season, "month">> = [
  // January: deep snow, ice on the water.
  { hue: WINTER, turn: 0.3, snow: 0.8, ice: 0.35, leaves: [BARE], blossom: null, capFrom: 26, cap: 0.5 },
  // February: snow going thin.
  { hue: WINTER, turn: 0.3, snow: 0.6, ice: 0.25, leaves: [BARE], blossom: null, capFrom: 28, cap: 0.45 },
  // March: the thaw, a little snow left in hollows, buds on the trees.
  { hue: 0x9aa060, turn: 0.3, snow: 0.12, ice: 0.05, leaves: [[0x6f6a4a, 0x857f58], BARE], blossom: null, capFrom: 30, cap: 0.4 },
  // April: fresh green and blossom.
  { hue: 0x9ad860, turn: 0.12, snow: 0, ice: 0, leaves: [[0x5f9e3c, 0x79b84c]], blossom: [0xe7a3bd, 0xf6cfdc], capFrom: 32, cap: 0.35 },
  // May: lush.
  { hue: 0x8fd05a, turn: 0.12, snow: 0, ice: 0, leaves: [[0x4f8a33, 0x67a645]], blossom: null, capFrom: 34, cap: 0.3 },
  // June, July: full summer, June in the map's own colours (the look with seasons off).
  { hue: 0, turn: 0, snow: 0, ice: 0, leaves: [SUMMER], blossom: null, capFrom: 34, cap: 0.3 },
  { hue: 0, turn: 0, snow: 0, ice: 0, leaves: [SUMMER], blossom: null, capFrom: 36, cap: 0.28 },
  // August: the grass dries.
  { hue: 0xc2b45a, turn: 0.15, snow: 0, ice: 0, leaves: [SUMMER], blossom: null, capFrom: 36, cap: 0.28 },
  // September: the first leaves turn.
  { hue: 0xc2a850, turn: 0.2, snow: 0, ice: 0, leaves: [SUMMER, [0x8a8a2e, 0xa6a23e]], blossom: null, capFrom: 34, cap: 0.3 },
  // October: full autumn colour.
  {
    hue: 0xc09040,
    turn: 0.3,
    snow: 0,
    ice: 0,
    leaves: [
      [0xc8641e, 0xe08a32],
      [0xa8361f, 0xc85434],
      [0xd6a62a, 0xecc24a],
    ],
    blossom: null,
    capFrom: 34,
    cap: 0.3,
  },
  // November: brown leaves, dull grass.
  { hue: 0x8a7650, turn: 0.35, snow: 0, ice: 0.05, leaves: [[0x7a5434, 0x946a44], BARE], blossom: null, capFrom: 30, cap: 0.4 },
  // December: the first snow.
  { hue: WINTER, turn: 0.3, snow: 0.45, ice: 0.15, leaves: [BARE], blossom: null, capFrom: 28, cap: 0.45 },
];

/** A new game opens in January: its first winter wears the thaw's look, so towns read clearly while the player finds their feet. */
const MILD_FIRST_DAYS = 2;

/** The season at game time `time`, or the summer look when `on` is false. */
export function seasonAt(time: number, on: boolean): Season {
  if (!on) return { month: -1, ...MONTHLY[5]! };
  const day = Math.floor(time / MINUTES_PER_DAY);
  const month = day % YEAR_DAYS;
  return { month, ...(day < MILD_FIRST_DAYS ? MONTHLY[2]! : MONTHLY[month]!) };
}

/** `a` blended towards `b` by `t` (0–1), channel by channel. */
export function mix(a: number, b: number, t: number): number {
  if (t <= 0) return a;
  const ch = (shift: number) => {
    const x = (a >> shift) & 0xff;
    return Math.round(x + (((b >> shift) & 0xff) - x) * Math.min(1, t));
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** How much snow lies on a tile with noise `n`: the month's cover, a little more or less tile by tile. */
export function snowOn(season: Season, n: number): number {
  if (season.snow <= 0) return 0;
  return Math.max(0, Math.min(0.95, season.snow + ((n % 9) - 4) * 0.05));
}

/** Open ground of `color` on a tile with noise `n`, as the season colours it. */
export function seasonal(color: number, season: Season, n: number): number {
  return mix(mix(color, season.hue, season.turn), SNOW, snowOn(season, n));
}

/** Water of `color`, iced over as far as the season goes. */
export function iced(color: number, season: Season): number {
  return mix(color, ICE, season.ice);
}

/** A roof or the top of a tree, under the season's snow once it lies deep enough. */
export function snowCapped(color: number, season: Season): number {
  return season.snow >= 0.4 ? mix(color, SNOW, 0.55 + season.snow * 0.4) : color;
}
