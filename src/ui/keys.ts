/** Keyboard helpers: which key a press means, whatever the keyboard layout, and which keys move the map. */

/** Punctuation the shortcuts use, by the physical key it sits on in a US layout. */
const CODE_PUNCTUATION: Record<string, string> = { Comma: ",", Period: ".", Equal: "=", Minus: "-" };

/**
 * The key a press means to the game's shortcuts, lower case: "s", ",", " ", "escape", "arrowleft".
 * A Latin letter or ASCII sign is taken as typed, so a French or Dvorak keyboard keeps its own letters.
 * Anything else (a Cyrillic letter, a sign typed with Option on a Mac, a dead key) is read from the
 * physical key instead (`KeyS` → "s", `Comma` → ","), so the shortcuts still work on a Russian layout.
 */
export function keyOf(e: { key: string; code: string }): string {
  const { key, code } = e;
  if (key.length === 1 && key.charCodeAt(0) < 128) return key.toLowerCase();
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  return CODE_PUNCTUATION[code] ?? key.toLowerCase();
}

/** Keys that move the map while held, and which way they move the view: the arrows, and W A S D. */
export const PAN_KEYS: Readonly<Record<string, { x: number; y: number }>> = {
  arrowleft: { x: -1, y: 0 },
  arrowright: { x: 1, y: 0 },
  arrowup: { x: 0, y: -1 },
  arrowdown: { x: 0, y: 1 },
  a: { x: -1, y: 0 },
  d: { x: 1, y: 0 },
  w: { x: 0, y: -1 },
  s: { x: 0, y: 1 },
};

/** Where the held keys look, summed: each axis -1, 0 or 1 (left and right together cancel out). */
export function panDirection(held: Iterable<string>): { x: number; y: number } {
  let x = 0;
  let y = 0;
  const seen = new Set<string>();
  for (const key of held) {
    const pan = PAN_KEYS[key];
    if (!pan) continue;
    const id = `${pan.x},${pan.y}`;
    // An arrow and its letter held together don't move the map twice as fast.
    if (seen.has(id)) continue;
    seen.add(id);
    x += pan.x;
    y += pan.y;
  }
  return { x, y };
}

/**
 * Lets go of a dropdown's focus once a choice is made, so the arrow keys move the map again rather than
 * step through its choices (and W A S D and the tool keys don't jump to a choice by its first letter).
 */
export function releaseOnChange(select: HTMLSelectElement): void {
  select.addEventListener("change", () => select.blur());
}
