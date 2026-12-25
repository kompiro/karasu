import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { REFERENCE_TOPICS } from "../../packages/cli/src/reference-topics.ts";
import { check } from "./cli-reference-links.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A repository with every source, `overrides` applied (null removes the file). */
function fixture(overrides: Record<string, string | null> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "cli-reference-"));
  roots.push(root);
  const files: Record<string, string | null> = {
    ...Object.fromEntries(REFERENCE_TOPICS.map((t) => [t.source, `# ${t.topic}\n`])),
    ...overrides,
  };
  for (const [path, content] of Object.entries(files)) {
    if (content === null) continue;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

describe("the docs karasu reference prints (#3015)", () => {
  it("have a source and links that resolve in this repository", () => {
    expect(check(REPO_ROOT)).toEqual([]);
  });

  it("report a source that is gone", () => {
    expect(check(fixture({ "docs/spec/style.md": null }))).toEqual([
      { kind: "missing-source", source: "docs/spec/style.md" },
    ]);
  });

  it("report a link to a file that is gone, and pass one that exists", () => {
    const root = fixture({
      "docs/spec/syntax.md": "[a](../adr/1.md) [b](../adr/2.md#x) [c](style.md) [d](#top)\n",
      "docs/adr/2.md": "",
    });
    expect(check(root)).toEqual([
      {
        kind: "dangling-link",
        source: "docs/spec/syntax.md",
        target: "https://github.com/kompiro/karasu/blob/main/docs/adr/1.md",
      },
    ]);
  });

  it("report a reference-style link that is gone, or that the build does not rewrite", () => {
    const gone = "https://github.com/kompiro/karasu/blob/main/docs/adr/1.md";
    const root = fixture({
      "docs/spec/syntax.md": `[a][a] [b][b] [c][c]\n\n[a]: ${gone}\n[b]: ../adr/2.md\n[c]: style.md\n`,
      "docs/adr/2.md": "",
    });
    expect(check(root).map((p) => p.target)).toEqual([gone, "../adr/2.md"]);
  });

  it("read no link in a footnote", () => {
    const root = fixture({ "docs/spec/syntax.md": "a[^1]\n\n[^1]: See the note.\n" });
    expect(check(root)).toEqual([]);
  });

  it("read no link inside a fenced block or a code span, and the real one beside it", () => {
    const fenced = "```md\n[a](../adr/1.md)\n```\n";
    const span = "Write `[a](../adr/1.md)` for [`b`](../adr/2.md).\n";
    const root = fixture({ "docs/spec/syntax.md": fenced + span });
    expect(check(root).map((p) => p.target)).toEqual([
      "https://github.com/kompiro/karasu/blob/main/docs/adr/2.md",
    ]);
  });

  it("report a dead link whose target is on the next line", () => {
    const root = fixture({ "docs/spec/syntax.md": "[a](\n../adr/1.md\n)\n" });
    expect(check(root).map((p) => p.target)).toEqual([
      "https://github.com/kompiro/karasu/blob/main/docs/adr/1.md",
    ]);
  });
});
