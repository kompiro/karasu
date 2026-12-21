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
// Problems panel. This reads every non-test source file in the packages and
// in functions/ (core included: core cannot import i18n, so a map there is
// always a re-implementation) and fails on a file that names three or more of
// the values, in kebab or camelCase, as any of: a `case` label, an object key,
// a side of an `===` / `!==` comparison, the first element of a
// `[key, value]` pair, an enum key, or a field of a row in an array of two or
// more object rows (`[{ kind: "…", text: "…" }, …]`).
//
// What is let through is a declaration, not a file: the two renderer
// functions, and four top-level declarations that map the values to something
// other than text, each with a reason (an entry with an empty reason fails).
// A map written elsewhere in one of those files still counts. A listed
// declaration that no longer maps the values fails as stale.
//
// The values come from `DIAGNOSTIC_IDS`, which is typed
// `Record<DiagnosticCode | WarningKind, …>`: the type check makes it list every
// code and kind, and nothing else.
//
// What it does not see: a map of one or two values; a value spelled some
// other way (built from parts, upper case, a different separator); an `if`
// chain on something other than `===` (`startsWith`, a regex); rows added one
// by one (`rows.push({ kind, text })`) or a one-row array; a second map
// inside a listed declaration; and test files. A source file of a kind it does
// not read fails rather than being skipped.

/**
 * A declaration allowed to hold a map of the values: a top-level `const`,
 * `function`, `class` or `enum` of one file, named by the name it declares.
 * Only that declaration is let through; a map elsewhere in the same file
 * still counts.
 */
interface Holder {
  file: string;
  holder: string;
  reason: string;
}

/** The two renderers: the one place the values become text. */
const RENDERERS: Holder[] = [
  {
    file: "packages/i18n/src/render-warning.ts",
    holder: "renderWarning",
    reason: "the Warning renderer",
  },
  {
    file: "packages/i18n/src/render-diagnostic.ts",
    holder: "renderDiagnostic",
    reason: "the Diagnostic renderer",
  },
];

/** Declarations that map the values to something other than user-facing text. */
const NOT_TEXT: Holder[] = [
  {
    file: "packages/core/src/types/diagnostic-ids.ts",
    holder: "DIAGNOSTIC_IDS",
    reason:
      "maps each code to its stable KRS ID, an identifier printed beside the rendered message",
  },
  {
    file: "packages/core/src/types/diagnostic-severity.ts",
    holder: "DIAGNOSTIC_SEVERITY",
    reason: "maps each Diagnostic code to its severity",
  },
  {
    file: "packages/core/src/resolver/model-warnings.ts",
    holder: "diagnosticToWarning",
    reason: "turns a style value Diagnostic into the Warning of the same name; no text",
  },
  {
    file: "packages/lsp/src/single-document-context.ts",
    holder: "SINGLE_DOCUMENT_CONTEXT",
    reason:
      "records how each kind behaves in the LSP's single-document context; its `why` strings are a maintainer ledger the LSP never shows",
  },
];

/** An entry with no reason is refused: the reason is what a reviewer reads. */
const entriesWithoutReason = (entries: Holder[]) =>
  entries.filter((e) => e.reason.trim() === "").map((e) => `${e.file}#${e.holder}`);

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

/** Hits by the top-level declaration that holds them, each value with a line. */
type Hits = Map<string, Map<string, number>>;

/** The name a top-level statement declares, or "(top level)". */
function holderName(statement: Node): string {
  let current = statement;
  if (current.type === "ExportNamedDeclaration" || current.type === "ExportDefaultDeclaration") {
    current = (current.declaration as Node | null) ?? current;
  }
  if (current.type === "VariableDeclaration") {
    const id = (current.declarations as Node[])[0]?.id as Node | undefined;
    if (id?.type === "Identifier") return id.name as string;
  }
  const id = current.id as Node | undefined;
  if (id?.type === "Identifier") return id.name as string;
  return "(top level)";
}

/** The values a file names in a position that maps them, by holder. */
function valuesIn(file: string): Hits {
  const hits: Hits = new Map();
  for (const statement of parseFile(file).program.body as Node[]) {
    const found = valuesInNode(statement);
    if (found.size === 0) continue;
    const name = holderName(statement);
    const merged = hits.get(name) ?? new Map<string, number>();
    for (const [code, line] of found) if (!merged.has(code)) merged.set(code, line);
    hits.set(name, merged);
  }
  return hits;
}

/** All the values one file names, whatever holds them. */
const allValues = (hits: Hits) => new Set([...hits.values()].flatMap((m) => [...m.keys()]));

