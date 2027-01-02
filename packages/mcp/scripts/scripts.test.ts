import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assembleSkill, fragmentNames, includedFragments } from "./assemble-skill.ts";
import { GENERATED, SKILL_FILE, skillModule, skillText } from "./gen-skill.ts";
import { stageView } from "./stage-view.ts";

describe("MCP build scripts", () => {
  it("SKILL.md and skill.gen.ts are the frame and the fragments as they are now (run gen:skill)", () => {
    expect(readFileSync(SKILL_FILE, "utf8")).toBe(skillText());
    expect(readFileSync(GENERATED, "utf8")).toBe(skillModule());
  });

  // The sandbox skill shares them (#4569). Its own test is in packages/sandbox-skill.
  it("the hosted skill includes every fragment once", () => {
    const frame = readFileSync(join(SKILL_FILE, "../frame.md"), "utf8");
    expect(includedFragments(frame).sort()).toEqual(fragmentNames());
  });

  it("fails on an include that is not a line of its own, or names no fragment", () => {
    const dir = mkdtempSync(join(tmpdir(), "karasu-mcp-frame-"));
    const assemble = (frame: string) => {
      writeFileSync(join(dir, "frame.md"), frame);
      return assembleSkill(join(dir, "frame.md"));
    };
    expect(() => assemble("see <!-- include: scout -->\n")).toThrow(/not read/);
    expect(() => assemble("<!-- include: nothing -->\n")).toThrow(/nothing\.md/);
  });

  it("stages the page unchanged, with a hash that follows its content", () => {
    const dir = mkdtempSync(join(tmpdir(), "karasu-mcp-view-"));
    const built = join(dir, "built.html");
    const stage = (html: string) => {
      writeFileSync(built, html);
      const hash = stageView(built, join(dir, "out"));
      expect(readFileSync(join(dir, "out/view.html"), "utf8")).toBe(html);
      // Read as text into an address: a newline would break it.
      expect(readFileSync(join(dir, "out/view-hash.txt"), "utf8")).toBe(hash);
      expect(hash).toMatch(/^[0-9a-f]{12}$/);
      return hash;
    };
    const first = stage("<p>1</p>");
    expect(stage("<p>2</p>")).not.toBe(first);
    expect(stage("<p>1</p>")).toBe(first);
  });
});
