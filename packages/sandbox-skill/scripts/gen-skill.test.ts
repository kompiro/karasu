import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  assembleSkill,
  fragmentNames,
  includedFragments,
} from "../../mcp/scripts/assemble-skill.ts";
import { FRAME, SKILL_FILE } from "./gen-skill.ts";

describe("the guide of the sandbox skill (#4569)", () => {
  const guide = readFileSync(SKILL_FILE, "utf8");

  it("is the frame and the fragments as they are now (run gen:skill)", () => {
    expect(guide).toBe(assembleSkill(FRAME));
  });

  it("includes every fragment that the hosted skill has", () => {
    expect(includedFragments(readFileSync(FRAME, "utf8")).sort()).toEqual(fragmentNames());
  });

  // A tool name of the hosted server would send the agent to it.
  it("names no tool of the hosted server", () => {
    expect(guide).not.toMatch(/`(show|check|subtree|guide)`|`parts`/);
  });

  it("says its name and when to use it within what Claude takes", () => {
    const [, name, description] = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(guide)!;
    expect(name).toBe("karasu-reverse-sandbox");
    expect(description.length).toBeLessThanOrEqual(1024);
  });
});