function valuesInNode(root: Node): Map<string, number> {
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
  walk(root, (n) => {
    switch (n.type) {
      case "SwitchCase":
        if (n.test) note(n.test, n);
        break;
      case "ObjectProperty":
        noteKey(n.key as Node, n.computed === true, n);
        break;
      case "ArrayExpression":
        // A rows-shaped table names the value as a field of a row:
        // `[{ kind: "domain-dispersal", text: "…" }, …]`, read by `find`.
        // Only an array of two or more rows counts: a producer returns its one
        // `[{ severity, code, params }]` at a time.
        if (
          (n.elements as (Node | null)[]).filter((e) => e?.type === "ObjectExpression").length >= 2
        ) {
          for (const element of n.elements as (Node | null)[]) {
            if (element?.type !== "ObjectExpression") continue;
            for (const property of element.properties as Node[]) {
              if (property.type === "ObjectProperty") note(property.value, property);
            }
          }
        }
        if ((n.elements as unknown[]).length === 2) note((n.elements as Node[])[0], n);
        break;
      case "ObjectMethod":
        noteKey(n.key as Node, n.computed === true, n);
        break;
      case "BinaryExpression":
        if (["===", "!==", "==", "!="].includes(n.operator as string)) {
          note(n.left, n);
          note(n.right, n);
        }
        break;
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

const whole = (found: Map<string, number>): Hits =>
  found.size === 0 ? new Map() : new Map([["(file)", found]]);

function scan(file: string): Hits {
  const extension = /\.([^./]+)$/.exec(file)?.[1] ?? "";
  if (SCRIPT_FILE.test(file)) return file.endsWith(".d.ts") ? new Map() : valuesIn(file);
  if (extension === "json") return whole(valuesInJson(file));
  if (extension === "astro" || extension === "html") return whole(valuesInMarkup(file));
  if (DATA_EXTENSIONS.has(extension) || /(^|\/)(LICENSE|_redirects)$/.test(file)) return new Map();
  throw new Error(
    `${file}: the scan does not know this kind of file. Read it (scripts/ci/structured-message-renderers.test.ts) or list its extension as data.`,
  );
}

const describeHits = (file: string, hits: Hits) =>
  `${file}: ${[...hits]
    .flatMap(([holder, found]) => [...found].map(([code, line]) => `${code}@${line} (${holder})`))
    .join(", ")}`;

/** The values a file names outside the holders listed for it. */
function outside(file: string, hits: Hits, allowed: Holder[]): Set<string> {
  const exempt = new Set(allowed.filter((e) => e.file === file).map((e) => e.holder));
  return allValues(new Map([...hits].filter(([holder]) => !exempt.has(holder))));
}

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
      rows: `const R = [{ kind: "domain-dispersal", text: "a" }, { kind: "missing-runtime", text: "b" }, { code: "token-type-mismatch", text: "c" }];\nexport const t = (k: string) => R.find((r) => r.kind === k)?.text;`,
      jsx: `export const C = (k: string) => <p>{k === "domain-dispersal" ? "a" : k === "missing-runtime" ? "b" : k === "style-conflict" ? "c" : ""}</p>;`,
    };
    const counts = Object.fromEntries(
      Object.entries(cases).map(([name, text]) => [
        name,
        allValues(valuesIn(write(`${name}.${name === "jsx" ? "tsx" : "ts"}`, text))).size,
      ]),
    );
    expect(counts).toEqual({
      switch: 3,
      object: 3,
      method: 3,
      compare: 3,
      pairs: 3,
      enumKeys: 3,
      rows: 3,
      jsx: 3,
    });
    // A producer returns one diagnostic at a time; that is not a table.
    const producer = `export function f(k: number) {
  if (k === 1) return [{ severity: "error", code: "token-type-mismatch", params: {} }];
  if (k === 2) return [{ severity: "error", code: "expected-identifier", params: {} }];
  return [{ severity: "error", code: "unexpected-token-root", params: {} }];
}`;
    expect(allValues(valuesIn(write("producer.ts", producer))).size).toBe(0);
    // A variable named like a value is not the value.
    expect(
      allValues(valuesIn(write("ident.ts", `const missingRuntime = 1; f(missingRuntime);`))).size,
    ).toBe(0);
    expect(
      valuesInJson(write("c.json", `{ "domain-dispersal": "a", "x": { "styleConflict": "b" } }`))
        .size,
    ).toBe(2);
    expect(() => scan(write("x.vue", ""))).toThrow(/does not know this kind of file/);
  });

  it("refuses a holder listed without a reason", () => {
    expect(entriesWithoutReason([...RENDERERS, ...NOT_TEXT])).toEqual([]);
    expect(entriesWithoutReason([{ file: "a.ts", holder: "M", reason: "  " }])).toEqual(["a.ts#M"]);
  });

  it("lets a listed holder through, but not a second map beside it", () => {
    const dir = join(work, "holder");
    mkdirSync(dir, { recursive: true });
    const path = join(dir, "listed.ts");
    writeFileSync(
      path,
      [
        `export const LISTED = { "domain-dispersal": 1, "missing-runtime": 2, "style-conflict": 3 };`,
        `export function text(k: string) {`,
        `  return k === "domain-dispersal" ? "a" : k === "missing-runtime" ? "b" : k === "style-conflict" ? "c" : "";`,
        `}`,
      ].join("\n"),
    );
    const listed = [{ file: path, holder: "LISTED", reason: "probe" }];
    expect([...outside(path, valuesIn(path), listed)].sort()).toEqual([
      "domain-dispersal",
      "missing-runtime",
      "style-conflict",
    ]);
  });

  it("finds a map only in the renderers and the declarations listed with a reason", () => {
    const files = trackedFiles(["packages", "functions"]).filter((f) => !TEST_FILE.test(f));
    const allowed = [...RENDERERS, ...NOT_TEXT];
    const unexpected: string[] = [];
    const byFile = new Map<string, Hits>();
    for (const file of files) {
      const hits = scan(file);
      byFile.set(file, hits);
      if (outside(file, hits, allowed).size >= THRESHOLD) unexpected.push(describeHits(file, hits));
    }
    // Not vacuous: the renderers are maps by this scan's own reading, and
    // between them they name every value `DIAGNOSTIC_IDS` lists.
    const rendered = new Set(
      RENDERERS.flatMap((e) => [...(byFile.get(e.file)?.get(e.holder)?.keys() ?? [])]),
    );
    expect([...rendered].sort()).toEqual([...CODES].sort());
    // Each listed holder still maps the values: a stale entry would let a
    // future declaration of that name through unexamined.
    const stale = NOT_TEXT.filter(
      (e) => (byFile.get(e.file)?.get(e.holder)?.size ?? 0) < THRESHOLD,
    ).map((e) => `${e.file}#${e.holder}`);
    expect(stale).toEqual([]);
    expect(unexpected).toEqual([]);
  });
});
