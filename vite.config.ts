import { defineConfig } from "vitest/config";

export default defineConfig({
  build: {
    rolldownOptions: {
      // The game, the release notes served at /notes and the trailer at /trailer.
      input: { main: "index.html", notes: "notes/index.html", trailer: "trailer/index.html" },
    },
  },
  test: {
    include: ["test/**/*.test.ts"],
    // Generating a map, and more so a showcase, tries layouts until one runs cleanly: seconds each when the suite runs in parallel.
    testTimeout: 20_000,
  },
});
