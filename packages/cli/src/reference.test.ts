import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { program } from "./index.js";
import { findReferenceTopic, REFERENCE_TOPICS } from "./reference-topics.js";
import { referenceList, referenceText } from "./reference.js";

// `karasu reference` (#3015). The installed layout, and a reader that stops
// early, are checked on the tarball in `pack/serve-from-tarball.test.ts`.

const dir = mkdtempSync(join(tmpdir(), "karasu-reference-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
for (const { topic } of REFERENCE_TOPICS) writeFileSync(join(dir, `${topic}.md`), `# ${topic}\n`);

describe("karasu reference", () => {
  it("lists every topic with what it covers when none is given", async () => {
    let out = "";
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      out += String(chunk);
      return true;
    });
    try {
      await program.parseAsync(["node", "karasu", "reference"]);
    } finally {
      spy.mockRestore();
    }
    expect(out).toBe(referenceList());
    const lines = out.trimEnd().split("\n");
    expect(lines.map((line) => line.split(/\s{2,}/))).toEqual(
      REFERENCE_TOPICS.map((t) => [t.topic, t.summary]),
    );
  });

  it.each(REFERENCE_TOPICS.map((t) => t.topic))("prints %s with nothing added", (topic) => {
    expect(referenceText(topic, [dir])).toBe(`# ${topic}\n`);
  });

  it("rejects an unknown topic and lists the ones that exist", () => {
    expect(() => referenceText("nope", [dir])).toThrow(
      "unknown topic 'nope'. Available: syntax, notation-cookbook, tags-annotations, diagnostics, style",
    );
  });

  it("says where it looked and what to do when the built file is missing", () => {
    const empty = join(dir, "older-build");
    expect(() => referenceText("syntax", [empty])).toThrow(
      `the 'syntax' reference is missing from this karasu install (looked in ${join(empty, "syntax.md")}). Reinstall karasu`,
    );
  });

  it("finds a renamed topic by its old name", () => {
    const renamed = [{ topic: "new", source: "docs/new.md", summary: "", aliases: ["old"] }];
    expect(findReferenceTopic("old", renamed)?.topic).toBe("new");
    expect(findReferenceTopic("gone", renamed)).toBeUndefined();
  });
});
