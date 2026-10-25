/**
 * What each model's engine looks like: on the map as boxes along the track at its head (drawn by
 * renderer.ts), and side on in panels (drawn by ui/engine.ts). Pure data and geometry, no Pixi, so
 * the tests can check every model has a look and that its wheels match its wheel arrangement.
 */
import { MODELS, type ModelId } from "../sim/models";

export interface EngineLook {
  boiler: "horizontal" | "vertical";
  boilerColor: number;
  stack: "tall" | "diamond" | "straight";
  dome: boolean;
  /** A polished brass dome, rather than one painted like the boiler. */
  brass: boolean;
  cab: "none" | "rear" | "camelback";
  /** A cowcatcher at the front. */
  pilot: boolean;
  /** Driving-wheel radius, in pixels at zoom 1. */
  driverR: number;
}

/** Russia iron, the blue-grey sheet of early boilers; the black of later ones; brass. */
export const RUSSIA = 0x5b6b7a;
export const BLACK = 0x26282b;
export const BRASS = 0xc9a24a;

export const ENGINE_LOOKS: Readonly<Record<ModelId, EngineLook>> = {
  jervis: { boiler: "horizontal", boilerColor: RUSSIA, stack: "tall", dome: true, brass: true, cab: "none", pilot: true, driverR: 2.4 },
  grasshopper: { boiler: "vertical", boilerColor: RUSSIA, stack: "tall", dome: false, brass: false, cab: "none", pilot: false, driverR: 1.6 },
  american: { boiler: "horizontal", boilerColor: RUSSIA, stack: "diamond", dome: true, brass: true, cab: "rear", pilot: true, driverR: 2 },
  // The freight American in black with a plain dome, so the two read apart.
  american_freight: { boiler: "horizontal", boilerColor: BLACK, stack: "diamond", dome: true, brass: false, cab: "rear", pilot: true, driverR: 2 },
  ten_wheeler: { boiler: "horizontal", boilerColor: RUSSIA, stack: "diamond", dome: true, brass: true, cab: "rear", pilot: true, driverR: 1.9 },
  camel: { boiler: "horizontal", boilerColor: BLACK, stack: "straight", dome: true, brass: false, cab: "camelback", pilot: true, driverR: 1.6 },
  mogul: { boiler: "horizontal", boilerColor: BLACK, stack: "straight", dome: true, brass: false, cab: "rear", pilot: true, driverR: 1.8 },
  consolidation: { boiler: "horizontal", boilerColor: BLACK, stack: "straight", dome: true, brass: false, cab: "rear", pilot: true, driverR: 1.6 },
  atlantic: { boiler: "horizontal", boilerColor: BLACK, stack: "straight", dome: true, brass: false, cab: "rear", pilot: true, driverR: 2.6 },
  pacific: { boiler: "horizontal", boilerColor: BLACK, stack: "straight", dome: true, brass: false, cab: "rear", pilot: true, driverR: 2.4 },
};

/** "4-6-2" → 4 leading, 6 driving and 2 trailing wheels (both sides); null if it isn't three numbers. */
export function wheelGroups(whyte: string): { leading: number; driving: number; trailing: number } | null {
  const m = /^(\d+)-(\d+)-(\d+)$/.exec(whyte);
  if (!m) return null;
  return { leading: Number(m[1]), driving: Number(m[2]), trailing: Number(m[3]) };
}

function groupsOf(model: ModelId): { leading: number; driving: number; trailing: number } {
  return wheelGroups(MODELS[model].wheels) ?? { leading: 0, driving: 4, trailing: 0 };
}

/** Where each group's wheels sit along the engine, on the side-view scale (0 front, 68 the back of the cab). */
const BANDS = { leading: [4, 20], driving: [20, 56], trailing: [56, 66] } as const;
const BODY = 68;
/** The tender's two wheels a side, on the same scale. */
const TENDER_WHEELS = [78, 92];

/** Wheels on one side, spread evenly over each group's band: x on the side-view scale, and which group. */
function wheelsAlong(model: ModelId): Array<{ x: number; group: "leading" | "driving" | "trailing" }> {
  const groups = groupsOf(model);
  const out: Array<{ x: number; group: "leading" | "driving" | "trailing" }> = [];
  for (const group of ["leading", "driving", "trailing"] as const) {
    const n = groups[group] / 2;
    const [a, b] = BANDS[group];
    for (let k = 0; k < n; k++) out.push({ x: a + ((k + 0.5) * (b - a)) / n, group });
  }
  return out;
}

