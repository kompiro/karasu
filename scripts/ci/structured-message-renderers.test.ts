import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DIAGNOSTIC_IDS } from "../../packages/core/src/types/diagnostic-ids.js";
import {
  type Node,
  ROOT,
  SCRIPT_FILE,
  TEST_FILE,
  lineOf,
  literalString,
  parseFile,
  trackedFiles,
  walk,
} from "./source-ast.js";

// A `Warning` or a `Diagnostic` becomes text in one place: `renderWarning` /
// `renderDiagnostic` in `@karasu-tools/i18n` (TPL-1417). A second
// kind-to-text map is how #1417 put English and Japanese side by side in the
// Problems panel. This reads every non-test source file in the packages
// (core included: core cannot import i18n, so a map there is always a
// re-implementation) and fails on a file that names three or more of the
// values as a `case` label, an object key, a side of an `===` / `!==`
// comparison or the first element of a `[key, value]` pair, in kebab or
// camelCase. The renderers and the files below that map the values to
// something other than text are let through, each with its reason.
//
// The values come from `DIAGNOSTIC_IDS`, which is typed
// `Record<DiagnosticCode | WarningKind, …>`: the type check makes it list every
// code and kind, and nothing else.
//
// What it does not see: a map of one or two values, a value spelled some other
// way (built from parts, upper case, a different separator), an `if` chain on
// something other than `===` (`startsWith`, a regex), and a source file of a
// kind it does not read (it fails on an unknown extension rather than skip it).

/** The two renderers: the one place the values become text. */
const RENDERERS = ["packages/i18n/src/render-warning.ts", "packages/i18n/src/render-diagnostic.ts"];

/** Files that map the values to something other than user-facing text. */
const NOT_TEXT: Record<string, string> = {
  "packages/core/src/types/diagnostic-ids.ts":
    "maps each code to its stable KRS ID, an identifier printed beside the rendered message",
  "packages/core/src/types/diagnostic-severity.ts": "maps each Diagnostic code to its severity",
  "packages/core/src/resolver/model-warnings.ts":
    "turns a style value Diagnostic into the Warning of the same name; no text",
  "packages/lsp/src/single-document-context.ts":
    "records how each kind behaves in the LSP's single-document context; its `why` strings are a maintainer ledger the LSP never shows",
};

/** How many distinct values make a file a map of them. */
const THRESHOLD = 3;

/** Files the scan reads as data, not code, by extension. */
const DATA_EXTENSIONS = new Set([
  "md",
  "svg",
  "png",
  "krs",
  "css",
  "style",
  "ttf",
  "otf",
  "toml",
  "txt",
  "gitignore",
  "vscodeignore",
]);

const camel = (value: string) => value.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

const CODES = Object.keys(DIAGNOSTIC_IDS);
const VALUES = new Map<string, string>();
for (const code of CODES) {
  VALUES.set(code, code);
  VALUES.set(camel(code), code);
}

/** The values a file names in a position that maps them, with a line each. */
function valuesIn(file: string): Map<string, number> {
  const found = new Map<string, number>();
  const note = (node: unknown, at: Node) => {
    // An identifier `kind` is a variable, not the value "kind".
    if ((node as Node | undefined)?.type === "Identifier") return;
    const value = literalString(node);
    const code = value === undefined ? undefined : VALUES.get(value);
    if (code !== undefined && !found.has(code)) found.set(code, lineOf(at));
  };
  const noteKey = (key: Node, computed: boolean, at: Node) => {
    if (!computed && key.type === "Identifier") {
      const code = VALUES.get(key.name as string);
      if (code !== undefined && !found.has(code)) found.set(code, lineOf(at));
      return;
    }
    note(key, at);
  };
  walk(parseFile(file).program, (n) => {
    switch (n.type) {
      case "SwitchCase":
        if (n.test) note(n.test, n);
        break;
      case "ObjectProperty":
      case "ObjectMethod":
        noteKey(n.key as Node, n.computed === true, n);
        break;
      case "BinaryExpression":
        if (["===", "!==", "==", "!="].includes(n.operator as string)) {
          note(n.left, n);
          note(n.right, n);
        }
        break;
      case "ArrayExpression": {
        const elements = n.elements as (Node | null)[];
        if (elements.length === 2) note(elements[0], n);
        break;
      }
      case "TSEnumMember":
        noteKey(n.id as Node, false, n);
        break;
      default:
        break;
    }
  });
  return found;
}

/** The JSON a file holds: its keys, read by the same rule as an object's. */
function valuesInJson(file: string): Map<string, number> {
  const found = new Map<string, number>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value === null || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      const code = VALUES.get(key);
      if (code !== undefined) found.set(code, 0);
      visit(child);
    }
  };
  const text = readFileSync(resolve(ROOT, file), "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // tsconfig.json and the like carry comments; strip them and try again.
    try {
      parsed = JSON.parse(text.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1"));
    } catch (error) {
      throw new Error(
        `${file} is neither JSON nor JSON with line comments: ${(error as Error).message}`,
        { cause: error },
      );
    }
  }
  visit(parsed);
  return found;
}

