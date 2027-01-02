import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  answerRow,
  type Finding,
  type GitFacts,
  decisionErrors,
  parseRecord,
  recordErrors,
  recordSummary,
  renderDecisions,
  renderRecord,
  severityOf,
  upsertDecisions,
  upsertRecord,
  verifyRecord,
} from "./local-review-record.ts";

const BASE = "b".repeat(40);
const HEAD = "a".repeat(40);
const FIX = "f".repeat(40);
const OLD_HEAD = "c".repeat(40);

/** A repository where HEAD descends from FIX and leaves the base at BASE. */
const facts = (over: Partial<GitFacts> = {}): GitFacts => ({
  headSha: HEAD,
  mergeBase: () => BASE,
  resolve: (rev) => [HEAD, FIX, OLD_HEAD].find((sha) => sha.startsWith(rev)) ?? null,
  isAncestor: (a, b) => a === b || (b === HEAD && (a === FIX || a === OLD_HEAD)),
  onlyBaseMerges: () => true,
  sameChange: () => true,
  ...over,
});

const finding = (f: Partial<Finding>): Finding => ({
  reviewer: "engineering",
  sev: "Major",
  where: "packages/core/src/x.ts:42",
  finding: "...",
  disposition: `fixed in ${FIX.slice(0, 7)}`,
  ...f,
});

const body = (
  findings: Finding[],
  extra: { head?: string; reviewers?: string; waived?: string } = {},
) =>
  `## Summary\n\nText.\n\n${renderRecord({
    base: BASE,
    head: extra.head ?? HEAD,
    reviewers:
      extra.reviewers ?? "/engineering:code-review (fresh subagent), coderabbit CLI --deep",
    waived: extra.waived,
    findings,
    verification: `pass 1 at ${HEAD}, files touched by fix commits, 0 new findings`,
  })}\n`;

const check = (b: string, tier: "low" | "design" | "medium" = "low", git = facts()) =>
  verifyRecord(parseRecord(b), tier, git);

