import { defineConfig } from "vitest/config";

// `pnpm test:pack` (#4014): packs the built extension into a `.vsix` and checks
// its notices against its bundles. It needs `out/` from `pnpm run build`, so it
// stays out of the default `vitest.config.ts` suite and runs as its own CI step
// after `Build (vscode)`.
export default defineConfig({
  root: __dirname,
  test: {
    include: ["pack/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