/** Markup the scan does not parse: any value in quotes counts. */
function valuesInMarkup(file: string): Map<string, number> {
  const found = new Map<string, number>();
  const lines = readFileSync(resolve(ROOT, file), "utf8").split("\n");
  lines.forEach((line, i) => {
    for (const [value, code] of VALUES) {
      if (new RegExp(`["'\`]${value}["'\`]`).test(line) && !found.has(code)) found.set(code, i + 1);
    }
  });
  return found;
}

function scan(file: string): Map<string, number> {
  const extension = /\.([^./]+)$/.exec(file)?.[1] ?? "";
  if (SCRIPT_FILE.test(file)) return file.endsWith(".d.ts") ? new Map() : valuesIn(file);
  if (extension === "json") return valuesInJson(file);
  if (extension === "astro" || extension === "html") return valuesInMarkup(file);
  if (DATA_EXTENSIONS.has(extension) || /(^|\/)(LICENSE|_redirects)$/.test(file)) return new Map();
  throw new Error(
    `${file}: the scan does not know this kind of file. Read it (scripts/ci/structured-message-renderers.test.ts) or list its extension as data.`,
  );
}

const describeHits = (file: string, hits: Map<string, number>) =>
  `${file}: ${[...hits].map(([code, line]) => `${code}@${line}`).join(", ")}`;

const work = mkdtempSync(join(tmpdir(), "karasu-renderers-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe("Warning and Diagnostic values become text only in the i18n renderers (TPL-1417)", () => {
  it("counts each way a file can map the values", () => {
    const dir = join(work, "probe");
    mkdirSync(dir, { recursive: true });
    const write = (name: string, text: string) => {
      writeFileSync(join(dir, name), text);
      return join(dir, name);
    };
    const cases = {
      switch: `export function f(k: string) { switch (k) { case "domain-dispersal": return "a"; case \`missing-runtime\`: return "b"; case "token-type-mismatch": return "c"; } }`,
      object: `export const M = { "domain-dispersal": "a", ["missing-runtime"]: "b", tokenTypeMismatch: "c" };`,
      method: `export const M = { "domain-dispersal"() { return "a"; }, missingRuntime: () => "b", [\`style-conflict\`]: "c" };`,
      compare: `export const f = (k: string) => k === "domain-dispersal" ? "a" : "missing-runtime" !== k ? "b" : k == "style-conflict" ? "c" : "";`,
      pairs: `export const M = new Map([["domain-dispersal", "a"], ["missing-runtime", "b"], ["style-conflict", "c"]]);`,
      enumKeys: `export enum E { "domain-dispersal" = "a", missingRuntime = "b", "style-conflict" = "c" }`,
      jsx: `export const C = (k: string) => <p>{k === "domain-dispersal" ? "a" : k === "missing-runtime" ? "b" : k === "style-conflict" ? "c" : ""}</p>;`,
    };
    const counts = Object.fromEntries(
      Object.entries(cases).map(([name, text]) => [
        name,
        valuesIn(write(`${name}.${name === "jsx" ? "tsx" : "ts"}`, text)).size,
      ]),
    );
    expect(counts).toEqual({
      switch: 3,
      object: 3,
      method: 3,
      compare: 3,
      pairs: 3,
      enumKeys: 3,
      jsx: 3,
    });
    // A variable named like a value is not the value.
    expect(valuesIn(write("ident.ts", `const missingRuntime = 1; f(missingRuntime);`)).size).toBe(
      0,
    );
    expect(
      valuesInJson(write("c.json", `{ "domain-dispersal": "a", "x": { "styleConflict": "b" } }`))
        .size,
    ).toBe(2);
    expect(() => scan(write("x.vue", ""))).toThrow(/does not know this kind of file/);
  });

  it("finds a map only in the renderers and the files listed with a reason", () => {
    const files = trackedFiles(["packages", "functions"]).filter((f) => !TEST_FILE.test(f));
    const maps = new Map<string, Map<string, number>>();
    for (const file of files) {
      const hits = scan(file);
      if (hits.size >= THRESHOLD) maps.set(file, hits);
    }
    // Not vacuous: the renderers are maps by this scan's own reading, and
    // between them they name every value `DIAGNOSTIC_IDS` lists.
    const rendered = new Set(RENDERERS.flatMap((f) => [...(maps.get(f)?.keys() ?? [])]));
    expect([...rendered].sort()).toEqual([...CODES].sort());
    // Each listed file still maps the values: a stale entry would let a
    // future file of that name through unexamined.
    expect(Object.keys(NOT_TEXT).filter((file) => !maps.has(file))).toEqual([]);

    const unexpected = [...maps]
      .filter(([file]) => !RENDERERS.includes(file) && !(file in NOT_TEXT))
      .map(([file, hits]) => describeHits(file, hits));
    expect(unexpected).toEqual([]);
  });
});
