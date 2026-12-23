import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  collectFlakies,
  percentile,
  renderAnnotations,
  renderSummary,
  renderTimingSummary,
  retryProblems,
  runMain,
  summarizeTimings,
  type FlakyTest,
} from "./playwright-flaky-summary.ts";

interface FakeSuite {
  title?: string;
  suites?: FakeSuite[];
  specs?: unknown[];
}

function makeReport(
  specs: Array<{
    file: string;
    line?: number;
    specTitle: string;
    suiteTitles?: string[];
    testTitle: string;
    results: Array<"passed" | "failed" | "timedOut" | "skipped">;
  }>,
): { config: { projects: { name: string; retries: number }[] }; suites: FakeSuite[] } {
  const root: FakeSuite[] = [{ specs: [] }];
  for (const s of specs) {
    let target: FakeSuite = root[0];
    for (const t of s.suiteTitles ?? []) {
      const arr = (target.suites ??= []);
      let next = arr.find((x) => x.title === t);
      if (!next) {
        next = { title: t, specs: [] };
        arr.push(next);
      }
      target = next;
    }
    const specsArr = (target.specs ??= []);
    specsArr.push({
      title: s.specTitle,
      file: s.file,
      line: s.line,
      tests: [
        {
          title: s.testTitle,
          results: s.results.map((status, i) => ({ status, retry: i })),
        },
      ],
    });
  }
  return { config: { projects: [{ name: "chromium", retries: 0 }] }, suites: root };
}

describe("collectFlakies", () => {
  it("returns empty when nothing failed even once", () => {
    const report = makeReport([
      {
        file: "tests/a.spec.ts",
        specTitle: "a",
        testTitle: "passes",
        results: ["passed"],
      },
    ]);
    expect(collectFlakies(report as unknown as Parameters<typeof collectFlakies>[0])).toEqual([]);
  });

  it("returns empty for tests that failed on every attempt (those are real failures, surfaced separately)", () => {
    const report = makeReport([
      {
        file: "tests/a.spec.ts",
        specTitle: "a",
        testTitle: "still failing",
        results: ["failed", "failed"],
      },
    ]);
    expect(collectFlakies(report as unknown as Parameters<typeof collectFlakies>[0])).toEqual([]);
  });

  it("flags a test that failed then passed on retry", () => {
    const report = makeReport([
      {
        file: "tests/flaky.spec.ts",
        line: 42,
        specTitle: "spec",
        suiteTitles: ["chromium", "outer"],
        testTitle: "retry-pass case",
        results: ["failed", "passed"],
      },
    ]);
    expect(collectFlakies(report as unknown as Parameters<typeof collectFlakies>[0])).toEqual<
      FlakyTest[]
    >([
      {
        file: "tests/flaky.spec.ts",
        line: 42,
        title: "chromium › outer › spec › retry-pass case",
        attempts: 2,
      },
    ]);
  });

  it("flags timedOut → passed as flaky", () => {
    const report = makeReport([
      {
        file: "tests/timeout.spec.ts",
        specTitle: "s",
        testTitle: "timed out then passed",
        results: ["timedOut", "passed"],
      },
    ]);
    expect(
      collectFlakies(report as unknown as Parameters<typeof collectFlakies>[0]).map((f) => f.title),
    ).toEqual(["s › timed out then passed"]);
  });

  it("ignores skipped tests", () => {
    const report = makeReport([
      {
        file: "tests/skip.spec.ts",
        specTitle: "s",
        testTitle: "skipped",
        results: ["skipped"],
      },
    ]);
    expect(collectFlakies(report as unknown as Parameters<typeof collectFlakies>[0])).toEqual([]);
  });

  it("handles missing suites array gracefully", () => {
    expect(collectFlakies({})).toEqual([]);
  });
});

