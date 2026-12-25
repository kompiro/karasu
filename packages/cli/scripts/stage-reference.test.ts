import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { REFERENCE_TOPICS } from "../src/reference-topics.ts";
import { bundledContent, REPOSITORY_BLOB_URL, stageReference } from "./stage-reference.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const FILES = REFERENCE_TOPICS.map((t) => `${t.topic}.md`).sort();

describe("stageReference (#3015)", () => {
  it("writes every topic from its source, and drops what an earlier build left (TPL-1681)", () => {
    const out = join(mkdtempSync(join(tmpdir(), "cli-dist-")), "reference");
    mkdirSync(out);
    writeFileSync(join(out, "retired-topic.md"), "stale");
    stageReference(REPO_ROOT, out);
    expect(readdirSync(out).sort()).toEqual(FILES);
    for (const { topic, source } of REFERENCE_TOPICS) {
      const text = readFileSync(join(out, `${topic}.md`), "utf8");
      expect(text).toBe(bundledContent(source, readFileSync(join(REPO_ROOT, source), "utf8")));
      expect(text.length).toBeGreaterThan(10_000);
    }
  });

  it("keeps the previous output when a source is missing", () => {
    const out = join(mkdtempSync(join(tmpdir(), "cli-dist-")), "reference");
    stageReference(REPO_ROOT, out);
    expect(() => stageReference(mkdtempSync(join(tmpdir(), "no-docs-")), out)).toThrow(/ENOENT/);
    expect(readdirSync(out).sort()).toEqual(FILES);
  });

  it("names a topic after its source, so a link between the docs names its topic", () => {
    for (const { topic, source } of REFERENCE_TOPICS) {
      expect(basename(source)).toBe(`${topic}.md`);
    }
  });
});

describe("bundledContent() (#3103)", () => {
  const SPEC = "docs/spec/syntax.md";
  const GUIDE = "docs/guide/notation-cookbook.md";

  it("points a link to a file that is not bundled at the file on GitHub", () => {
    expect(bundledContent(SPEC, "See [TPL](../test-perspectives/TPL-1.md#x).")).toBe(
      `See [TPL](${REPOSITORY_BLOB_URL}docs/test-perspectives/TPL-1.md#x).`,
    );
    expect(bundledContent(SPEC, "[ja](syntax.ja.md)")).toBe(
      `[ja](${REPOSITORY_BLOB_URL}docs/spec/syntax.ja.md)`,
    );
  });

  it("points a link to a bundled source at its sibling copy", () => {
    expect(bundledContent(GUIDE, "[grammar](../spec/syntax.md#node)")).toBe(
      "[grammar](syntax.md#node)",
    );
  });

  it("leaves a link that already reads as its sibling copy as it is", () => {
    const text = "[a](./tags-annotations.md#x) [b](diagnostics.md)";
    expect(bundledContent(SPEC, text)).toBe(text);
  });

  it("leaves URLs, anchors, absolute paths and fenced code alone", () => {
    const text = [
      "[web](https://example.com/a.md) [mail](mailto:a@b.c) [here](#top) [root](/docs/x.md)",
      "```md",
      "[example](../adr/1.md)",
      "```",
    ].join("\n");
    expect(bundledContent(SPEC, text)).toBe(text);
  });

  it("leaves a code span that holds only a link alone", () => {
    const text = "Write `[a](../adr/1.md)` (or `![a](../adr/1.png)`).";
    expect(bundledContent(SPEC, text)).toBe(text);
  });

  it.each([
    ["code in the link text", "[`a`](../adr/1.md)"],
    ["code on both sides", "`a`[b](../adr/1.md)`c`"],
    ["a stray backtick before it", "- it`s\n- [b](../adr/1.md) `c`"],
    ["escaped backticks around it", "\\` [b](../adr/1.md) \\`"],
    ["a target on the next line", "[b](\n../adr/1.md\n)"],
  ])("rewrites a real link with %s", (_, text) => {
    expect(bundledContent(SPEC, text)).toBe(
      text.replace("../adr/1.md", `${REPOSITORY_BLOB_URL}docs/adr/1.md`),
    );
  });

  it("closes a fence only on a matching fence line", () => {
    const text = [
      "~~~md",
      "```",
      "[example](../adr/1.md)",
      "~~~",
      "````md",
      "```",
      "[example](../adr/2.md)",
      "``` not a closer",
      "````",
      "[after](../adr/3.md)",
    ].join("\n");
    expect(bundledContent(SPEC, text).split("\n")).toEqual([
      ...text.split("\n").slice(0, 9),
      `[after](${REPOSITORY_BLOB_URL}docs/adr/3.md)`,
    ]);
  });

  it("keeps a link title", () => {
    expect(bundledContent(SPEC, '[a](../adr/1.md "ADR 1")')).toBe(
      `[a](${REPOSITORY_BLOB_URL}docs/adr/1.md "ADR 1")`,
    );
  });
});
