import { describe, expect, it } from "vitest";
import {
  checkPassed,
  findStaged,
  outOfPlan,
  stageOutcome,
  type Check,
  type RunJob,
  type StagedItem,
} from "./approve.mts";
import type { PlannedRelease } from "./stage.mts";

// Fences the approval decisions of `pnpm release:approve` (#3240).

const release = (name: string, version: string): PlannedRelease => ({
  name,
  version,
  tag: "latest",
  tarball: { path: `packages/${name}.tgz`, integrity: "sha256-x" },
});

const item = (
  packageName: string,
  version: string,
  id = `${packageName}-${version}`,
): StagedItem => ({
  id,
  packageName,
  version,
  tag: "latest",
});

describe("findStaged", () => {
  it("finds the staged item of a planned release", () => {
    expect(
      findStaged([item("karasu", "0.10.0"), item("karasu", "0.11.0")], release("karasu", "0.11.0"))
        ?.version,
    ).toBe("0.11.0");
    expect(findStaged([], release("karasu", "0.11.0"))).toBeNull();
  });

  it("refuses a version staged twice", () => {
    expect(() =>
      findStaged(
        [item("karasu", "0.11.0", "a"), item("karasu", "0.11.0", "b")],
        release("karasu", "0.11.0"),
      ),
    ).toThrow(/staged 2 times/);
  });
});

describe("outOfPlan", () => {
  it("lists what is staged but not planned, such as a higher version staged by a hijacked run", () => {
    const plan = [[release("karasu-skills", "0.3.0")], [release("karasu", "0.11.0")]];
    expect(
      outOfPlan(
        [item("karasu-skills", "0.3.0"), item("karasu", "0.11.0"), item("karasu", "9.0.0")],
        plan,
      ).map((i) => i.version),
    ).toEqual(["9.0.0"]);
  });
});

describe("checkPassed", () => {
  const same = { missing: [], extra: [], changed: [] };
  const base: Check = {
    release: release("karasu", "0.11.0"),
    staged: item("karasu", "0.11.0"),
    expectedTag: "latest",
    diff: same,
  };

  it("passes a staged version with the expected tag and the same files", () => {
    expect(checkPassed(base)).toBe(true);
  });

  it("fails when the version is not staged, has another tag, or differs", () => {
    expect(checkPassed({ ...base, staged: null, diff: null })).toBe(false);
    expect(checkPassed({ ...base, expectedTag: "rehearsal" })).toBe(false);
    expect(checkPassed({ ...base, diff: { ...same, changed: ["dist/index.js"] } })).toBe(false);
  });
});

describe("stageOutcome", () => {
  const job = (name: string, status: string, conclusion: string | null): RunJob => ({
    name,
    status,
    conclusion,
  });

  // Attempt 2 of release.yml run 46426406240 (the 2026-11-29 train, #3944):
  // the next group was staged while the extension job failed on "already exists".
  it("goes on when the stage jobs succeeded, whatever the VS Code and close jobs did", () => {
    expect(
      stageOutcome([
        job("Pack", "completed", "success"),
        job("Stage on npm", "completed", "success"),
        job("VS Code extension / Publish VS Code extension", "completed", "failure"),
        job("VS Code extension / Record release", "completed", "skipped"),
        job("Close the release train Issue", "completed", "failure"),
      ]),
    ).toEqual({ state: "staged" });
  });

  it("does not wait for the VS Code job queued behind another extension run", () => {
    expect(
      stageOutcome([
        job("Pack", "completed", "success"),
        job("Stage on npm", "completed", "success"),
        job("VS Code extension / Publish VS Code extension", "queued", null),
      ]),
    ).toEqual({ state: "staged" });
  });

  it("waits while a stage job runs or is not listed yet", () => {
    expect(
      stageOutcome([job("Pack", "completed", "success"), job("Stage on npm", "in_progress", null)]),
    ).toEqual({ state: "waiting", pending: ["Stage on npm"] });
    expect(stageOutcome([])).toEqual({ state: "waiting", pending: ["Pack", "Stage on npm"] });
  });

  it("stops on a stage job that finished other than success, skipped and cancelled included", () => {
    expect(
      stageOutcome([
        job("Pack", "completed", "failure"),
        job("Stage on npm", "completed", "skipped"),
      ]),
    ).toEqual({ state: "failed", problems: ["Pack: failure", "Stage on npm: skipped"] });
    expect(
      stageOutcome([
        job("Pack", "completed", "success"),
        job("Stage on npm", "completed", "cancelled"),
      ]),
    ).toEqual({ state: "failed", problems: ["Stage on npm: cancelled"] });
  });

  it("stops instead of waiting when one stage job already failed", () => {
    expect(
      stageOutcome([job("Pack", "completed", "failure"), job("Stage on npm", "queued", null)]),
    ).toEqual({ state: "failed", problems: ["Pack: failure"] });
  });

  it("stops when a stage job name is ambiguous", () => {
    expect(
      stageOutcome([
        job("Pack", "completed", "success"),
        job("Pack", "completed", "success"),
        job("Stage on npm", "completed", "success"),
      ]),
    ).toEqual({ state: "failed", problems: ["Pack: listed 2 times"] });
  });
});