describe("renderSummary", () => {
  it("returns the success message when no flakies", () => {
    const out = renderSummary([]);
    expect(out).toContain("No retry-pass");
    expect(out).toContain("✅");
  });

  it("renders a markdown table when flakies exist", () => {
    const out = renderSummary([
      { file: "tests/a.spec.ts", line: 10, title: "outer › passes on retry", attempts: 2 },
      { file: "tests/b.spec.ts", title: "noisy", attempts: 2 },
    ]);
    expect(out).toContain("**2**");
    expect(out).toContain("tests/a.spec.ts:10");
    expect(out).toContain("passes on retry");
    expect(out).toContain("tests/b.spec.ts");
    expect(out).toContain("TPL-1171");
  });

  it("uses the singular form when exactly one flaky test", () => {
    const out = renderSummary([{ file: "tests/a.spec.ts", title: "only one", attempts: 2 }]);
    expect(out).toContain("**1** retry-pass (flaky) test in this run");
  });
});

describe("renderAnnotations", () => {
  it("emits an ::error:: per flaky with file/line when available", () => {
    const annotations = renderAnnotations([
      { file: "tests/a.spec.ts", line: 7, title: "x", attempts: 2 },
      { file: "tests/b.spec.ts", title: "y", attempts: 3 },
    ]);
    expect(annotations[0]).toBe(
      "::error file=tests/a.spec.ts,line=7::Flaky (passed on retry, 2 attempts): x",
    );
    expect(annotations[1]).toBe(
      "::error file=tests/b.spec.ts::Flaky (passed on retry, 3 attempts): y",
    );
  });
});

