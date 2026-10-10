import { describe, expect, it } from "vitest";
import { seasonAt } from "../src/render/seasons";

describe("the seasons", () => {
  it("give the first winter the thaw's look, and later winters their snow", () => {
    expect(seasonAt(6 * 60, true).snow).toBeLessThan(0.4);
    expect(seasonAt(1440 + 60, true).snow).toBeLessThan(0.4);
    expect(seasonAt(12 * 1440 + 60, true).snow).toBe(0.8);
    expect(seasonAt(6 * 60, true).month).toBe(0);
  });
});