describe("parseRecord / renderRecord", () => {
  it("reads back what it writes, pipes in a finding included", () => {
    const f = [finding({ finding: "a | b" }), finding({ sev: "Minor", disposition: "→ #3360" })];
    const parsed = parseRecord(body(f));
    expect("record" in parsed && parsed.record.findings).toEqual(f);
    expect("record" in parsed && parsed.record.head).toBe(HEAD);
  });

  it("is an error without a record, with two records, or with an unclosed one", () => {
    expect(parseRecord("no record here")).toHaveProperty("error");
    expect(parseRecord(body([]) + body([]))).toHaveProperty("error");
    expect(
      parseRecord(`<!-- local-review:v1 base=${BASE} head=${HEAD} -->\nReviewers: x`),
    ).toHaveProperty("error");
  });

  it("folds the record under the heading and keeps it readable (#3875)", () => {
    const b = body([finding({}), finding({ sev: "Minor", disposition: "declined: out of scope" })]);
    // Each part is present (indexOf would give -1) and comes after the one before.
    const parts = [
      "## Local review",
      "<details><summary>2 findings: 1 fixed, 1 declined</summary>",
      "Reviewers:",
      "| # | Reviewer |",
      "Verification:",
      "</details>",
      "<!-- /local-review -->",
    ];
    const at = parts.map((part) => b.indexOf(part));
    expect(at.filter((i) => i < 0)).toEqual([]);
    expect(at).toEqual([...at].sort((x, y) => x - y));
    // GitHub renders a table inside <details> only with a blank line before it.
    expect(b).toMatch(/<\/summary>\n\n/);
    expect(b).toMatch(/\n\n<\/details>\n\n<!-- \/local-review -->/);
  });

  it("keeps the author's text from breaking the fold, and reads it back (#3875)", () => {
    // Each of these broke the fold on GitHub: a bare tag, an unclosed tag, a code
    // span that a link, image or autolink takes apart, a code span across lines,
    // and a fence opened by a lone CR. The record's own marker inside a code span
    // cut the record short when read back.
    const hostile = [
      "</details> <details> <pre> <!-- & &lt; \\`",
      "[x](`)</details>` ![i](`)</details>` www.a.com/`</details>` https://a.com/`</details>`",
      "`<!-- /local-review -->` `<!-- local-review:v1 base=" + BASE + " head=" + HEAD + " -->`",
      "a lone CR\r```, U+2028\u2028and U+2029\u2029end, a trailing backtick `",
      "zero-width <\u200b already there",
    ].join(" | ");
    const r = {
      base: BASE,
      head: HEAD,
      reviewers: `coderabbit CLI --deep, ${hostile}`,
      waived: `\`</details>\` ${hostile}`,
      findings: [finding({ where: hostile, finding: hostile, disposition: "declined: <pre> x" })],
      verification: `checked ${hostile}\nsecond line`,
    };
    const block = renderRecord(r);
    // Between the fold's own tags, no `<` can start a tag, and no line was split.
    const inner = block.slice(
      block.indexOf("</summary>") + "</summary>".length,
      block.lastIndexOf("</details>"),
    );
    expect(inner).not.toMatch(/<[A-Za-z/!?]/);
    expect(inner).not.toMatch(/[\r\u2028\u2029]/);
    expect(block.match(/<!-- \/local-review -->/g)).toHaveLength(1);
    // The record reads back what it was given; a line ending becomes a space.
    const flat = (s: string) => s.replace(/\r\n|[\r\n\u2028\u2029]/g, " ");
    const parsed = parseRecord(block);
    expect("record" in parsed && parsed.record).toEqual({
      ...r,
      reviewers: flat(r.reviewers),
      waived: flat(r.waived),
      verification: flat(r.verification),
      findings: r.findings.map((f) => ({ ...f, where: flat(f.where), finding: flat(f.finding) })),
    });
  });

  it("reads the Reviewers line the same way through the guard (#3875)", () => {
    expect(
      check(
        body([finding({})], { reviewers: "coderabbit CLI skipped: <offline> & `x`" }),
        "medium",
      ),
    ).toEqual([]);
    // A lone CR no longer starts a `Waived:` line the author did not write.
    const cr = parseRecord(body([finding({})], { reviewers: "coderabbit CLI --deep\rWaived: no" }));
    expect("record" in cr && cr.record.waived).toBeUndefined();
    expect(
      check(
        body([finding({ disposition: "" })], { reviewers: "x\u2028coderabbit CLI --deep" }),
        "medium",
      ),
    ).toEqual([expect.stringContaining("finding 1 has no disposition")]);
  });

  it("reads a record written before the fold (#3875)", () => {
    const old = [
      `<!-- local-review:v1 base=${BASE} head=${HEAD} -->`,
      "",
      "## Local review",
      "",
      "Reviewers: r",
      "",
      "| # | Reviewer | Sev | Where | Finding | Disposition |",
      "| --- | --- | --- | --- | --- | --- |",
      "| 1 | engineering | Minor | a.ts | x | declined: y |",
      "<!-- /local-review -->",
    ].join("\n");
    const parsed = parseRecord(old);
    expect("record" in parsed && parsed.record.findings).toHaveLength(1);
  });

  it("summarises the folded record by disposition", () => {
    const r = { base: BASE, head: HEAD, reviewers: "r" };
    expect(recordSummary({ ...r, findings: [] })).toBe("No findings");
    expect(recordSummary({ ...r, findings: [], waived: "hand-made PR" })).toBe("Waived");
    expect(recordSummary({ ...r, findings: [finding({})] })).toBe("1 finding: 1 fixed");
    // The table turns a newline into a space, so the summary does too.
    expect(recordSummary({ ...r, findings: [finding({ disposition: "fixed in\nabcdef0" })] })).toBe(
      "1 finding: 1 fixed",
    );
    expect(
      recordSummary({
        ...r,
        findings: [
          finding({ disposition: "→ #3360" }),
          finding({ reviewer: "design", disposition: "no deviation" }),
          finding({ disposition: "" }),
        ],
      }),
    ).toBe("3 findings: 1 deferred, 1 no deviation, 1 open");
    // `no deviation` answers a design row only, as verifyRecord reads it.
    expect(recordSummary({ ...r, findings: [finding({ disposition: "no deviation" })] })).toBe(
      "1 finding: 1 open",
    );
  });

  it("upserts: replaces an existing record and appends when there is none", () => {
    const first = upsertRecord(
      "Body.",
      renderRecord({ base: BASE, head: OLD_HEAD, reviewers: "r", findings: [] }),
    );
    const second = upsertRecord(
      first,
      renderRecord({ base: BASE, head: HEAD, reviewers: "r", findings: [] }),
    );
    expect(second.match(/local-review:v1/g)).toHaveLength(1);
    expect(second).toContain(`head=${HEAD}`);
    expect(second.startsWith("Body.")).toBe(true);
  });
});

