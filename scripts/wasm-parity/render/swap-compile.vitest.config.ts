import { join } from "node:path";
import { defineConfig } from "vitest/config";
import { swapCompile } from "./swap-compile.ts";
import { LOOK_INSIDE } from "./swap-parts.ts";

/**
 * Runs the core tests with the pipeline behind `compile()` and the bundles replaced by the port (#4257):
 *
 *   pnpm wasm-parity:compile-swap
 */
export default defineConfig({
  root: join(import.meta.dirname, "../../.."),
  plugins: [swapCompile({ isSwitch: false })],
  test: {
    include: ["packages/core/src/**/*.test.ts"],
    exclude: ["**/node_modules/**", ...LOOK_INSIDE],
    reporters: ["dot"],
    testTimeout: 120_000,
  },
});
