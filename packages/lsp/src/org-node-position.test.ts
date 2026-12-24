// Two organizations can each have a team of one id (#4237): the jump from a
// preview card carries the card's path, and lands on that team's declaration.
import { describe, expect, it } from "vitest";
import { Parser } from "@karasu-tools/core";
import { findRangeOfNode, findRangeOfOrgNode } from "./position-resolver.js";

const FILE = Parser.parse(`organization A { team T { member x {} } }
organization B {
  team T {
    member x {}
  }
}
`).value;

describe("findRangeOfOrgNode", () => {
  it.each([
    [["A", "T"], 0],
    [["B", "T"], 2],
    [["B", "T", "x"], 3],
  ])("finds %j on line %i", (path, line) => {
    expect(findRangeOfOrgNode(FILE, path)?.start.line).toBe(line);
  });

  it("finds nothing at a path no organization has, where the id alone finds the first", () => {
    expect(findRangeOfOrgNode(FILE, ["C", "T"])).toBeNull();
    expect(findRangeOfNode(FILE, "T")?.start.line).toBe(0);
  });
});