export type ProfileFill = "boiler" | "line" | "dark" | "brass" | "coal" | "red";
export type ProfilePart =
  | { kind: "rect"; x: number; y: number; w: number; h: number; fill: ProfileFill; rx?: number }
  | { kind: "circle"; cx: number; cy: number; r: number; fill: "wheel" }
  | { kind: "poly"; points: number[]; fill: "boiler" | "dark" | "red" | "line" };

/** How far along the boiler the dome sits: halfway, or ahead of a camelback's cab. */
function domeAt(look: EngineLook): number {
  return look.cab === "camelback" ? 0.28 : 0.5;
}

/** Units of the side view a pixel of wheel radius on the map comes to. */
const WHEEL_SCALE = 2.5;

/**
 * The engine side on, head to the left, in a 100 × 40 box: the engine over 0–68, its tender over
 * 70–100, the rails along the bottom edge. Drawn back to front.
 */
export function engineProfile(model: ModelId): ProfilePart[] {
  const look = ENGINE_LOOKS[model];
  const parts: ProfilePart[] = [];
  const rect = (x: number, y: number, w: number, h: number, fill: ProfileFill, rx?: number) =>
    parts.push({ kind: "rect", x, y, w, h, fill, ...(rx === undefined ? {} : { rx }) });
  // Tender: the line's colour, heaped with coal.
  rect(72, 13, 26, 5, "coal", 2);
  rect(70, 16, 30, 17, "line", 1.5);
  // Frame.
  rect(2, 29, 66, 5, "dark");
  const cabFrom = look.cab === "rear" ? 50 : look.cab === "none" ? 54 : 66;
  if (look.boiler === "vertical") {
    rect(24, 8, 16, 22, "boiler", 2);
    rect(28, 2, 8, 6, "dark");
    // A footplate with a seat at the back.
    rect(46, 22, 18, 7, "line", 1);
  } else {
    rect(6, 14, cabFrom - 6, 15, "boiler", 3);
    rect(4, 13, 8, 16, "dark", 2);
    if (look.stack === "tall") rect(6, 0, 4, 13, "dark");
    else if (look.stack === "straight") rect(6, 5, 4, 8, "dark");
    else {
      rect(7, 6, 2, 7, "dark");
      parts.push({ kind: "poly", points: [3, 1, 13, 1, 10, 7, 6, 7], fill: "dark" });
    }
    if (look.dome) rect(6 + (cabFrom - 6) * domeAt(look) - 3, 8, 6, 6, look.brass ? "brass" : "boiler", 3);
    if (look.cab === "rear") {
      rect(50, 6, 18, 23, "line", 1);
      rect(52, 10, 6, 6, "dark");
      rect(48, 4, 22, 3, "dark", 1);
    } else if (look.cab === "camelback") {
      const at = 6 + (cabFrom - 6) * 0.45;
      rect(at, 4, (cabFrom - 6) * 0.15, 10, "line", 1);
      rect(at - 1, 2, (cabFrom - 6) * 0.15 + 2, 3, "dark", 1);
    } else {
      // No cab: a weatherboard to shelter the driver.
      rect(54, 10, 3, 19, "line");
    }
  }
  if (look.pilot) parts.push({ kind: "poly", points: [0, 38, 6, 30, 8, 30, 8, 38], fill: "red" });
  for (const { x, group } of wheelsAlong(model)) {
    const r = group === "driving" ? look.driverR * WHEEL_SCALE : 3;
    parts.push({ kind: "circle", cx: x, cy: 40 - r, r, fill: "wheel" });
  }
  for (const x of TENDER_WHEELS) parts.push({ kind: "circle", cx: x, cy: 37.5, r: 2.5, fill: "wheel" });
  return parts;
}

/** Tiles of a train's length the engine and tender take, from the head; the cars share the rest. */
export const ENGINE_SLOT = 0.62;
/** The engine itself, from the head; then a gap and the tender to ENGINE_SLOT. */
const LOCO = 0.42;
const TENDER_FROM = 0.45;

/** How much of the engine the map shows, by zoom. */
export type EngineDetail = "full" | "mid" | "simple";

/** Map colours other than the boiler's and the line's. */
export type BoxFill = "boiler" | "line" | "frame" | "brass" | "dark" | "red";

/**
 * One box of the engine on the map: from s0 to s1 tiles behind the head, `half` a tile either side of
 * the track, from z0 to z1 pixels up. `part` orders the boxes front to back; `top` shades the top face,
 * or `topFill` paints it another colour; `outline` boxes are stroked when the train is selected.
 */
