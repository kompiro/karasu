import { defineConfig } from "vitest/config";

// `pnpm test:pack` (#4569): runs the skill from its unpacked ZIP. It builds the
// viewer and the bundles, so it stays out of the default suite and runs in
// `.github/workflows/sandbox-skill.yml`.
export default defineConfig({
  root: import.meta.dirname,
  resolve: {
    // For the app's ZIP import, as in `vitest.config.ts`.
    alias: { "@karasu-tools/core": `${import.meta.dirname}/../core/src/index.ts` },
  },
  test: {
    include: ["pack/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 300_000,
  },
});
