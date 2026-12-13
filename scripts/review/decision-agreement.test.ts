import { describe, expect, it } from "vitest";
import { type Comment, readDecisions, report, tally } from "./decision-agreement.ts";

const SHA = "a".repeat(40);

/** One `/pr-verify` record holding `rows`, on day `day` of the month. */
const comment = (rows: string[], over: Partial<Comment> & { day?: number } = {}): Comment => ({
  pr: 1,
  author: "kompiro",
  createdAt: `2027-01-${String(over.day ?? 1).padStart(2, "0")}T00:00:00Z`,
  body: `Decisions by kompiro (via /pr-verify) head=${SHA}:\n\n${rows.map((r) => `- ${r}`).join("\n")}\n`,
  ...over,
});

const row = (question: string, marks: string) => `${question} Answer: as recorded ${marks}`;

describe("readDecisions", () => {
  it("reads the question, the answer, the principle and the verdict", () => {
    const { decisions, unreadable } = readDecisions([
      comment([
        "The guard: skips `import()` Answer: fix it in this PR [change] [P1b] [differ]",
        "Which layout Answer: the one the PR draws [agree]",
      ]),
    ]);
    expect(unreadable).toEqual([]);
    expect(decisions).toMatchObject([
      {
        question: "The guard: skips `import()`",
        answer: "fix it in this PR",
        id: "P1b",
        verdict: "differ",
      },
      { question: "Which layout", id: null, verdict: "agree" },
    ]);
  });

  it("passes over rows without a verdict, as every record before #3896 is", () => {
    const old = [
      "For Reviewers 1 (marker): mark it. [change]",
      "The wording: it is in [keep]",
      "Local review #5 declined: accepted.",
    ];
    expect(readDecisions([comment(old)])).toEqual({ decisions: [], unreadable: [] });
  });

  it("reports a row it cannot count instead of dropping it", () => {
    const { decisions, unreadable } = readDecisions([
      comment([
        row("no verdict", "[P1a]"),
        row("two verdicts", "[P1a] [agree] [differ]"),
        row("two principles", "[P1a] [P1b] [agree]"),
        row("unknown principle", "[P9] [agree]"),
        "no answer part [P1a] [agree]",
      ]),
    ]);
    expect(decisions).toEqual([]);
    expect(unreadable).toHaveLength(5);
  });

  it("reports a mark that is not at the end of its own row", () => {
    const { decisions, unreadable } = readDecisions([
      comment([
        row("combined", "[P1b, differ]"),
        row("text after", "[P1b] [differ] (see the thread)"),
        row("misspelled", "[P1b ] [differ]"),
        row("round brackets", "(P1b) [differ]"),
        row("lower case", "[p1b] [differ]"),
      ]),
      comment([row("q", "[P1a] [differ]")], {
        body: `Decisions by kompiro (via /pr-verify) head=${SHA}: rerun\n- q Answer: a [P1a] [differ]`,
      }),
    ]);
    expect(decisions).toEqual([]);
    expect(unreadable).toHaveLength(6);
  });

  it("leaves marks the question itself talks about alone", () => {
    const { decisions, unreadable } = readDecisions([
      comment([
        row("`[P1b, differ]` is not read", "[P1a] [agree]"),
        row("`[P1b, differ]` is read now", "[keep]"),
        "The syntax Answer: write `[P1b]` before `[differ]` [P1b] [agree]",
      ]),
    ]);
    expect(unreadable).toEqual([]);
    expect(decisions.map((d) => [d.question, d.id])).toEqual([
      ["`[P1b, differ]` is not read", "P1a"],
      ["The syntax", "P1b"],
    ]);
  });

  it("reads the record the implementing session leaves too", () => {
    const body = `Decisions by kompiro (in the implementing session) head=${SHA}:\n- q Answer: fix it [P1g] [agree]\n`;
    expect(readDecisions([comment([], { body })]).decisions).toMatchObject([
      { question: "q", id: "P1g", verdict: "agree" },
    ]);
  });

  it("reads nested and numbered rows on their own", () => {
    const body = `Decisions by kompiro (via /pr-verify) head=${SHA}:\n- Decided by Claude:\n  - a Answer: x [P1b] [differ]\n  - b Answer: y [P1a] [agree]\n1. c Answer: z [agree]\n`;
    const { decisions, unreadable } = readDecisions([comment([], { body })]);
    expect(unreadable).toEqual([]);
    expect(decisions.map((d) => [d.question, d.id, d.verdict])).toEqual([
      ["a", "P1b", "differ"],
      ["b", "P1a", "agree"],
      ["c", null, "agree"],
    ]);
  });

  it("counts a question once per PR and principle, by its newest record", () => {
    const { decisions } = readDecisions([
      comment([row("q", "[P1a] [agree]")], { day: 3 }),
      comment([row("q", "[P1a] [differ]")], { day: 1 }),
      comment([row("q", "[P1a] [differ]")], { day: 2, pr: 2 }),
      comment([row("q", "[P1b] [agree]")], { day: 2 }),
    ]);
    expect(decisions.map((d) => [d.pr, d.id, d.verdict])).toEqual([
      [2, "P1a", "differ"],
      [1, "P1b", "agree"],
      [1, "P1a", "agree"],
    ]);
  });

  it("joins a row that continues on the next line", () => {
    const body = `Decisions by kompiro (via /pr-verify) head=${SHA}:\r\n- a long\r\n  question Answer: yes\r\n  [P1a] [agree]\r\n`;
    expect(readDecisions([comment([], { body })]).decisions).toMatchObject([
      { question: "a long question", answer: "yes", id: "P1a" },
    ]);
  });

  it("reads only kompiro's comments with the record's first line", () => {
    const rows = [row("q", "[P1a] [differ]")];
    const other = comment(rows, { author: "someone" });
    const prose = comment(rows, { body: `Decisions by kompiro, discussed:\n- ${rows[0]}` });
    expect(readDecisions([other])).toEqual({ decisions: [], unreadable: [] });
    // Marks under another first line were meant to count, so they are reported.
    expect(readDecisions([prose])).toEqual({
      decisions: [],
      unreadable: [expect.stringContaining("the first line is not the record's")],
    });
  });
});

