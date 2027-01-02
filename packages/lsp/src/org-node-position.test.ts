// Two organizations can each have a team of one id (#4237): the jump from a
// preview card carries the card's path, and lands on that team's declaration.
import { describe, expect, it } from "vitest";
import { Parser } from "@karasu-tools/core";
import {
  findNodeAtPosition,
  findRangeOfDeclaredPath,
  findRangeOfNode,
} from "./position-resolver.js";

const FILE = Parser.parse(`organization A { team T { member x {} } }
organization B {
  team T {
    member x {}
  }
}
`).value;

describe("findRangeOfDeclaredPath", () => {
  it.each([
    [["A", "T"], 0],
    [["B", "T"], 2],
    [["B", "T", "x"], 3],
  ])("finds %j on line %i", (path, line) => {
    expect(findRangeOfDeclaredPath(FILE, { tree: "org", segments: path })?.start.line).toBe(line);
  });

  it("finds nothing at a path no organization has, where the id alone finds the first", () => {
    expect(findRangeOfDeclaredPath(FILE, { tree: "org", segments: ["C", "T"] })).toBeNull();
    expect(findRangeOfNode(FILE, "T")?.start.line).toBe(0);
  });
});

// The same for the logical nodes (#2935): both systems declare an `Api`.
const MODEL = Parser.parse(`system Shop {
  service Api { domain Orders {} }
}
system Admin {
  service Api { domain Orders {} }
}
service Api {}
database Db { table t {} }
`).value;

describe("findRangeOfDeclaredPath for logical nodes (#2935)", () => {
  it.each([
    [["Shop", "Api"], 1],
    [["Admin", "Api"], 4],
    [["Admin", "Api", "Orders"], 4],
    [["Api"], 6],
    [["Db", "t"], 7],
    // An import can place a top-level node under a system of the merged model.
    [["Billing", "Db"], 7],
  ])("finds %j on line %i", (segments, line) => {
    expect(findRangeOfDeclaredPath(MODEL, { tree: "model", segments })?.start.line).toBe(line);
  });

  it("finds nothing for an id the file does not declare", () => {
    expect(findRangeOfDeclaredPath(MODEL, { tree: "model", segments: ["Shop", "X"] })).toBeNull();
  });

  it("gives the node at a position its own full path", () => {
    expect(findNodeAtPosition(MODEL, { line: 4, character: 12 })).toMatchObject({
      id: "Api",
      path: { tree: "model", segments: ["Admin", "Api"] },
    });
    expect(findNodeAtPosition(FILE, { line: 3, character: 12 })?.path).toEqual({
      tree: "org",
      segments: ["B", "T", "x"],
    });
  });

  // #4357: both paths would read `Web.A`.
  it("tells the child of a top-level node from that of a system of its id, both ways", () => {
    const both = Parser.parse(`system Web {
  service A {}
}
service Web {
  domain A {}
}
`).value;
    for (const [line, segments] of [
      [1, ["Web", "A"]],
      [4, ["__unassigned__", "Web", "A"]],
    ] as const) {
      const path = { tree: "model", segments } as const;
      expect(findNodeAtPosition(both, { line, character: 10 })?.path).toEqual(path);
      expect(findRangeOfDeclaredPath(both, path)?.start.line).toBe(line);
    }
  });

  it("gives a deploy unit no path, since it is no node of either tree", () => {
    const deploy = Parser.parse(`deploy P {\n  oci api { image "x" }\n}\n`).value;
    const found = findNodeAtPosition(deploy, { line: 1, character: 8 });
    expect(found?.id).toBe("api");
    expect(found?.path).toBeUndefined();
  });
});