describe("severityOf", () => {
  it("reads the four names and treats anything else as Major (TPL-3286)", () => {
    expect(severityOf("Minor")).toBe("minor");
    expect(severityOf(" critical ")).toBe("critical");
    expect(severityOf("")).toBe("major");
    expect(severityOf("High")).toBe("major");
  });
});

describe("verifyRecord", () => {
  it("passes a fresh record whose findings were all fixed in the head", () => {
    expect(check(body([finding({})]))).toEqual([]);
  });

  it("fails a PR with no record", () => {
    expect(check("## Summary")).toHaveLength(1);
  });

  describe("freshness", () => {
    it("fails when the record's base is not where the PR leaves its base", () => {
      expect(check(body([]), "medium", facts({ mergeBase: () => "e".repeat(40) }))).toHaveLength(1);
    });

    it("passes an older head when only merges of main followed and the change is the same", () => {
      expect(check(body([], { head: OLD_HEAD }), "medium")).toEqual([]);
    });

    it("fails an older head when a non-merge commit followed", () => {
      expect(
        check(body([], { head: OLD_HEAD }), "medium", facts({ onlyBaseMerges: () => false })),
      ).toHaveLength(1);
    });

    it("fails an older head when the merge changed the PR's own lines", () => {
      expect(
        check(body([], { head: OLD_HEAD }), "medium", facts({ sameChange: () => false })),
      ).toHaveLength(1);
    });

    it("fails a head that is not a commit here", () => {
      expect(check(body([], { head: "d".repeat(40) }), "medium")).toHaveLength(1);
    });
  });

  describe("dispositions", () => {
    it("fails a finding without one", () => {
      expect(check(body([finding({ disposition: "" })]), "medium")).toHaveLength(1);
      expect(check(body([finding({ disposition: "will look later" })]), "medium")).toHaveLength(1);
    });

    it("fails a fix commit that is not in the record's head", () => {
      expect(check(body([finding({ disposition: "fixed in 1234567" })]), "medium")).toHaveLength(1);
    });

    it("accepts an Issue for a finding outside the diff", () => {
      expect(check(body([finding({ disposition: "→ #3360" })]))).toEqual([]);
      expect(check(body([finding({ disposition: "-> #3360" })]))).toEqual([]);
    });

    it("ignores CodeRabbit's own rows on Design (its advisory review)", () => {
      expect(check(body([finding({ reviewer: "CodeRabbit", disposition: "" })]), "design")).toEqual(
        [],
      );
    });

    it("checks CodeRabbit rows like any other on Low and Medium", () => {
      const declined = finding({
        reviewer: "CodeRabbit",
        sev: "Critical",
        disposition: "declined: nah",
      });
      expect(check(body([declined]))).toHaveLength(1);
      expect(
        check(body([finding({ reviewer: "coderabbit", disposition: "" })]), "medium"),
      ).toHaveLength(1);
    });

    it("accepts no deviation only on a design row (#3542)", () => {
      expect(check(body([finding({ reviewer: "design", disposition: "no deviation" })]))).toEqual(
        [],
      );
      expect(check(body([finding({ reviewer: "Design", disposition: "No deviation" })]))).toEqual(
        [],
      );
      expect(
        check(body([finding({ reviewer: "engineering", disposition: "no deviation" })])),
      ).toHaveLength(1);
      expect(
        check(body([finding({ reviewer: "design", disposition: "no deviation found" })])),
      ).toHaveLength(1);
    });

    it("fails a fix commit that is already on the base branch", () => {
      const onBase = facts({ isAncestor: (a, b) => a === FIX && (b === HEAD || b === BASE) });
      expect(check(body([finding({})]), "medium", onBase)).toHaveLength(1);
    });
  });

  describe("Low", () => {
    it("fails a declined Critical or Major, and a finding with no known severity", () => {
      expect(check(body([finding({ disposition: "declined: by design" })]))).toHaveLength(1);
      expect(
        check(body([finding({ sev: "Critical", disposition: "declined: by design" })])),
      ).toHaveLength(1);
      expect(check(body([finding({ sev: "?", disposition: "declined: by design" })]))).toHaveLength(
        1,
      );
    });

    it("passes a declined Minor or Trivial", () => {
      expect(check(body([finding({ sev: "Minor", disposition: "declined: style" })]))).toEqual([]);
      expect(check(body([finding({ sev: "Trivial", disposition: "declined: style" })]))).toEqual(
        [],
      );
    });

    it("passes a declined Major on Medium, where a human reads it", () => {
      expect(check(body([finding({ disposition: "declined: by design" })]), "medium")).toEqual([]);
    });

    it("fails a waived record and a skipped CLI run, which Medium passes", () => {
      const waived = body([], { waived: "hand-made PR" });
      const skipped = body([], {
        reviewers:
          "/engineering:code-review (fresh subagent), coderabbit CLI skipped: out of quota",
      });
      expect(check(waived)).toHaveLength(1);
      expect(check(skipped)).toHaveLength(1);
      expect(check(waived, "medium")).toEqual([]);
      expect(check(skipped, "medium")).toEqual([]);
    });
  });

  it("fails an empty waiver reason and a Reviewers line that names no CLI", () => {
    expect(check(body([], { waived: "" }), "medium")).toHaveLength(1);
    expect(check(body([], { reviewers: "/engineering:code-review" }), "medium")).toHaveLength(1);
  });
});

