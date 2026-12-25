import { afterEach, describe, expect, it, vi } from "vitest";
import { readWorkflowText, RUN_NUMBER, runNotifyScript } from "./notify-script";
import { asMap, asStrings, readWorkflow } from "./workflow-yaml";

// Fences what the weekly VS Code run (#3724) does to its tracking Issue. Two
// suites share one Issue, so it may close only when both passed, and it follows
// the suites' verdicts rather than the job results (ADR-3257).

const WORKFLOW = "vscode-e2e.yml";
const LABEL = "ci: weekly-vscode-e2e";

/** [job result, test step outcome]; the outcome is empty when the step never ran. */
type Suite = readonly [job: string, tests: string];
const PASSED: Suite = ["success", "success"];
const FAILED: Suite = ["failure", "failure"];
const NOT_RUN: Suite = ["failure", ""];
const CANCELLED: Suite = ["cancelled", ""];

function runNotify(
  host: Suite,
  webview: Suite,
  openIssues?: readonly { number: number }[],
  recentRuns?: readonly { event: string; run_number: number }[],
) {
  vi.stubEnv("HOST_JOB", host[0]);
  vi.stubEnv("HOST_TESTS", host[1]);
  vi.stubEnv("WEBVIEW_JOB", webview[0]);
  vi.stubEnv("WEBVIEW_TESTS", webview[1]);
  return runNotifyScript(WORKFLOW, LABEL, openIssues, recentRuns);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("weekly VS Code tracking issue follows both suites", () => {
  it.each([
    ["the extension host fails", FAILED, PASSED],
    ["the WebView suite fails", PASSED, FAILED],
    ["one fails and the other has no verdict", CANCELLED, FAILED],
  ])("opens the tracker when %s", async (_name, host, webview) => {
    const { calls } = await runNotify(host, webview);
    expect(calls.map((call) => call.method)).toEqual(["create"]);
    expect(calls[0].labels).toEqual([LABEL, "topic: testing"]);
    expect(calls[0].body).toContain("did not pass on `abc1234`");
    expect(calls[0].body).toContain(": failed");
  });

  it("reports a job that failed before its tests, without claiming a test failed", async () => {
    const { calls } = await runNotify(NOT_RUN, PASSED);
    expect(calls.map((call) => call.method)).toEqual(["create"]);
    expect(calls[0].body).toContain("VS Code extension host: could not run");
    expect(calls[0].body).not.toContain(": failed");
  });

  it("comments on the oldest open tracker instead of opening another", async () => {
    const { calls } = await runNotify(FAILED, PASSED, [{ number: 9 }, { number: 7 }]);
    expect(calls.map(({ method, number }) => [method, number])).toEqual([["createComment", 7]]);
  });

  it("closes the tracker when both suites passed", async () => {
    const { calls } = await runNotify(PASSED, PASSED, [{ number: 7 }]);
    expect(calls.map((call) => call.method)).toEqual(["createComment", "update"]);
    expect(calls[1].state).toBe("closed");
  });

  it("closes the tracker when both passed but a later step failed", async () => {
    const { calls } = await runNotify(["failure", "success"], PASSED, [{ number: 7 }]);
    expect(calls.map((call) => call.method)).toEqual(["createComment", "update"]);
  });

  it("does nothing when both passed and no tracker is open", async () => {
    expect((await runNotify(PASSED, PASSED)).calls).toEqual([]);
  });

  it.each([
    ["one suite passed and the other was cancelled", PASSED, CANCELLED],
    ["both were cancelled", CANCELLED, CANCELLED],
  ])("leaves the tracker alone when %s", async (_name, host, webview) => {
    const { calls, notices } = await runNotify(host, webview, [{ number: 7 }]);
    expect(calls).toEqual([]);
    expect(notices[0]).toContain("no verdict");
  });

  it("hands each suite's own outcome to the notify step", () => {
    const text = readWorkflowText(WORKFLOW);
    for (const [prefix, job] of [
      ["HOST", "vscode-e2e"],
      ["WEBVIEW", "vscode-webview-e2e"],
    ]) {
      expect(text).toContain(`${prefix}_JOB: \${{ needs.${job}.result }}`);
      expect(text).toContain(`${prefix}_TESTS: \${{ needs.${job}.outputs.result }}`);
    }
    // `result` reads the step with this id, which has to be the one that runs the tests.
    expect(text.match(/^ {6}result: \$\{\{ steps\.run-tests\.outcome \}\}$/gm)).toHaveLength(2);
    expect(
      text.match(
        /id: run-tests\n(?:(?! +- ).*\n)*? +run: xvfb-run -a pnpm --filter \S+vscode-e2e /g,
      ),
    ).toHaveLength(2);
  });

  it.each([
    ["passed", "schedule", PASSED],
    ["failed", "schedule", FAILED],
    ["passed", "workflow_dispatch", PASSED],
  ])("when an old run is re-run and %s, a newer %s run wins", async (_name, event, suite) => {
    // More PR runs from a fork's `main` than a page holds must not hide it.
    const newer = [
      { event, run_number: RUN_NUMBER + 1 },
      ...Array.from({ length: 120 }, (_, i) => ({
        event: "pull_request",
        run_number: RUN_NUMBER + 2 + i,
      })),
    ];
    const { calls, notices } = await runNotify(suite, suite, [{ number: 7 }], newer);
    expect(calls).toEqual([]);
    expect(notices[0]).toContain("is newer");
  });

  it("is not held back by itself, older runs or a PR run", async () => {
    const { calls } = await runNotify(
      PASSED,
      PASSED,
      [{ number: 7 }],
      [
        { event: "pull_request", run_number: RUN_NUMBER + 1 },
        { event: "schedule", run_number: RUN_NUMBER },
        { event: "schedule", run_number: RUN_NUMBER - 1 },
      ],
    );
    expect(calls.map((call) => call.method)).toEqual(["createComment", "update"]);
  });

  it("runs both suites without a PR, and lets only the notify job write", () => {
    const workflow = readWorkflow(WORKFLOW);
    const { notify, ...suites } = Object.fromEntries(
      Object.entries(asMap(workflow.jobs)).map(([id, job]) => [id, asMap(job)]),
    );
    expect(Object.keys(suites).sort()).toEqual(asStrings(notify.needs).sort());
    for (const job of Object.values(suites)) {
      // True on a schedule, where there is no `pull_request` to read.
      expect(job.if).toBe("github.event.pull_request.draft != true");
      expect(job).not.toHaveProperty("permissions");
    }
    expect(asMap(workflow.permissions)).toEqual({ contents: "read" });
    expect(asMap(notify.permissions)).toEqual({ actions: "read", issues: "write" });
    expect(notify.if).toBe(
      "${{ always() && github.event_name != 'pull_request' && github.ref == 'refs/heads/main' }}",
    );
  });
});
