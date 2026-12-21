import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { trackedFiles } from "./source-ast.js";
import { describeWidened, widenedReads } from "./typeof-table-widening.js";

// A contract read off a table with `typeof` is empty when the table's
// declaration fixes its type (TPL-3589): `(typeof T)[number]["kind"]` is then
// the annotation's `kind`, whatever T lists. This resolves every `typeof` a
// contract can be built on to its declaration, through imports and
// re-exports, and fails on a declaration with a type annotation, a cast, or
// `let` / `var`. A contract read is: indexed (`(typeof T)[n]`), `keyof typeof
// T`, a type argument of a type-level assertion helper (a type alias whose
// body is a conditional type, such as the repo's `Equal` and `IsUnion`, in the
// file or imported) or of vitest's `expectTypeOf` / `assertType`, or an alias
// `type R = typeof T` read one of those ways. A type argument of a utility
// type (`Partial`, `Pick`, `ReturnType`, `Record`) reshapes the value's type
// rather than comparing it, so it does not count.
// `typeof-table-widening.ts` says how each read is resolved. An import the
// scan cannot follow fails the test when a `typeof` needs it; a generic type
// imported from such a module is read as "not an assertion helper" instead.
// The failure line names both fixes: a named element type, or the table's
// literals kept and checked with `satisfies` / `as const satisfies`.
//
// What it does not see, and why TPL-3589's first item stays unmarked:
// - a table annotated as `Record<Union, X>` whose keys the annotation itself
//   checks, with no `typeof` read. That is not empty, but the item asks for
//   `satisfies` there too, so a new one is not caught;
// - a type taken by inference instead of `typeof` (`check(TABLE)` with a
//   generic parameter); an assertion helper that is not a conditional type
//   alias (an interface, a generic function); and `typeof value.member` on a
//   value that is not a module namespace;
// - a table built by a factory whose return type is annotated
//   (`const T = defineRows([...])` with `defineRows(): Row[]`): the scan reads
//   the call as keeping its literals;
// - an entry widened inside the table (`kind: "x" as Kind`), which is the
//   second item's concern.

