import { describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import { closestPaths, findDeclaredNode } from "./declared-node.js";

const at = (...paths: string[][]) => paths.map((path) => ({ path }));

describe("closestPaths", () => {
  it("prefers the longest common tail, over the first of the id", () => {
    expect(closestPaths(["Admin", "Api"], at(["Shop", "Api"], ["Admin", "Api"]))).toEqual(
      at(["Admin", "Api"]),
    );
  });

  it("prefers the path with no extra parent when the tails are equal", () => {
    expect(closestPaths(["Api"], at(["Shop", "Api"], ["Api"]))).toEqual(at(["Api"]));
  });

  it("keeps every candidate it cannot tell apart, in order", () => {
    const tied = at(["Shop", "Api"], ["Admin", "Api"]);
    expect(closestPaths(["Api"], tied)).toEqual(tied);
  });

  it("matches a path another file placed under a new parent", () => {
    expect(closestPaths(["Shop", "Billing"], at(["Billing"]))).toEqual(at(["Billing"]));
  });

  it("returns nothing when no candidate ends in the id", () => {
    expect(closestPaths(["Shop", "Api"], at(["Shop"], ["Api", "Shop"]))).toEqual([]);
  });

  it("does not depend on the order of the candidates", () => {
    const [a, b, c] = at(["X", "Shop", "Api"], ["Shop", "Api"], ["Api"]);
    for (const order of [
      [a, b, c],
      [c, b, a],
      [b, c, a],
    ]) {
      expect(closestPaths(["Shop", "Api"], order)).toEqual([b]);
    }
  });
});

describe("findDeclaredNode", () => {
  const file = Parser.parse(`system Shop { service T { label "service" } }
organization Shop { team T { label "team" } }
`).value;

  it("reads the path in the tree it names", () => {
    const segments = ["Shop", "T"];
    expect(findDeclaredNode(file, { tree: "model", segments })?.label).toBe("service");
    expect(findDeclaredNode(file, { tree: "org", segments })?.label).toBe("team");
  });
});