describe("tally", () => {
  /** `verdicts`, oldest first, one a day, each on its own question. */
  const decisions = (id: string, verdicts: string) =>
    readDecisions(
      [...verdicts].map((v, i) =>
        comment([row(`q${i}`, `[${id}] [${v === "d" ? "differ" : "agree"}]`)], { day: i + 1 }),
      ),
    ).decisions;
  const of = (id: string, verdicts: string) =>
    tally(decisions(id, verdicts)).find((t) => t.id === id);

  it("takes a delegated principle back to asking at two differ in the last 10", () => {
    expect(of("P1a", "ad")?.call).toBe("keep");
    expect(of("P1a", "dd")?.call).toBe("ask again");
    // The first `d` is the 11th newest.
    expect(of("P1a", "daaaaaaaaad")).toMatchObject({
      total: 11,
      recent: 10,
      differ: 1,
      call: "keep",
    });
  });

  it("lets a principle that asks be delegated only after 10 records with at most one differ", () => {
    expect(of("P1g", "aaaaaaaaa")?.call).toBe("keep");
    expect(of("P1g", "aaaaaaaaad")?.call).toBe("can be delegated");
    expect(of("P1g", "aaaaaaaadd")?.call).toBe("keep");
  });

  it("lists every principle, and the answers that differ, those without one included", () => {
    const text = report(
      readDecisions([
        comment([
          row("which colour", "[differ]"),
          row("x", "[P1a] [differ]"),
          row("y", "[P2] [agree]"),
        ]),
      ]),
    );
    expect(text).toContain("| P1g | ask | 0 | 0 of 0 | keep |");
    expect(text).toContain("no principle: which colour Answer: as recorded");
    expect(text).toContain("P1a: x");
    expect(text).not.toContain("P2: y");
  });
});
