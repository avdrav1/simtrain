import { describe, expect, it } from "vitest";
import { MAX_NOTE, reportSchema, testerTag } from "../src/telemetry/playtest";
import { batchSchema } from "../src/telemetry/batch";

describe("tester links", () => {
  it("tag the browser with a tidied name, clear it with an empty value or off, and ignore anything else", () => {
    expect(testerTag(" Fiverr-1 ")).toBe("fiverr-1");
    expect(testerTag("")).toBeNull();
    expect(testerTag("OFF")).toBeNull();
    expect(testerTag("a b")).toBeUndefined();
    expect(testerTag("<script>")).toBeUndefined();
    expect(testerTag("x".repeat(32))).toBe("x".repeat(32));
    expect(testerTag("x".repeat(33))).toBeUndefined();
  });

  it("put the tag on a batch of play events, and older games' batches without one still go in", () => {
    const batch = { session: crypto.randomUUID(), build: "abc1234", events: [{ name: "session_start", t: 0, props: {} }] };
    expect(batchSchema.safeParse(batch).success).toBe(true);
    expect(batchSchema.parse({ ...batch, tester: "fiverr1" }).tester).toBe("fiverr1");
    expect(batchSchema.safeParse({ ...batch, tester: "Not A Tag" }).success).toBe(false);
  });
});

describe("problem reports", () => {
  const report = { session: crypto.randomUUID(), build: "abc1234", tester: null, note: "The train stopped.", context: { day: 3 }, save: null };

  it("need something written, within the limit", () => {
    expect(reportSchema.safeParse(report).success).toBe(true);
    expect(reportSchema.safeParse({ ...report, note: "   " }).success).toBe(false);
    expect(reportSchema.safeParse({ ...report, note: "x".repeat(MAX_NOTE) }).success).toBe(true);
    expect(reportSchema.safeParse({ ...report, note: "x".repeat(MAX_NOTE + 1) }).success).toBe(false);
  });

  it("carry the save as base64, or none", () => {
    expect(reportSchema.safeParse({ ...report, save: btoa("\x1f\x8b rest") }).success).toBe(true);
    expect(reportSchema.safeParse({ ...report, save: "not base64!" }).success).toBe(false);
  });
});
