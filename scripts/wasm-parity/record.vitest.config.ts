import { join } from "node:path";
import { defineConfig } from "vitest/config";

// Runs the core tests only to record what they hand to the parsers (#4257).
export default defineConfig({
  root: join(import.meta.dirname, "../../packages/core"),
  test: {
    include: ["src/**/*.test.ts"],
    // Lexes 65,536 code units in several contexts; run.ts checks every code point.
    exclude: ["**/node_modules/**", "**/dist/**", "src/formatter/escape-alphabet.test.ts"],
    setupFiles: [join(import.meta.dirname, "record.setup.ts")],
    reporters: ["dot"],
  },
});
