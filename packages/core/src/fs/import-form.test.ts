import { describe, expect, it } from "vitest";
import { Parser } from "../parser/parser";
import { importFormOf, importTargets, namedEntryFormOf } from "./import-form";

const read = (line: string) => Parser.parse(`${line}\n`).value.nodeImports[0];

describe("importFormOf", () => {
  it.each([
    [`import "lib.krs"`, "wildcard"],
    [`import "lib/"`, "directory"],
    [`import { S } from "lib.krs"`, "named"],
    [`import { S.A.B } from "lib.krs"`, "named"],
    // The names are not read: each file of the directory comes whole.
    [`import { S } from "lib/"`, "directory"],
  ])("reads %s as %s", (line, form) => {
    expect(importFormOf(read(line))).toBe(form);
  });
});

describe("namedEntryFormOf", () => {
  it("tells a bare id from a path, entry by entry", () => {
    expect(read(`import { S, S.A } from "lib.krs"`).ids.map(namedEntryFormOf)).toEqual([
      "bare-id",
      "path",
    ]);
  });
});

describe("importTargets", () => {
  const expansions = new Map([["/p/lib", ["/p/lib/a.krs", "/p/lib/b.krs"]]]);

  it.each([
    [`import "lib.krs"`, ["/p/lib.krs"]],
    [`import { S } from "lib.krs"`, ["/p/lib.krs"]],
    [`import "lib/"`, ["/p/lib/a.krs", "/p/lib/b.krs"]],
    [`import "absent/"`, []],
  ])("%s reaches %j", (line, targets) => {
    expect(importTargets("/p/index.krs", read(line), expansions)).toEqual(targets);
  });
});
