import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseFile } from "./source-ast.js";

// The scans that use `parseFile` fail on a file that does not parse, so a
// valid file it cannot read would be a false red across all of them.

const work = mkdtempSync(join(tmpdir(), "karasu-source-ast-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const write = (name: string, text: string) => {
  writeFileSync(join(work, name), text);
  return join(work, name);
};

describe("parseFile", () => {
  it("reads what TypeScript and Node accept: decorators, accessor fields, a CommonJS top-level return", () => {
    expect(() =>
      parseFile(
        write(
          "deco.ts",
          "function d(t: unknown, c: unknown) {}\nexport class A {\n  @d accessor x = 1;\n  @d m() {}\n}\n",
        ),
      ),
    ).not.toThrow();
    expect(() =>
      parseFile(write("ret.cjs", "if (process.env.X) return;\nmodule.exports = 1;\n")),
    ).not.toThrow();
  });

  it("throws with the path on a file that does not parse", () => {
    expect(() => parseFile(write("bad.ts", "const = ;\n"))).toThrow(/bad\.ts does not parse/);
  });
});