export interface EngineBox {
  part: "pilot" | "boiler" | "cab" | "tender";
  s0: number;
  s1: number;
  half: number;
  z0: number;
  z1: number;
  fill: BoxFill;
  top?: number;
  topFill?: number;
  outline?: boolean;
}

const FRAME = { s0: 0.02, s1: LOCO, half: 0.17, z0: 1, z1: 2.5 };

/** The frame the engine stands on: drawn first, under everything. */
export function engineFrame(): Omit<EngineBox, "part" | "fill"> {
  return { ...FRAME };
}

/** The boxes that make up `model`'s engine and tender on the map at this detail, the frame left out. */
export function engineBoxes(model: ModelId, detail: EngineDetail): EngineBox[] {
  const look = ENGINE_LOOKS[model];
  if (detail === "simple") {
    return [
      { part: "boiler", s0: 0, s1: LOCO, half: 0.12, z0: 1, z1: 6, fill: "boiler" },
      { part: "tender", s0: 0.31, s1: ENGINE_SLOT, half: 0.16, z0: 1, z1: 8, fill: "line", outline: true },
    ];
  }
  const full = detail === "full";
  const boxes: EngineBox[] = [];
  const cabFrom = look.cab === "rear" ? 0.31 : look.cab === "none" ? 0.33 : LOCO;
  const stack = (s0: number, s1: number, z0: number, z1: number) => boxes.push({ part: "boiler", s0, s1, half: 0.035, z0, z1, fill: "dark" });
  if (look.boiler === "vertical") {
    boxes.push({ part: "boiler", s0: 0.15, s1: 0.27, half: 0.1, z0: 2.5, z1: 10, fill: "boiler", top: 1.2 });
    stack(0.19, 0.23, 10, 13);
  } else {
    boxes.push({ part: "boiler", s0: 0.04, s1: cabFrom, half: 0.11, z0: 2.5, z1: 6.5, fill: "boiler", top: 1.2 });
    if (look.stack === "tall") stack(0.05, 0.09, 6.5, 11);
    else if (look.stack === "straight") stack(0.05, 0.09, 6.5, 8.5);
    else {
      stack(0.05, 0.09, 6.5, 9.5);
      boxes.push({ part: "boiler", s0: 0.04, s1: 0.1, half: 0.06, z0: 9.5, z1: 10.5, fill: "dark" });
    }
    if (full && look.dome) {
      const mid = 0.04 + (cabFrom - 0.04) * domeAt(look);
      boxes.push({ part: "boiler", s0: mid - 0.03, s1: mid + 0.03, half: 0.05, z0: 6.5, z1: 8, fill: look.brass ? "brass" : "boiler" });
    }
  }
  if (look.cab === "rear") boxes.push({ part: "cab", s0: 0.31, s1: LOCO, half: 0.17, z0: 2.5, z1: 9, fill: "line", top: 0.6, outline: true });
  else if (look.cab === "camelback") {
    const len = cabFrom - 0.04;
    boxes.push({ part: "boiler", s0: 0.04 + len * 0.45, s1: 0.04 + len * 0.6, half: 0.15, z0: 6.5, z1: 10, fill: "line", top: 0.6, outline: true });
  } else boxes.push({ part: "cab", s0: 0.33, s1: 0.35, half: 0.15, z0: 2.5, z1: 7, fill: "line", outline: true });
  if (full && look.pilot) boxes.push({ part: "pilot", s0: 0, s1: 0.04, half: 0.14, z0: 1, z1: 3, fill: "red" });
  boxes.push({ part: "tender", s0: TENDER_FROM, s1: ENGINE_SLOT, half: 0.16, z0: 1.5, z1: 5.5, fill: "line", topFill: 0x222222, outline: true });
  return boxes;
}

/** The wheels on one side of the engine on the map: s tiles behind the head, r pixels, and how far out the side is. */
export function engineWheels(model: ModelId): Array<{ s: number; r: number; half: number }> {
  const look = ENGINE_LOOKS[model];
  const wheels = wheelsAlong(model).map(({ x, group }) => ({ s: (x / BODY) * LOCO, r: group === "driving" ? look.driverR : 1.2, half: FRAME.half }));
  const tender = TENDER_WHEELS.map((x) => ({ s: TENDER_FROM + ((x - 70) / 30) * (ENGINE_SLOT - TENDER_FROM), r: 1.1, half: 0.16 }));
  return [...wheels, ...tender];
}
