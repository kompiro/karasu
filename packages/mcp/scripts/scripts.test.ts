import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GENERATED, skillModule } from "./gen-skill.ts";
import { stageView } from "./stage-view.ts";

describe("MCP build scripts", () => {
  it("skill.gen.ts is the skill as it is now (run gen:skill)", () => {
    expect(readFileSync(GENERATED, "utf8")).toBe(skillModule());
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