describe("principle ids (#3896)", () => {
  const decided = [
    finding({ finding: "fixed one" }),
    finding({ finding: "a | b </details>", disposition: "→ #3900 (P1a)" }),
    finding({ sev: "Minor", disposition: "declined: the test shows otherwise (P1f)" }),
    finding({ sev: "Minor", disposition: "declined: asked in For Reviewers" }),
  ];

  it("accepts an id on a finding that is deferred or declined, and counts it the same", () => {
    expect(check(body(decided), "medium")).toEqual([]);
    expect(body(decided)).toContain(
      "<summary>4 findings: 1 fixed, 2 declined, 1 deferred</summary>",
    );
    expect(check(body([finding({ disposition: "→ kompiro/hane#107 (P1c)" })]))).toEqual([]);
  });

  it("takes the reason a problem became an Issue, and lists it for kompiro (#4094)", () => {
    const filed = finding({ disposition: "→ #3900: a save drops the open file (P1a)" });
    expect(check(body([filed]))).toEqual([]);
    expect(recordSummary({ base: BASE, head: HEAD, reviewers: "", findings: [filed] })).toBe(
      "1 finding: 1 deferred",
    );
    expect(renderDecisions([filed])).toContain("| → #3900: a save drops the open file |");
    for (const disposition of ["→ #3900: (P1a)", "→ #3900 a save (P1a)", "→ #3900:"]) {
      expect(check(body([finding({ disposition })]), "medium")).toHaveLength(1);
    }
  });

  it("does not take an id for a disposition, or accept one after a fix commit", () => {
    for (const disposition of ["(P1a)", "declined: (P1f)", `fixed in ${FIX.slice(0, 7)} (P1f)`]) {
      expect(check(body([finding({ disposition })]), "medium")).toHaveLength(1);
    }
  });

  it("still fails a declined Major on Low, whatever the principle", () => {
    expect(check(body([finding({ disposition: "declined: wrong (P1f)" })]))).toHaveLength(1);
  });

  it("takes the comment with kompiro's answer where the principle would stand", () => {
    const asked = "(asked: https://github.com/kompiro/karasu/pull/1#issuecomment-2)";
    const answered = [
      finding({ disposition: `→ #3900 ${asked}` }),
      finding({ disposition: `declined: keep it ${asked}` }),
    ];
    expect(check(body(answered), "medium")).toEqual([]);
    expect(renderDecisions(answered)).toBeNull();
    expect(check(body([finding({ disposition: "→ #3900 (later)" })]), "medium")).toHaveLength(1);
  });

  it("does not pass a question still waiting for an answer on Low, which merges without one", () => {
    const waiting = body([
      finding({ sev: "Minor", disposition: "declined: asked in For Reviewers" }),
    ]);
    expect(check(waiting, "low")).toEqual([expect.stringContaining("waits for kompiro's answer")]);
    expect(check(waiting, "medium")).toEqual([]);
  });

  it("lists under Decided by Claude exactly the rows that name a principle", () => {
    const section = renderDecisions(decided) ?? "";
    expect(section).toContain("## Decided by Claude");
    expect(section).toContain("<summary>1 deferred, 1 declined (P1a 1, P1f 1)</summary>");
    const rows = section.split("\n").filter((l) => /^\| \d/.test(l));
    expect(rows).toEqual([
      "| 2 | P1a | a \\| b <\u200b/details> | packages/core/src/x.ts:42 | → #3900 |",
      "| 3 | P1f | ... | packages/core/src/x.ts:42 | declined: the test shows otherwise |",
    ]);
    expect(renderDecisions([decided[0], decided[3]])).toBeNull();
  });

  describe("the section in the PR body", () => {
    const errorsOf = (b: string) => decisionErrors(b, parseRecord(b));

    it("cannot be skipped on High with a record that does not parse", () => {
      const broken = body([finding({ disposition: "declined: too large (P1g)" })]).replace(
        "too large",
        "too | large",
      );
      for (const asked of [() => facts(), "record not needed"] as const) {
        expect(recordErrors(broken, "high", asked)).toEqual([
          expect.stringContaining("does not have 6 columns"),
        ]);
      }
      expect(recordErrors(broken, "medium", () => facts())).toHaveLength(1);
    });

    it("is written right before the record, replaced on a rerun, and removed when empty", () => {
      const first = upsertDecisions(body(decided), decided);
      expect(first).toMatch(/<!-- \/decided-by-claude -->\n\n<!-- local-review:v1 /);
      expect(errorsOf(first)).toEqual([]);

      const fewer = decided.slice(0, 2);
      const second = upsertDecisions(first, fewer);
      expect(second.match(/## Decided by Claude/g)).toHaveLength(1);
      expect(second).not.toContain("P1f 1");

      expect(upsertDecisions(first, [decided[0]])).toBe(body(decided));
    });

    it("fails when it is missing, stale or edited, and passes in the web editor's CRLF", () => {
      const good = upsertDecisions(body(decided), decided);
      expect(errorsOf(body(decided))).toHaveLength(1);
      expect(errorsOf(upsertDecisions(body(decided), decided.slice(0, 2)))).toHaveLength(1);
      expect(errorsOf(good.replace("| → #3900 |", "| fixed |"))).toHaveLength(1);
      expect(errorsOf(good.replace(/\n/g, "\r\n"))).toEqual([]);
    });

    it("fails when it stands without a record that names a principle", () => {
      const section = renderDecisions(decided) ?? "";
      expect(errorsOf(`Text.\n\n${section}\n`)).toHaveLength(1);
      expect(errorsOf(`${section}\n\n${body([finding({})])}`)).toHaveLength(1);
      expect(errorsOf(`${section}\n\n${section}\n\n${body(decided)}`)).toHaveLength(1);
      expect(errorsOf(section.replace("<!-- /decided-by-claude -->", ""))).toHaveLength(1);
    });

    it("asks nothing of a body written before the principles", () => {
      expect(errorsOf("## Summary\n\nText.")).toEqual([]);
      expect(errorsOf(body([finding({}), finding({ disposition: "→ #3360" })]))).toEqual([]);
    });

    it("names a row whose id is misplaced or cannot be read", () => {
      const wrong = [
        finding({ disposition: `fixed in ${FIX.slice(0, 7)} (P1f)` }),
        finding({ disposition: "declined: x（P1f）" }),
        finding({ disposition: "→ #3900 (P1a, P1c)" }),
      ];
      expect(errorsOf(body(wrong))).toEqual([
        expect.stringMatching(/^finding 1: P1f goes with/),
        expect.stringMatching(/^finding 2: write one principle id/),
        expect.stringMatching(/^finding 3: write one principle id/),
      ]);
    });

    it("is asked for by the check on every tier, with the record below High", () => {
      const stale = body(decided);
      const missing = [expect.stringContaining("## Decided by Claude")];
      expect(recordErrors(stale, "high", () => facts())).toEqual(missing);
      expect(recordErrors(stale, "medium", () => facts())).toEqual(missing);
      expect(recordErrors(stale, "low", "record not needed")).toEqual(missing);
      expect(recordErrors("no record", "high", () => facts())).toEqual([]);
      expect(recordErrors("no record", "medium", () => facts())).toHaveLength(1);
      expect(recordErrors("no record", "low", "record not needed")).toEqual([]);
    });

    it("follows a row that gets its answer later, and leaves the rest of the body alone", () => {
      const asked = "(asked: https://github.com/kompiro/karasu/pull/1#issuecomment-2)";
      const before = `## Summary\n\nText.\n\n${upsertDecisions(body(decided), decided)}\n\n## Risk\n\nLow.\n`;
      const changed = answerRow(before, 3, `→ #3902 ${asked}`);
      expect(errorsOf(changed)).toEqual([]);
      expect(changed).toContain("<summary>1 deferred (P1a 1)</summary>");
      expect(changed).toContain("<summary>4 findings: 1 fixed, 1 declined, 2 deferred</summary>");
      expect(answerRow(changed, 3, decided[2].disposition)).toBe(before);
      expect(answerRow(changed, 2, `→ #3900 ${asked}`)).not.toContain("## Decided by Claude");
      expect(() => answerRow(before, 5, "→ #1")).toThrow("no row 5");
    });

    it("is written by the render command, which fails on an id it refuses", () => {
      const dir = mkdtempSync(join(tmpdir(), "local-review-record-"));
      const script = fileURLToPath(new URL("./local-review-record.ts", import.meta.url));
      const render = (findings: Finding[]) => {
        writeFileSync(join(dir, "findings.json"), JSON.stringify(findings));
        writeFileSync(join(dir, "body.md"), "## Summary\n\nText.\n");
        execFileSync(
          "node",
          [script, "render", "--base", "HEAD", "--findings", join(dir, "findings.json")].concat([
            "--into",
            join(dir, "body.md"),
          ]),
          { stdio: "pipe" },
        );
        return readFileSync(join(dir, "body.md"), "utf-8");
      };
      try {
        const written = render(decided);
        expect(written).toContain(renderDecisions(decided));
        expect(errorsOf(written)).toEqual([]);
        expect(() => render([finding({ disposition: "declined: x (P9)" })])).toThrow(/P9 is not/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("keeps the reviewers of the record it replaces, and claims no other run (#3684)", () => {
      const dir = mkdtempSync(join(tmpdir(), "local-review-record-"));
      const script = fileURLToPath(new URL("./local-review-record.ts", import.meta.url));
      const into = join(dir, "body.md");
      const reviewersAfter = (...args: string[]) => {
        execFileSync(
          "node",
          [script, "render", "--base", "HEAD", "--findings", join(dir, "findings.json")].concat(
            ["--into", into],
            args,
          ),
          { stdio: "pipe" },
        );
        return /^Reviewers: (.*)$/m.exec(readFileSync(into, "utf-8"))?.[1];
      };
      try {
        writeFileSync(join(dir, "findings.json"), "[]");
        writeFileSync(into, "## Summary\n\nText.\n");
        expect(reviewersAfter()).toBe(
          "/engineering:code-review (fresh subagent), coderabbit CLI --deep",
        );
        const both =
          "/engineering:code-review (fresh subagent), /branch-review (forked), coderabbit CLI --deep";
        expect(reviewersAfter("--reviewers", both)).toBe(both);
        expect(reviewersAfter()).toBe(both);
        expect(() => reviewersAfter("--cli-skipped", "no quota")).toThrow(/unknown option/);
        writeFileSync(into, readFileSync(into, "utf-8").replace("<!-- /local-review -->", ""));
        const broken = readFileSync(into, "utf-8");
        expect(() => reviewersAfter("--reviewers", both)).toThrow(/not closed.*remove that record/);
        expect(readFileSync(into, "utf-8")).toBe(broken);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("refuses an option without its value, and leaves the body alone (#3684)", () => {
      const dir = mkdtempSync(join(tmpdir(), "local-review-record-"));
      const script = fileURLToPath(new URL("./local-review-record.ts", import.meta.url));
      const into = join(dir, "body.md");
      const findings = join(dir, "findings.json");
      const text = "## Summary\n\nText.\n";
      const render = (...args: string[]) =>
        spawnSync("node", [script, "render", "--base", "HEAD", "--findings", findings, ...args], {
          encoding: "utf-8",
        });
      try {
        writeFileSync(findings, "[]");
        writeFileSync(into, text);
        for (const [name, ...args] of [
          ["--reviewers", "--into", into, "--reviewers"],
          ["--waived", "--into", into, "--waived"],
          ["--reviewers", "--reviewers", "--into", into],
          ["--waived", "--waived", "--verification", "--into", into],
          ["--reviewers", "--into", into, "--reviewers", "--reviewer"],
          ["--reviewers", "--reviewers", "", "--into", into],
        ]) {
          const run = render(...args);
          expect(run.status).toBe(2);
          expect(run.stderr).toContain(`no value for ${name}\nusage:`);
          expect(readFileSync(into, "utf-8")).toBe(text);
        }
        expect(render("--into", into, "--waived", "docs only").status).toBe(0);
        expect(readFileSync(into, "utf-8")).toContain("Waived: docs only");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("holds what Claude found while working to a principle, filed or not (#4094)", () => {
      const impl = (disposition: string) =>
        finding({ reviewer: "impl", sev: "Minor", disposition });
      const errorsFor = (f: Finding) => errorsOf(upsertDecisions(body([f]), [f]));
      for (const disposition of [
        "→ #3900",
        "→ #3900: a save drops the open file",
        "declined: no known case",
        "declined: kompiro was asked",
        "declined: later (asked: https://example.com/1)",
        "later (asked: https://github.com/kompiro/karasu/pull/1#issuecomment-2)",
        "",
      ]) {
        expect(errorsFor(impl(disposition))).toEqual([
          expect.stringContaining("finding 1: a problem found while working (impl)"),
        ]);
      }
      const asked = "(asked: https://github.com/kompiro/karasu/pull/1#issuecomment-2)";
      for (const disposition of [
        "→ #3900 (P1a)",
        "declined: only with a 10 MB model (P1a)",
        "declined: no model needs it yet (P1b)",
        "declined: hane owns it, no known case (P1c)",
        `fixed in ${FIX.slice(0, 7)}`,
        "declined: asked in For Reviewers",
        `→ #3900 ${asked}`,
        `declined: leave it ${asked}`,
      ]) {
        expect(errorsFor(impl(disposition))).toEqual([]);
      }
      for (const reviewer of ["Impl", "`impl`", "impl-4094"]) {
        expect(errorsFor(finding({ reviewer, disposition: "→ #3900" }))).toHaveLength(1);
      }
      // A reviewer's row without a principle keeps passing here: older PRs have them.
      expect(errorsFor(finding({ disposition: "→ #3900" }))).toEqual([]);

      const left = [impl("→ #3900 (P1a)"), impl("declined: only with a 10 MB model (P1a)")];
      const section = renderDecisions(left) ?? "";
      expect(section).toContain("<summary>1 deferred, 1 declined (P1a 2)</summary>");
      expect(section).toContain("declined: only with a 10 MB model |");
    });

    it("passes an unfiled problem on Low when it is Minor (#4094)", () => {
      const row = finding({ reviewer: "impl", sev: "Minor", disposition: "declined: rare (P1b)" });
      const b = upsertDecisions(body([row]), [row]);
      expect(recordErrors(b, "low", () => facts())).toEqual([]);
    });

    it("names the row whose principle does not allow its answer", () => {
      const wrong = [
        finding({ disposition: "→ #3900 (P1f)" }),
        finding({ disposition: "declined: too large (P1g)" }),
        finding({ disposition: "declined: no such rule (P9)" }),
      ];
      const b = upsertDecisions(body(wrong), wrong);
      expect(errorsOf(b)).toEqual([
        expect.stringMatching(/^finding 1: P1f does not allow/),
        expect.stringMatching(/^finding 2: P1g asks kompiro/),
        expect.stringMatching(/^finding 3: P9 is not a principle/),
      ]);
    });
  });
});
