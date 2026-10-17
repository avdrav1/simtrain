import { defineConfig } from "vitest/config";

/** Playtest bots: long simulated games, run on demand with `pnpm playtest`, never in CI's `pnpm test`. */
export default defineConfig({
  test: {
    root: ".",
    include: ["playtest/**/*.test.ts"],
    testTimeout: 0,
    hookTimeout: 0,
    pool: "threads",
  },
});
