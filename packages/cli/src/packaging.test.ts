import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Guards the npm publish surface for the `karasu` CLI (Issue #1681).
//
// The published artifact is a single esbuild bundle (`dist/index.js`) plus the
// preview app `karasu serve` hands to the browser (`dist/app/`, #3017) and the
// docs `karasu reference` prints (`dist/reference/`, #3015). The
// `files` field must pin exactly those — NOT a whole-directory `["dist"]`
// glob, which would also pack any stray `tsc` emit (`*.test.js` / `*.d.ts` /
// `*.map`) that lands in the gitignored `dist/`. `dist/app/` and
// `dist/reference/` are directories, but `scripts/stage-app.ts` and
// `scripts/stage-reference.ts` empty and refill them on every pack, so the
// tarball stays deterministic regardless of `dist/` hygiene.
//
// See ADR-1681, #3017 and TPL-1681 (publishable
// tarball completeness / exclusion). `pnpm test:pack` checks the tarball itself.
const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
) as { files: string[]; bin: Record<string, string>; scripts: Record<string, string> };

describe("karasu CLI publish surface", () => {
  it("ships only the bundle, the preview app, the reference docs and the third-party notices", () => {
    expect(pkg.files).toEqual([
      "dist/index.js",
      "dist/app/",
      "dist/reference/",
      "THIRD_PARTY_NOTICES.md",
    ]);
  });

  it("stages the preview app on every pack (#3017)", () => {
    expect(pkg.scripts.prepack).toContain("build:app");
    expect(pkg.scripts["build:app"]).toContain("build:serve");
    expect(pkg.scripts["build:app"]).toContain("scripts/stage-app.ts");
  });

  it("stages the reference docs on every build, so on every pack (#3015)", () => {
    expect(pkg.scripts.build).toContain("scripts/stage-reference.ts");
    expect(pkg.scripts.prepack).toContain("pnpm run build &&");
  });

  it("never falls back to a whole-directory `dist` glob", () => {
    // A bare "dist" (or "dist/") would pack test artifacts; assert it can't sneak back.
    expect(pkg.files).not.toContain("dist");
    expect(pkg.files).not.toContain("dist/");
  });

  it("points the bin at the bundle that `files` ships", () => {
    expect(pkg.bin.karasu).toBe("./dist/index.js");
    // The bin target, with its leading "./" stripped, must be one of the packed files.
    expect(pkg.files).toContain(pkg.bin.karasu.replace(/^\.\//, ""));
  });
});