describe("runMain", () => {
  it("fails with a message when the report is missing", () => {
    const lines: string[] = [];
    const code = runMain({
      reportPath: "/nonexistent/results.json",
      summaryPath: undefined,
      stdout: (l) => lines.push(l),
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("report not found");
  });

  it("writes the summary to GITHUB_STEP_SUMMARY when set", () => {
    const dir = mkdtempSync(join(tmpdir(), "flaky-summary-"));
    const reportPath = join(dir, "results.json");
    const summaryPath = join(dir, "step-summary.md");
    const report = makeReport([
      {
        file: "tests/flaky.spec.ts",
        line: 1,
        specTitle: "spec",
        testTitle: "flaky one",
        results: ["failed", "passed"],
      },
    ]);
    writeFileSync(reportPath, JSON.stringify(report));
    writeFileSync(summaryPath, ""); // pre-create — runMain appends
    const lines: string[] = [];
    const code = runMain({ reportPath, summaryPath, stdout: (l) => lines.push(l) });
    expect(code).toBe(1);
    const written = readFileSync(summaryPath, "utf8");
    expect(written).toContain("flaky one");
    // Annotation is on stdout, not in the summary file.
    expect(lines.some((l) => l.startsWith("::error file="))).toBe(true);
  });

  it("fails when a test passed on a retry", () => {
    const dir = mkdtempSync(join(tmpdir(), "flaky-summary-"));
    const reportPath = join(dir, "results.json");
    const report = makeReport([
      {
        file: "tests/a.spec.ts",
        specTitle: "a",
        testTitle: "1",
        results: ["failed", "passed"],
      },
      {
        file: "tests/b.spec.ts",
        specTitle: "b",
        testTitle: "2",
        results: ["timedOut", "passed"],
      },
    ]);
    writeFileSync(reportPath, JSON.stringify(report));
    const code = runMain({
      reportPath,
      summaryPath: undefined,
      stdout: () => {},
    });
    expect(code).toBe(1);
  });

  const passed = [
    { file: "tests/a.spec.ts", specTitle: "a", testTitle: "1", results: ["passed" as const] },
  ];
  it.each<[string, (report: ReturnType<typeof makeReport>) => void, number, string]>([
    ["a clean run", () => {}, 0, ""],
    [
      "a project set up to retry, though nothing did",
      (report) => (report.config.projects[0].retries = 2),
      1,
      "retries: 2",
    ],
    ["a report with no project", (report) => (report.config.projects = []), 1, "names no project"],
  ])("judges %s", (_name, change, expected, message) => {
    const reportPath = join(mkdtempSync(join(tmpdir(), "flaky-summary-")), "results.json");
    const report = makeReport(passed);
    change(report);
    writeFileSync(reportPath, JSON.stringify(report));
    const lines: string[] = [];
    const stdout = (line: string) => lines.push(line);
    expect(runMain({ reportPath, summaryPath: undefined, stdout })).toBe(expected);
    expect(lines.filter((l) => l.startsWith("::error::")).join("\n")).toContain(message);
  });

  it("counts a retry that failed too", () => {
    const report = makeReport([
      { file: "tests/a.spec.ts", specTitle: "a", testTitle: "1", results: ["failed", "failed"] },
    ]);
    expect(retryProblems(report as unknown as Parameters<typeof retryProblems>[0])).toEqual([
      "1 attempt(s) were retries",
    ]);
  });

  it("fails on a malformed JSON report", () => {
    const dir = mkdtempSync(join(tmpdir(), "flaky-summary-"));
    const reportPath = join(dir, "results.json");
    writeFileSync(reportPath, "{ not valid json");
    const lines: string[] = [];
    const code = runMain({ reportPath, summaryPath: undefined, stdout: (l) => lines.push(l) });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("failed to parse");
  });
});

interface TimedResult {
  status?: "passed" | "failed" | "timedOut" | "skipped";
  duration: number;
  /** Seconds after the run start. */
  at?: number;
  error?: string;
  stderr?: string;
}

function makeTimedReport(
  files: Record<string, Record<string, TimedResult>>,
  extra: { workers?: number; runDuration?: number } = {},
) {
  const t0 = Date.parse("2026-10-14T00:00:00.000Z");
  return {
    config: { workers: extra.workers },
    stats: { startTime: new Date(t0).toISOString(), duration: extra.runDuration },
    suites: Object.entries(files).map(([file, tests]) => ({
      title: file,
      file,
      specs: Object.entries(tests).map(([title, r], i) => ({
        title,
        file,
        line: i + 1,
        tests: [
          {
            title: "",
            results: [
              {
                status: r.status ?? "passed",
                retry: 0,
                duration: r.duration,
                startTime:
                  r.at !== undefined ? new Date(t0 + r.at * 1000).toISOString() : undefined,
                errors: r.error ? [{ message: r.error }] : [],
                stdout: [],
                stderr: r.stderr ? [{ text: r.stderr }] : [],
              },
            ],
          },
        ],
      })),
    })),
  };
}

describe("percentile", () => {
  it("uses the nearest rank", () => {
    const xs = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(percentile(xs, 95)).toBe(19);
    expect(percentile(xs, 100)).toBe(20);
    expect(percentile([7], 95)).toBe(7);
  });

  it("returns 0 for no samples", () => {
    expect(percentile([], 95)).toBe(0);
  });
});

describe("summarizeTimings", () => {
  it("aggregates per spec file and ranks by summed duration", () => {
    const summary = summarizeTimings(
      makeTimedReport(
        {
          "a.spec.ts": { one: { duration: 1000, at: 0 }, two: { duration: 2000, at: 1 } },
          "b.spec.ts": { only: { duration: 5000, at: 0 } },
        },
        { workers: 2, runDuration: 6000 },
      ),
    );
    expect(summary.workers).toBe(2);
    expect(summary.runWallMs).toBe(6000);
    expect(summary.tests).toBe(3);
    expect(summary.specs).toEqual([
      { file: "b.spec.ts", tests: 1, totalMs: 5000, wallMs: 5000 },
      { file: "a.spec.ts", tests: 2, totalMs: 3000, wallMs: 3000 },
    ]);
    expect(summary.slowestTest?.title).toBe("b.spec.ts › only");
    expect(summary.p95Ms).toBe(5000);
  });

  it("measures a file's wall span apart from its summed duration when its tests overlap", () => {
    const summary = summarizeTimings(
      makeTimedReport({
        "a.spec.ts": { one: { duration: 4000, at: 0 }, two: { duration: 4000, at: 1 } },
      }),
    );
    expect(summary.specs[0]).toMatchObject({ totalMs: 8000, wallMs: 5000 });
  });

  it("leaves the wall span unknown when a start time is missing", () => {
    const summary = summarizeTimings(makeTimedReport({ "a.spec.ts": { one: { duration: 1000 } } }));
    expect(summary.specs[0].wallMs).toBeUndefined();
  });

  it("does not time skipped tests", () => {
    const summary = summarizeTimings(
      makeTimedReport({
        "a.spec.ts": {
          ran: { duration: 1000, at: 0 },
          skipped: { status: "skipped", duration: 0 },
        },
      }),
    );
    expect(summary.tests).toBe(1);
    expect(summary.specs[0].tests).toBe(1);
  });

  it("reports OPFS-handle errors from error messages and captured output", () => {
    const summary = summarizeTimings(
      makeTimedReport({
        "a.spec.ts": {
          failed: {
            status: "failed",
            duration: 1000,
            at: 0,
            error: "Error: boom\nAbortError: The operation was aborted.",
          },
          logged: { duration: 1000, at: 1, stderr: "createWritable failed: lock held" },
          clean: { duration: 1000, at: 2, error: "Error: unrelated" },
        },
      }),
    );
    expect(summary.opfsErrors).toEqual([
      {
        file: "a.spec.ts",
        title: "a.spec.ts › failed",
        line: 1,
        excerpt: "AbortError: The operation was aborted.",
      },
      {
        file: "a.spec.ts",
        title: "a.spec.ts › logged",
        line: 2,
        excerpt: "createWritable failed: lock held",
      },
    ]);
  });

  it("decodes buffer-backed captured output before matching", () => {
    const report = makeTimedReport({ "a.spec.ts": { logged: { duration: 1000, at: 0 } } });
    report.suites[0].specs[0].tests[0].results[0].stdout = [
      { buffer: Buffer.from("createWritable rejected\n").toString("base64") },
    ] as never;
    expect(summarizeTimings(report).opfsErrors.map((e) => e.excerpt)).toEqual([
      "createWritable rejected",
    ]);
  });

  it("handles an empty report", () => {
    expect(summarizeTimings({})).toMatchObject({ tests: 0, p95Ms: 0, specs: [], opfsErrors: [] });
  });
});

describe("renderTimingSummary", () => {
  it("prints the headline numbers and the top-N spec table", () => {
    const summary = summarizeTimings(
      makeTimedReport(
        {
          "a.spec.ts": { one: { duration: 1000, at: 0 } },
          "b.spec.ts": { one: { duration: 2000, at: 0 } },
          "c.spec.ts": { one: { duration: 3000, at: 0 } },
        },
        { workers: 2, runDuration: 3500 },
      ),
    );
    const out = renderTimingSummary(summary, 2);
    expect(out).toContain("- Workers: 2");
    expect(out).toContain("- Run wall time: 3.5s");
    expect(out).toContain("- p95 per test: 3.0s");
    expect(out).toContain("OPFS-handle errors (`createWritable` / `AbortError`): 0");
    expect(out).toContain("top 2 of 3");
    expect(out).toContain("| `c.spec.ts` | 1 | 3.0s | 3.0s |");
    expect(out).toContain("| `b.spec.ts` | 1 | 2.0s | 2.0s |");
    expect(out).not.toContain("`a.spec.ts`");
    expect(out).not.toContain("### OPFS-handle errors");
  });

  it("lists OPFS-handle errors with pipes escaped", () => {
    const summary = summarizeTimings(
      makeTimedReport({
        "a.spec.ts": { bad: { status: "failed", duration: 1, at: 0, error: "AbortError | lock" } },
      }),
    );
    expect(renderTimingSummary(summary)).toContain(
      "| `a.spec.ts:1` | a.spec.ts › bad | AbortError \\| lock |",
    );
  });
});

describe("runMain timings", () => {
  it("appends the timing section after the flaky summary", () => {
    const dir = mkdtempSync(join(tmpdir(), "flaky-summary-"));
    const reportPath = join(dir, "results.json");
    const summaryPath = join(dir, "step-summary.md");
    writeFileSync(
      reportPath,
      JSON.stringify(makeTimedReport({ "a.spec.ts": { one: { duration: 1000, at: 0 } } })),
    );
    writeFileSync(summaryPath, "");
    runMain({ reportPath, summaryPath, stdout: () => {} });
    const written = readFileSync(summaryPath, "utf8");
    expect(written.indexOf("## Playwright flaky-pass summary")).toBeLessThan(
      written.indexOf("## Playwright timings"),
    );
  });
});
