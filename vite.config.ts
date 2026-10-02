import { defineConfig } from "vitest/config";

export default defineConfig({
  build: {
    rolldownOptions: {
      // The game, and the release notes served at /notes.
      input: { main: "index.html", notes: "notes/index.html" },
    },
  },
  test: {
    include: ["test/**/*.test.ts"],
  },
});
