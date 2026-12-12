import { defineConfig } from "vitest/config";

// Benchmarks hit the network and take minutes, so they run separately from
// `npm test`: `npm run benchmark`.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tools/benchmark/**/*.bench.test.ts"],
    testTimeout: 60 * 60 * 1000,
    // Print per-incident and per-run lines, and the summary.
    silent: false,
  },
});
