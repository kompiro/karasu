import { defineConfig } from "vitest/config";

export default defineConfig({
  root: __dirname,
  resolve: {
    // i18n's `exports` point at `dist/`, which a fresh checkout does not have.
    alias: { "@karasu-tools/i18n": `${__dirname}/../i18n/src/index.ts` },
  },
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
});