const work = mkdtempSync(join(tmpdir(), "karasu-typeof-table-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

let probeCount = 0;
/** Write `files` into a fresh folder and return their absolute paths. */
function probe(files: Record<string, string>): string[] {
  const dir = join(work, `p${probeCount++}`);
  mkdirSync(dir, { recursive: true });
  return Object.entries(files).map(([name, text]) => {
    writeFileSync(join(dir, name), text);
    return join(dir, name);
  });
}

const flagged = (paths: string[]) =>
  widenedReads(paths).widened.map((w) => `${w.name} (${w.reason})`);

const TABLE = `export interface Row { kind: "a" | "b" }
export const ROWS: readonly Row[] = [{ kind: "a" }];
`;

describe("no contract reads a table whose type its declaration fixes (TPL-3589)", () => {
  it("flags each way a contract can read an annotated, cast or let table", () => {
    const [main] = probe({
      "main.ts": `
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
interface Row { kind: "a" | "b" }
const ANNOTATED: readonly Row[] = [{ kind: "a" }];
type A1 = (typeof ANNOTATED)[number]["kind"];
const RECORD: Record<string, Row> = { x: { kind: "a" } };
type A2 = keyof typeof RECORD;
const CAST = [{ kind: "a" }] as readonly Row[];
type A3 = (typeof CAST)[number];
let LET = [{ kind: "a" }];
type A4 = (typeof LET)[number];
type Rows = typeof ANNOTATED;
type A5 = Rows[number];
const _c: Equal<typeof ANNOTATED, readonly Row[]> = true;
const ALIAS = ANNOTATED;
type A6 = (typeof ALIAS)[number];
const ANGLE = <readonly Row[]>[{ kind: "a" }];
type A7 = (typeof ANGLE)[number];
`,
    });
    expect(flagged([main])).toEqual([
      "ANNOTATED (a type annotation fixes its type)",
      "RECORD (a type annotation fixes its type)",
      "CAST (a cast (`as`) fixes its type)",
      "LET (`let` widens its literals)",
      "ANNOTATED (a type annotation fixes its type)",
      "ANNOTATED (a type annotation fixes its type)",
      "ALIAS (a type annotation fixes its type)",
      "ANGLE (a cast (`<T>`) fixes its type)",
    ]);
  });

  it("counts a type argument of an assertion helper, imported or vitest's, but not of a utility type", () => {
    const paths = probe({
      "helpers.ts": `export type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;\n`,
      "main.ts": `
import { expectTypeOf } from "vitest";
import type { Same } from "./helpers.js";
interface Row { kind: "a" | "b" }
const ROWS: readonly Row[] = [];
const _s: Same<typeof ROWS, readonly Row[]> = true;
expectTypeOf<typeof ROWS>().toEqualTypeOf<readonly Row[]>();
expectTypeOf(1).toEqualTypeOf<typeof ROWS>();
type NotAContract = Partial<typeof ROWS>;
`,
    });
    expect(widenedReads([paths[1]]).widened.map((w) => w.at.replace(/.*:/, ""))).toEqual([
      "6",
      "7",
      "8",
    ]);
  });

  it("follows the table into the file that declares it", () => {
    const paths = probe({
      "table.ts": TABLE,
      "barrel.ts": `export { ROWS as RENAMED } from "./table.js";\nexport * from "./table.js";\n`,
      "main.ts": `
import { ROWS } from "./table.js";
import { RENAMED } from "./barrel.js";
import * as tables from "./table.js";
import * as barrel from "./barrel.js";
type B1 = (typeof ROWS)[number];
type B2 = (typeof RENAMED)[number];
type B3 = (typeof tables.ROWS)[number];
type B4 = (typeof import("./table.js").ROWS)[number];
type B5 = (typeof barrel.ROWS)[number];
`,
    });
    const main = paths[2];
    expect(flagged([main])).toEqual([
      "ROWS (a type annotation fixes its type)",
      "RENAMED (a type annotation fixes its type)",
      "tables.ROWS (a type annotation fixes its type)",
      "import(./table.js).ROWS (a type annotation fixes its type)",
      "barrel.ROWS (a type annotation fixes its type)",
    ]);
  });

  it("passes a table that keeps its literals, and declarations that need an annotation", () => {
    const [main] = probe({
      "main.ts": `
interface Row { kind: "a" | "b" }
const KEPT = [{ kind: "a" }] as const satisfies readonly Row[];
type C1 = (typeof KEPT)[number]["kind"];
const SATISFIED = [{ kind: "a" }] satisfies readonly Row[];
type C2 = (typeof SATISFIED)[number]["kind"];
const MARK: unique symbol = Symbol("mark");
type C3 = { [K in typeof MARK]: true }[typeof MARK];
declare const AMBIENT: readonly Row[];
type C4 = (typeof AMBIENT)[number];
const STATE: Row = { kind: "a" };
let whole: typeof STATE;
type D1 = Partial<typeof STATE>;
type D2 = Readonly<typeof STATE>;
type D3 = Pick<typeof STATE, "kind">;
const make = (): Row => STATE;
type D4 = ReturnType<typeof make>;
type D5 = Record<"x", typeof STATE>;
`,
    });
    expect(flagged([main])).toEqual([]);
  });

  it("refuses an import it cannot follow instead of passing it", () => {
    const [missing] = probe({
      "main.ts": `import { ROWS } from "./nowhere.js";\ntype D = (typeof ROWS)[number];\n`,
    });
    expect(() => widenedReads([missing])).toThrow(/cannot find the file \.\/nowhere\.js/);
    const [workspace] = probe({
      "main.ts": `import { X } from "@karasu-tools/lsp";\ntype D = (typeof X)[number];\n`,
    });
    expect(() => widenedReads([workspace])).toThrow(/workspace package this scan has no entry/);
    const [unexported] = probe({
      "table.ts": TABLE,
      "main.ts": `import { NOPE } from "./table.js";\ntype D = (typeof NOPE)[number];\n`,
    });
    expect(() => widenedReads([unexported.replace("table.ts", "main.ts")])).toThrow(
      /does not export NOPE/,
    );
  });

  it("does not fail on a generic type from a module it has no entry for, read without typeof", () => {
    // Looking for an assertion helper reads every generic type's import; one
    // the scan cannot follow is just not a helper.
    const [main] = probe({
      "table.ts": TABLE,
      "main.ts": `import type { Payload } from "@karasu-tools/app/src/protocol.js";
import type { Gone } from "./nowhere.js";
import { ROWS } from "./table.js";
type A = Payload<typeof ROWS>;
type B = Gone<typeof ROWS>;
`,
    });
    expect(flagged([main.replace("table.ts", "main.ts")])).toEqual([]);
  });

  it("says how to fix a read it flags", () => {
    const [main] = probe({
      "main.ts": `${TABLE}type K = (typeof ROWS)[number]["kind"];
`,
    });
    const [message] = widenedReads([main]).widened.map(describeWidened);
    expect(message).toMatch(/name the element type/);
    expect(message).toMatch(/as const satisfies readonly Row\[\]/);
  });

  it("finds none in the TypeScript the repo tracks", () => {
    const { extracting, widened } = widenedReads(trackedFiles(["."]));
    // The corpus holds the shape this fences: #3589's own contract reads its
    // table this way, and the scan resolved it to a declaration that keeps
    // its literals.
    const kindFixtures = extracting.filter(
      (r) =>
        r.at.startsWith("packages/core/src/parser/base-node-fields-coverage.test.ts:") &&
        r.name === "KIND_FIXTURES",
    );
    expect(kindFixtures.length).toBeGreaterThan(0);
    expect(kindFixtures.every((r) => r.verdict === "literal")).toBe(true);
    expect(widened.map(describeWidened)).toEqual([]);
  });
});
