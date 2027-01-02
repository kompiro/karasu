import { describe, it, expect } from "vitest";
import { Parser } from "@karasu-tools/core";
import { findNodeLine } from "./find-node-line.js";

const org = (...segments: string[]) => ({ tree: "org" as const, segments });

describe("findNodeLine", () => {
  it("returns 0-based line of a top-level system", () => {
    const src = `
system Web {
  service api
}
`.trimStart();
    const krsFile = Parser.parse(src).value;
    expect(findNodeLine(krsFile, "Web")).toBe(0);
  });

  it("finds nested children under a system", () => {
    const src = `system Web {
  service api
}
`;
    const krsFile = Parser.parse(src).value;
    expect(findNodeLine(krsFile, "api")).toBe(1);
  });

  it("finds top-level services declared outside a system", () => {
    const src = `service gateway
system Web {
  service api
}
`;
    const krsFile = Parser.parse(src).value;
    expect(findNodeLine(krsFile, "gateway")).toBe(0);
  });

  it("finds deploy-block nodes", () => {
    const src = `deploy Prod {
  cloud "aws" {
    function lambda
  }
}
`;
    const krsFile = Parser.parse(src).value;
    expect(findNodeLine(krsFile, "Prod")).toBe(0);
  });

  it("finds organization team members", () => {
    const src = `organization Co {
  team platform {
    team oncall
  }
}
`;
    const krsFile = Parser.parse(src).value;
    expect(findNodeLine(krsFile, "platform")).toBe(1);
    expect(findNodeLine(krsFile, "oncall")).toBe(2);
  });

  it("returns null when the id is not present", () => {
    const src = `system Web {
  service api
}
`;
    const krsFile = Parser.parse(src).value;
    expect(findNodeLine(krsFile, "missing")).toBeNull();
  });

  // #4237: the id names the first team only; the path says which one.
  it("finds the team or member at an org path", () => {
    const krsFile = Parser.parse(`organization A { team T { member x {} } }
organization B {
  team T {
    member y {}
  }
}
`).value;
    expect(findNodeLine(krsFile, "T")).toBe(0);
    expect(findNodeLine(krsFile, "T", org("B", "T"))).toBe(2);
    expect(findNodeLine(krsFile, "y", org("B", "T", "y"))).toBe(3);
    expect(findNodeLine(krsFile, "T", org("C", "T"))).toBeNull();
  });

  it("finds the node at a model path, and the import's own copy of it (#2935)", () => {
    const krsFile = Parser.parse(`system Shop { service Api {} }
system Admin {
  service Api {}
}
service Parked {
  domain Ord {}
}
`).value;
    const model = (...segments: string[]) => ({ tree: "model" as const, segments });
    expect(findNodeLine(krsFile, "Api")).toBe(0);
    expect(findNodeLine(krsFile, "Api", model("Admin", "Api"))).toBe(2);
    // An import mounts `Parked` under a system the file does not know.
    expect(findNodeLine(krsFile, "Ord", model("Shop", "Parked", "Ord"))).toBe(5);
  });
});
