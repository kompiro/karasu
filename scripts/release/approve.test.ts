import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  approveStaged,
  attachedWithStderr,
  checkPassed,
  findStaged,
  outOfPlan,
  reviewPending,
  stageOutcome,
  type Check,
  type CommandOutcome,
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

// #4395: what npm printed in the 2026-12-27 train, after the 2FA.
const PENDING: CommandOutcome = {
  status: 1,
  stderr: [
    "npm notice Approving staged package 13b505f8-3266-459a-9e25-724d3533f3b7",
    "npm error code E409",
    "npm error 409 Conflict - POST https://registry.npmjs.org/-/stage/***/approve - @karasu-tools/core@0.6.0 can't be approved yet because automated review hasn't finished. Try again in a few minutes.",
  ].join("\n"),
};
const OTHER_CONFLICT: CommandOutcome = {
  status: 1,
  stderr: "npm error code E409\nnpm error 409 Conflict - the version is already published",
};
const APPROVED: CommandOutcome = { status: 0, stderr: "" };

describe("reviewPending", () => {
  it("recognizes only npm's unfinished automated review", () => {
    expect(reviewPending(PENDING)).toBe(true);
    expect(reviewPending(OTHER_CONFLICT)).toBe(false);
    expect(reviewPending({ status: 1, stderr: "npm error code EOTP" })).toBe(false);
    expect(reviewPending({ ...PENDING, status: 0 })).toBe(false);
  });
});

describe("approveStaged", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const approving = (...outcomes: CommandOutcome[]) => {
    const approve = vi.fn<() => Promise<CommandOutcome>>(async () =>
      outcomes.length > 1 ? outcomes.shift()! : outcomes[0],
    );
    const wait = vi.fn<(ms: number) => Promise<void>>(async () => {});
    return { approve, wait, result: approveStaged("karasu@0.12.0", approve, wait) };
  };

  it("does not wait when the first approval passes", async () => {
    const { approve, wait, result } = approving(APPROVED);
    await result;
    expect(approve).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
  });

  it("waits minutes, not seconds, between retries, since each one asks for 2FA", async () => {
    const { approve, wait, result } = approving(PENDING, PENDING, APPROVED);
    await result;
    expect(approve).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls).toEqual([[180_000], [180_000]]);
  });

  it("gives up after the last retry and says how to go on", async () => {
    const { approve, wait, result } = approving(PENDING);
    await expect(result).rejects.toThrow(/run pnpm release:approve again/);
    expect(approve).toHaveBeenCalledTimes(11);
    expect(wait).toHaveBeenCalledTimes(10);
  });

  it("stops at once on any other failure, also after a retry", async () => {
    const first = approving(OTHER_CONFLICT);
    await expect(first.result).rejects.toThrow(/approving karasu@0\.12\.0 failed \(exit 1\)/);
    expect(first.wait).not.toHaveBeenCalled();

    const later = approving(PENDING, OTHER_CONFLICT);
    await expect(later.result).rejects.toThrow(/failed \(exit 1\)/);
    expect(later.approve).toHaveBeenCalledTimes(2);
  });
});

describe("attachedWithStderr", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the exit status and stderr, and still shows the stderr", async () => {
    const shown = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const outcome = await attachedWithStderr(process.execPath, [
      "--eval",
      "console.error('npm error code E409'); process.exitCode = 3;",
    ]);
    expect(outcome).toEqual({ status: 3, stderr: "npm error code E409\n" });
    expect(shown.mock.calls.map(([chunk]) => chunk).join("")).toBe("npm error code E409\n");
  });

  it("fails when the command cannot start", async () => {
    await expect(attachedWithStderr("karasu-no-such-command", [])).rejects.toThrow(/ENOENT/);
  });
});
