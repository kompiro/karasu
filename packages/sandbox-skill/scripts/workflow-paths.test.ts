import { readFileSync } from "node:fs";
import { matchesGlob, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { REFERENCE_TOPICS } from "../../cli/src/reference-topics.ts";

const WORKFLOW = resolve(import.meta.dirname, "../../../.github/workflows/sandbox-skill.yml");
const paths = [...readFileSync(WORKFLOW, "utf8").matchAll(/^ {6}- "(.+)"$/gm)].map(([, p]) => p!);

// TPL-1480: a change to any part of the ZIP has to start the job that runs it.
describe("the paths of sandbox-skill.yml (#4569)", () => {
  it("cover each part of the ZIP", () => {
    const parts = [
      ...REFERENCE_TOPICS.map(({ source }) => source),
      "packages/mcp/skill/fragments/domain.md",
      "packages/mcp/scripts/assemble-skill.ts",
      "scripts/ci/bundled-packages.ts",
      "scripts/ci/generate-third-party-notices.ts",
      "packages/sandbox-skill/skill/frame.md",
      "packages/cli/package.json",
      "packages/app/src/viewer/mount-viewer.tsx",
      "packages/core/src/index.ts",
      "packages/i18n/src/index.ts",
      "pnpm-lock.yaml",
      "tsconfig.json",
      "LICENSE",
    ];
    expect(parts.filter((part) => !paths.some((path) => matchesGlob(part, path)))).toEqual([]);
  });

  it("have no braces, which GitHub reads as plain characters", () => {
    expect(paths.filter((path) => /[{}]/.test(path))).toEqual([]);
  });
});
