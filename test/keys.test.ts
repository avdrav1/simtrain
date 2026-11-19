import { describe, expect, it } from "vitest";
import { PAN_KEYS, keyOf, panDirection } from "../src/ui/keys";
import { TOOL_KEYS } from "../src/ui/controller";
import { LEVEL_KEY } from "../src/ui/tracktag";

describe("keyOf", () => {
  it("takes a Latin letter or sign as typed, in lower case", () => {
    expect(keyOf({ key: "S", code: "KeyS" })).toBe("s");
    expect(keyOf({ key: ",", code: "Comma" })).toBe(",");
    expect(keyOf({ key: "+", code: "Equal" })).toBe("+");
    expect(keyOf({ key: " ", code: "Space" })).toBe(" ");
  });

  it("keeps a French or Dvorak keyboard's own letters", () => {
    // AZERTY: the key where a US keyboard has Q types A.
    expect(keyOf({ key: "a", code: "KeyQ" })).toBe("a");
  });

  it("reads a Cyrillic letter from the key it sits on", () => {
    expect(keyOf({ key: "ы", code: "KeyS" })).toBe("s");
    expect(keyOf({ key: "Е", code: "KeyT" })).toBe("t");
    expect(keyOf({ key: "я", code: "KeyZ" })).toBe("z");
  });

  it("reads the comma, full stop, equals and minus keys under a Russian layout", () => {
    expect(keyOf({ key: "б", code: "Comma" })).toBe(",");
    expect(keyOf({ key: "ю", code: "Period" })).toBe(".");
    expect(keyOf({ key: "Dead", code: "Equal" })).toBe("=");
    expect(keyOf({ key: "Unidentified", code: "Minus" })).toBe("-");
  });

  it("gives named keys by name", () => {
    expect(keyOf({ key: "Escape", code: "Escape" })).toBe("escape");
    expect(keyOf({ key: "ArrowLeft", code: "ArrowLeft" })).toBe("arrowleft");
    expect(keyOf({ key: "Shift", code: "ShiftLeft" })).toBe("shift");
  });
});

describe("panning keys", () => {
  it("moves with the arrows and with W A S D alike", () => {
    expect(panDirection(["arrowleft"])).toEqual(panDirection(["a"]));
    expect(panDirection(["arrowright"])).toEqual(panDirection(["d"]));
    expect(panDirection(["arrowup"])).toEqual(panDirection(["w"]));
    expect(panDirection(["arrowdown"])).toEqual(panDirection(["s"]));
    expect(panDirection(["w", "d"])).toEqual({ x: 1, y: -1 });
  });

  it("doesn't go twice as fast with an arrow and its letter, and opposite keys cancel", () => {
    expect(panDirection(["a", "arrowleft"])).toEqual({ x: -1, y: 0 });
    expect(panDirection(["a", "d"])).toEqual({ x: 0, y: 0 });
    expect(panDirection(["q", "escape"])).toEqual({ x: 0, y: 0 });
  });

  it("shares no key with a tool or another shortcut", () => {
    const shortcuts = [...Object.keys(TOOL_KEYS), LEVEL_KEY, "n", "m", "r", "u"];
    for (const key of Object.keys(PAN_KEYS)) expect(shortcuts).not.toContain(key);
    expect(TOOL_KEYS.p).toBe("station");
  });
});
