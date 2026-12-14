import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRINCIPLES, hasUnreadPrinciple, principleError, splitPrinciple } from "./principles.ts";

describe("splitPrinciple", () => {
  it("takes the id off the end of a disposition", () => {
    expect(splitPrinciple("→ #3900 (P1a)")).toEqual({ answer: "→ #3900", id: "P1a" });
    expect(splitPrinciple("declined: the test shows otherwise (P1f) ")).toEqual({
      answer: "declined: the test shows otherwise",
      id: "P1f",
    });
  });

  it("finds no id in other parentheses, or in the middle of the reason", () => {
    for (const d of ["declined: out of scope (Windows)", "declined: (P1f) does not apply here"]) {
      expect(splitPrinciple(d)).toEqual({ answer: d, id: null });
    }
  });
});

describe("hasUnreadPrinciple", () => {
  it("finds an id written so that it would be passed over", () => {
    for (const d of [
      "declined: x（P1f）",
      "declined: x (P1f).",
      "→ #3900 (P1a, P1c)",
      "→ #3900 (p1a)",
      "declined: x [P1f]",
      "declined: x P1f",
      "declined: x (P1f) (outside diff)",
    ]) {
      expect(hasUnreadPrinciple(d)).toBe(true);
    }
    for (const d of [
      "→ #3900 (P1a)",
      "declined: (P1f) does not apply here",
      "declined: out of scope (Windows)",
      "→ #3900",
    ]) {
      expect(hasUnreadPrinciple(d)).toBe(false);
    }
  });

  it("reads a long run of spaces or brackets in linear time", () => {
    const start = performance.now();
    for (const run of [" ", "(P1", "[P1", "(P1)"]) {
      const long = `declined: ${run.repeat(60_000)}x`;
      splitPrinciple(long);
      hasUnreadPrinciple(long);
    }
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("principleError", () => {
  it("accepts an id for the answers it allows only", () => {
    expect(principleError("P1d", "deferred")).toBeNull();
    expect(principleError("P1d", "declined")).toMatch(/P1d does not allow/);
    expect(principleError("P1f", "declined")).toBeNull();
    expect(principleError("P1f", "deferred")).toMatch(/P1f does not allow/);
  });

  it("lets a problem this PR did not bring in go without an Issue (#4094)", () => {
    for (const id of ["P1a", "P1b", "P1c"]) {
      expect(principleError(id, "declined")).toBeNull();
      expect(principleError(id, "deferred")).toBeNull();
    }
  });

  it("refuses a principle that still asks, and an id that does not exist", () => {
    expect(principleError("P1g", "deferred")).toMatch(/asks kompiro/);
    expect(principleError("P2", "declined")).toMatch(/asks kompiro/);
    expect(principleError("P9", "declined")).toMatch(/not a principle/);
  });
});

describe("docs/process/decisions.md", () => {
  const STAGES: Record<string, string> = { 委ねる: "delegated", 聞く: "ask" };
  const rows = readFileSync(new URL("../../docs/process/decisions.md", import.meta.url), "utf-8")
    .split("\n")
    .filter((line) => /^\| P\d/.test(line))
    .map((line) => line.split("|").map((cell) => cell.trim()));

  it("lists the same principles, at the same stage, with the same answers", () => {
    const page = rows.map(([, id, stage, answers]) => ({
      id,
      stage: STAGES[stage],
      answers: [
        ...(answers.includes("Issue に回す") ? ["deferred"] : []),
        ...(answers.includes("却下") ? ["declined"] : []),
      ],
    }));
    expect(page).toEqual([...PRINCIPLES].map(([id, p]) => ({ id, ...p })));
  });
});
