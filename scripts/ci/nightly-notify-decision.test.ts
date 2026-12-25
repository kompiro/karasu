import { afterEach, describe, expect, it, vi } from "vitest";
import { readWorkflowText, runNotifyScript } from "./notify-script";

// Fences the reporting rule decided in ADR-2807 and kept by ADR-3257: the
// `ci: nightly-e2e` tracker follows the *suite's* verdict, not the job's
// result. A job cancelled by its own budget during setup reached no verdict
// and must not be reported as a failing test (#2807), while a job that failed
// before the suite ran leaves main unverified and still has to be reported.

const WORKFLOW = "e2e-nightly.yml";

async function runNotify(options: {
  jobResult: string;
  testOutcome: string;
  retryCheck?: string;
  openIssues?: readonly { number: number }[];
}) {
  vi.stubEnv("OUTCOME", options.jobResult);
  vi.stubEnv("TEST_OUTCOME", options.testOutcome);
  vi.stubEnv("RETRY_CHECK", options.retryCheck ?? "success");
  return runNotifyScript(WORKFLOW, "ci: nightly-e2e", options.openIssues);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("nightly tracking issue follows the suite's verdict (ADR-3257)", () => {
  it("opens the tracker when the suite ran and failed", async () => {
    const { calls } = await runNotify({ jobResult: "failure", testOutcome: "failure" });
    expect(calls.map((call) => call.method)).toEqual(["create"]);
    expect(calls[0].body).toContain("Nightly E2E failed on `abc1234`");
  });

  it("closes the tracker when the suite passed", async () => {
    const { calls } = await runNotify({
      jobResult: "success",
      testOutcome: "success",
      openIssues: [{ number: 7 }],
    });
    expect(calls.map((call) => call.method)).toEqual(["createComment", "update"]);
    expect(calls[1].state).toBe("closed");
  });

  it("closes the tracker when the suite passed but a later step failed", async () => {
    // The artifact uploads run `if: always()`. Their
    // failure makes the job red, but the suite is green and the tracker is
    // about the suite.
    const { calls } = await runNotify({
      jobResult: "failure",
      testOutcome: "success",
      openIssues: [{ number: 7 }],
    });
    expect(calls.map((call) => call.method)).toEqual(["createComment", "update"]);
    expect(calls[1].state).toBe("closed");
  });

  it("reports a suite that passed but failed the retry check", async () => {
    // A retry-pass is not a recovery (TPL-976).
    const { calls } = await runNotify({
      jobResult: "failure",
      testOutcome: "success",
      retryCheck: "failure",
      openIssues: [{ number: 7 }],
    });
    expect(calls.map((call) => call.method)).toEqual(["createComment"]);
    expect(calls[0].body).toContain("the retry check failed");
  });

  it("leaves the tracker alone when the suite passed but the retry check did not run", async () => {
    const { calls } = await runNotify({
      jobResult: "cancelled",
      testOutcome: "success",
      retryCheck: "",
      openIssues: [{ number: 7 }],
    });
    expect(calls).toEqual([]);
  });

  it("hands the retry check's outcome to the notify step", () => {
    const workflow = readWorkflowText(WORKFLOW);
    expect(workflow).toContain("retry-check: ${{ steps.retry-check.outcome }}");
    expect(workflow).toContain("RETRY_CHECK: ${{ needs.e2e.outputs.retry-check }}");
    expect(workflow).toMatch(
      /id: retry-check\n(?:(?! +- ).*\n)*? +run: .*playwright-flaky-summary/,
    );
  });

  it("leaves the tracker alone when the job was cancelled before a verdict", async () => {
    // The #2805 shape: the budget ran out in `apt-get`, no test ever ran.
    const { calls, notices } = await runNotify({
      jobResult: "cancelled",
      testOutcome: "",
      openIssues: [{ number: 7 }],
    });
    expect(calls).toEqual([]);
    expect(notices[0]).toContain("reached no suite verdict");
  });

  it("reports a job that failed before the suite ran, without claiming a test failed", async () => {
    // `pnpm install` or the browser download broke: main is unverified, so the
    // tracker still opens — but it says the suite never reported.
    const { calls } = await runNotify({ jobResult: "failure", testOutcome: "" });
    expect(calls.map((call) => call.method)).toEqual(["create"]);
    expect(calls[0].body).toContain("could not run");
    expect(calls[0].body).not.toContain("Nightly E2E failed on");
  });
});
