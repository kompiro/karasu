import { defineConfig } from "vitest/config";

export default defineConfig({
  root: import.meta.dirname,
  resolve: {
    // From source, as in the app's config: a fresh checkout has no `dist/`.
    alias: { "@karasu-tools/core": `${import.meta.dirname}/../core/src/index.ts` },
  },
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
  },
});
