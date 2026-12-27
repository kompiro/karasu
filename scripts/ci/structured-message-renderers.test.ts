import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseExpression } from "@babel/parser";
import { afterAll, describe, expect, it } from "vitest";
import { DIAGNOSTIC_IDS } from "../../packages/core/src/types/diagnostic-ids.js";
import {
  type Node,
  ROOT,
  SCRIPT_FILE,
  TEST_FILE,
  astroTemplate,
  lineOf,
  literalString,
  moduleTarget,
  parseFile,
  trackedFiles,
  walk,
} from "./source-ast.js";

// A `Warning` or a `Diagnostic` becomes text in one place: `renderWarning` /
// `renderDiagnostic` in `@karasu-tools/i18n` (TPL-1417). A second
// kind-to-text map is how #1417 put English and Japanese side by side in the
// Problems panel. This reads every source file in the packages and in
// functions/ (core included: core cannot import i18n, so a map there is always
// a re-implementation; `.astro` files by their frontmatter and the <script>
// elements the browser runs as code, as Astro's compiler finds them, and the
// rest of the file, data scripts such as JSON-LD included, as markup). It fails on a top-level declaration that
// names three or more of the values, in kebab or camelCase, as any of: a
// `case` label, an object key, a side of an `===` / `!==` comparison, the head
// of a tuple (`["domain-dispersal", "…", …]`, any length from two), an enum
// key, or a field of a row in an array of two or more object rows
// (`[{ kind: "…", text: "…" }, …]`).
//
// The unit is the declaration: each variable of a `const a = …, b = …` is one,
// each function, class and enum is one, and the remaining top-level statements
// of a file are one together. The same unit is let through and checked for
// staleness: each rule family's share of the two renderers, and four
// declarations that map the values to something other than text, each with a
// reason (an entry with an empty reason fails). A listed share that names no
// value fails as stale, and so does one of the four that names fewer than three.
// A map beside a listed one, in the same file or the same statement, still
// counts.
//
// Not read: test files, and test support. Test support is derived, not listed:
// a file in a `fixtures/` or `testing/` directory that only test files (and
// other test support) import, and that no `package.json` names. A fixture a
// product file imports is read again.
//
// The values come from `DIAGNOSTIC_IDS`, which is typed
// `Record<DiagnosticCode | WarningKind, …>`: the type check makes it list every
// code and kind, and nothing else.
//
// What it does not see: a map of one or two values, including a renderer split
// across declarations that name fewer than three values each; a value spelled
// some other way (built from parts, upper case, a different separator); an
// `if` chain on something other than `===` (`startsWith`, a regex); rows added
// one by one (`rows.push({ kind, text })`) or a one-row array; a second map
// inside a listed declaration. A source file of a kind it does not read fails
// rather than being skipped, and so does an import it cannot resolve: a
// tsconfig `paths` alias is resolved from the tsconfig as TypeScript reads it,
// and a specifier that is no path, alias or installed package fails. An
// existing file the scan does not read (`../../../README.md?raw`) is outside,
// like a package.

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

/**
 * The rule families `renderWarning` and `renderDiagnostic` join, by file in
 * `packages/i18n/src/diagnostics/`: the one place the values become text (#3929).
 * A new value in a family needs no edit here; a new family does.
 */
const RENDERER_FAMILIES: [file: string, holders: string[]][] = [
  ["syntax", ["syntaxDiagnostics"]],
  ["vocabulary", ["vocabularyWarnings", "vocabularyDiagnostics"]],
  ["edges", ["edgesWarnings", "edgesDiagnostics"]],
  ["identity", ["identityWarnings", "identityDiagnostics"]],
  ["placement", ["placementWarnings"]],
  ["sharing", ["sharingWarnings"]],
  ["resources", ["resourcesDiagnostics"]],
  ["clients", ["clientsWarnings", "clientsDiagnostics"]],
  ["realizes-owns", ["realizesOwnsWarnings", "realizesOwnsDiagnostics"]],
  ["boundaries", ["boundariesDiagnostics"]],
  ["style", ["styleWarnings", "styleDiagnostics"]],
  ["imports", ["importsDiagnostics"]],
  ["app-errors", ["appErrorsDiagnostics"]],
];
const RENDERERS: Holder[] = RENDERER_FAMILIES.flatMap(([file, holders]) =>
  holders.map((holder) => ({
    file: `packages/i18n/src/diagnostics/${file}.ts`,
    holder,
    reason: "a family's share of renderWarning or renderDiagnostic",
  })),
);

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

/** How many distinct values make a declaration a map of them. */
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

/**
 * The declarations a top-level statement holds, each with its name: every
 * variable of a `const a = …, b = …` is a holder of its own, so a second map
 * written beside a listed one in the same statement is not let through with it.
 */
function holdersOf(statement: Node): [string, Node][] {
  let current = statement;
  if (current.type === "ExportNamedDeclaration" || current.type === "ExportDefaultDeclaration") {
    current = (current.declaration as Node | null) ?? current;
  }
  if (current.type === "VariableDeclaration") {
    return (current.declarations as Node[]).map((declarator) => {
      const id = declarator.id as Node;
      const name =
        id.type === "Identifier" ? (id.name as string) : `(pattern at line ${lineOf(declarator)})`;
      return [name, declarator];
    });
  }
  const id = current.id as Node | undefined;
  return [[id?.type === "Identifier" ? (id.name as string) : "(top level)", statement]];
}

/** The values a file names in a position that maps them, by holder. */
function valuesIn(file: string): Hits {
  const hits: Hits = new Map();
  for (const statement of parseFile(file).program.body as Node[]) {
    for (const [name, node] of holdersOf(statement)) {
      const found = valuesInNode(node);
      if (found.size === 0) continue;
      const merged = hits.get(name) ?? new Map<string, number>();
      for (const [code, line] of found) if (!merged.has(code)) merged.set(code, line);
      hits.set(name, merged);
    }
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
        // A tuple-shaped table keys each row by its head:
        // `[["domain-dispersal", "a"], …]` or `["domain-dispersal", "a", "b"]`.
        if ((n.elements as unknown[]).length >= 2) note((n.elements as Node[])[0], n);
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
    // tsconfig.json and the like are JSON with comments and trailing commas,
    // which a JavaScript parser reads as an object literal.
    let expression: Node;
    try {
      expression = parseExpression(text) as unknown as Node;
    } catch (error) {
      throw new Error(
        `${file} is neither JSON nor JSON with comments: ${(error as Error).message}`,
        {
          cause: error,
        },
      );
    }
    walk(expression, (n) => {
      if (n.type !== "ObjectProperty") return;
      const key = literalString(n.key);
      const code = key === undefined ? undefined : VALUES.get(key);
      if (code !== undefined) found.set(code, 0);
    });
    return found;
  }
  visit(parsed);
  return found;
}

/** Markup the scan does not parse: any value in quotes counts. */
function valuesInMarkup(text: string): Map<string, number> {
  const found = new Map<string, number>();
  const lines = text.split("\n");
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
  if (extension === "astro") {
    // The frontmatter and the <script> blocks are code; the template is markup.
    // Each is read once: the markup scan sees the template only.
    const hits = valuesIn(file);
    const markup = valuesInMarkup(astroTemplate(readFileSync(resolve(ROOT, file), "utf8")));
    if (markup.size > 0) hits.set("(markup)", markup);
    return hits;
  }
  if (SCRIPT_FILE.test(file)) return file.endsWith(".d.ts") ? new Map() : valuesIn(file);
  if (extension === "json") return whole(valuesInJson(file));
  if (extension === "html") return whole(valuesInMarkup(readFileSync(resolve(ROOT, file), "utf8")));
  if (DATA_EXTENSIONS.has(extension) || /(^|\/)(LICENSE|_redirects)$/.test(file)) return new Map();
  throw new Error(
    `${file}: the scan does not know this kind of file. Read it (scripts/ci/structured-message-renderers.test.ts) or list its extension as data.`,
  );
}

const describeHits = (file: string, hits: Hits) =>
  `${file}: ${[...hits]
    .flatMap(([holder, found]) => [...found].map(([code, line]) => `${code}@${line} (${holder})`))
    .join(", ")}`;

/**
 * The holders of one file that map the values and are not listed for it. The
 * unit is the holder, the same unit the stale check reads: a declaration that
 * names three or more values is a map.
 */
function unlistedMaps(file: string, hits: Hits, allowed: Holder[]): Hits {
  const exempt = new Set(allowed.filter((e) => e.file === file).map((e) => e.holder));
  return new Map(
    [...hits].filter(([holder, found]) => !exempt.has(holder) && found.size >= THRESHOLD),
  );
}

/** The modules a file imports by a literal specifier. */
function specifiersOf(file: string): string[] {
  const found: string[] = [];
  walk(parseFile(file).program, (n) => {
    const source =
      n.type === "ImportDeclaration" ||
      n.type === "ExportNamedDeclaration" ||
      n.type === "ExportAllDeclaration" ||
      n.type === "ImportExpression" ||
      n.type === "TSImportType"
        ? n.source
        : n.type === "CallExpression" &&
            (n.callee as Node).type === "Identifier" &&
            (n.callee as Node).name === "require"
          ? (n.arguments as Node[])[0]
          : undefined;
    const value = literalString(source);
    if (value !== undefined) found.push(value);
  });
  return found;
}

const isFile = (path: string) => {
  const absolute = resolve(ROOT, path);
  return existsSync(absolute) && statSync(absolute).isFile();
};

/**
 * Where a build writes files that tracked source imports, so a checkout
 * without the build lacks them. They are outside the scan, as when they exist.
 */
const BUILT_DIRS = [
  "packages/mcp/view/", // the diagram, by `build:view` (#4331)
];

/**
 * The tracked file a specifier names, or undefined for a package outside, an
 * existing file the scan does not read, or one a build writes. A
 * path is relative or a tsconfig `paths` alias, read as TypeScript reads it
 * (`moduleTarget`); a specifier that is neither throws there.
 */
function resolveImport(file: string, specifier: string, known: Set<string>): string | undefined {
  const target = moduleTarget(file, specifier);
  if (target.kind === "package") return undefined;
  const candidates = target.bases.flatMap((base) => {
    const stem = base.replace(/\.(js|jsx|mjs|cjs|ts|tsx|mts|cts)$/, "");
    return [
      base,
      ...["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "astro"].map((e) => `${stem}.${e}`),
      ...["ts", "tsx", "js"].map((e) => join(base, `index.${e}`)),
    ];
  });
  const hit = candidates.find((c) => known.has(c));
  // A file that exists but is not one this scan reads (outside packages/
  // and functions/, untracked, or `README.md?raw`) is outside, like a
  // package: no edge of the test-support graph can pass through it.
  if (hit === undefined && candidates.some((c) => isFile(c))) return undefined;
  if (hit === undefined && target.bases.some((b) => BUILT_DIRS.some((dir) => b.startsWith(dir)))) {
    return undefined;
  }
  if (hit === undefined) {
    throw new Error(
      `${file}: cannot find the file ${specifier} names (tried ${candidates.join(", ")}).`,
    );
  }
  return hit;
}

/** The directories test support lives in. */
const SUPPORT_DIR = /(^|\/)(fixtures|testing)\//;

/**
 * Test support: a source file in a `fixtures/` or `testing/` directory that
 * test files import and nothing else does, directly or through other test
 * support. Both halves are needed: an entry (the CLI's `index.ts`, a worker, a
 * Vite config) is also imported only by tests, and a fixture a product file
 * starts importing is product code again. A file a package's `package.json`
 * names is never support.
 */
function testSupport(files: string[], entries: Set<string>): Set<string> {
  const known = new Set(files);
  const importers = new Map<string, Set<string>>();
  for (const file of files.filter((f) => SCRIPT_FILE.test(f) && !f.endsWith(".d.ts"))) {
    for (const specifier of specifiersOf(file)) {
      const target = resolveImport(file, specifier, known);
      if (target === undefined || target === file) continue;
      const set = importers.get(target) ?? new Set<string>();
      set.add(file);
      importers.set(target, set);
    }
  }
  const support = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const [target, from] of importers) {
      if (support.has(target) || TEST_FILE.test(target) || entries.has(target)) continue;
      if (!SUPPORT_DIR.test(target)) continue;
      if ([...from].every((f) => TEST_FILE.test(f) || support.has(f))) {
        support.add(target);
        grew = true;
      }
    }
  }
  return support;
}

/** The source files each package's `package.json` names as its entries. */
function packageEntries(files: string[]): Set<string> {
  const entries = new Set<string>();
  const strings = (value: unknown): string[] =>
    typeof value === "string"
      ? [value]
      : value !== null && typeof value === "object"
        ? Object.values(value).flatMap(strings)
        : [];
  for (const manifest of files.filter((f) => /^packages\/[^/]+\/package\.json$/.test(f))) {
    const json = JSON.parse(readFileSync(resolve(ROOT, manifest), "utf8")) as Record<
      string,
      unknown
    >;
    for (const path of strings([json.main, json.exports, json.bin])) {
      entries.add(join(dirname(manifest), path));
    }
  }
  return entries;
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
      asConst: `export const R = [{ kind: "domain-dispersal" as const, text: "a" }, { kind: <const>"missing-runtime", text: "b" }, { kind: "style-conflict" satisfies string, text: "c" }];`,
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
      asConst: 3,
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
    // JSON with comments of both kinds and trailing commas, as tsconfig allows.
    expect(
      valuesInJson(
        write(
          "d.json",
          `{ /* a */ "domain-dispersal": "a", // b\n "x": { "styleConflict": "b", }, }`,
        ),
      ).size,
    ).toBe(2);
    // An .astro file: its frontmatter is code, its template markup.
    const astro = scan(
      write(
        "page.astro",
        [
          `---`,
          `const T = { "domain-dispersal": "a", "missing-runtime": "b", "style-conflict": "c" };`,
          `---`,
          `<p data-k="token-type-mismatch">{T["domain-dispersal"]}</p>`,
        ].join("\n"),
      ),
    );
    expect(Object.fromEntries([...astro].map(([h, found]) => [h, found.size]))).toEqual({
      T: 3,
      "(markup)": 2,
    });
    expect(() => scan(write("x.vue", ""))).toThrow(/does not know this kind of file/);
  });

  it("refuses a holder listed without a reason", () => {
    expect(entriesWithoutReason([...RENDERERS, ...NOT_TEXT])).toEqual([]);
    expect(entriesWithoutReason([{ file: "a.ts", holder: "M", reason: "  " }])).toEqual(["a.ts#M"]);
  });

  it("counts per declaration: a listed holder is let through, a map beside it is not", () => {
    const dir = join(work, "holder");
    mkdirSync(dir, { recursive: true });
    const path = join(dir, "listed.ts");
    writeFileSync(
      path,
      [
        `export const LISTED = { "domain-dispersal": 1, "missing-runtime": 2, "style-conflict": 3 },`,
        `  BESIDE = { "domain-dispersal": "a", "missing-runtime": "b", "token-type-mismatch": "c" };`,
        `export function text(k: string) {`,
        `  return k === "domain-dispersal" ? "a" : k === "missing-runtime" ? "b" : k === "style-conflict" ? "c" : "";`,
        `}`,
        `export const TUPLES = [["domain-dispersal", "a", "x"], ["missing-runtime", "b", "y"], ["style-conflict", "c", "z"]];`,
        // Two small predicates of two values each are not a map.
        `export const isA = (k: string) => k === "domain-dispersal" || k === "missing-runtime";`,
        `export const isB = (k: string) => k === "style-conflict" || k === "token-type-mismatch";`,
      ].join("\n"),
    );
    const listed = [{ file: path, holder: "LISTED", reason: "probe" }];
    expect([...unlistedMaps(path, valuesIn(path), listed).keys()]).toEqual([
      "BESIDE",
      "text",
      "TUPLES",
    ]);
  });

  it("does not read test support, and derives it from who imports a file", () => {
    const dir = join(work, "support");
    mkdirSync(dir, { recursive: true });
    const write = (name: string, text: string) => {
      writeFileSync(join(dir, name), text);
      return join(dir, name);
    };
    mkdirSync(join(dir, "fixtures"), { recursive: true });
    const files = [
      write(
        "a.test.ts",
        `import { F } from "./fixtures/f.js"; import { G } from "./fixtures/deep.js";`,
      ),
      write("fixtures/f.ts", `export const F = 1;`),
      write("fixtures/deep.ts", `export { H as G } from "./deeper.js";`),
      write("fixtures/deeper.ts", `export const H = 1;`),
      write("fixtures/lazy.ts", `export const Z = 1;`),
      write("c.test.ts", `import { E } from "./fixtures/entry.js"; import("./fixtures/lazy.js");`),
      write("fixtures/entry.ts", `export const E = 1;`),
      // A fixture a product file imports is product code.
      write("product.ts", `import { S } from "./fixtures/shared.js"; export const P = S;`),
      write("fixtures/shared.ts", `export const S = 1;`),
      write(
        "b.test.ts",
        `import { S } from "./fixtures/shared.js"; import { T } from "./only-tests.js";`,
      ),
      // Imported only by tests, but not in a support directory: an entry.
      write("only-tests.ts", `export const T = 1;`),
      write("fixtures/lonely.ts", `export const L = 1;`),
    ];
    const support = testSupport(files, new Set([join(dir, "fixtures/entry.ts")]));
    expect([...support].map((f) => f.slice(dir.length + 1)).sort()).toEqual([
      "fixtures/deep.ts",
      "fixtures/deeper.ts",
      "fixtures/f.ts",
      "fixtures/lazy.ts",
    ]);
    expect(() => testSupport([write("broken.ts", `import "./missing.js";`)], new Set())).toThrow(
      /cannot find the file/,
    );
    // A file that exists but is not among the files read (a README outside
    // packages/) is outside, like a package; a missing one still fails.
    writeFileSync(join(work, "README.md"), "# outside\n");
    expect([
      ...testSupport([write("raw.ts", `import readme from "../README.md?raw";`)], new Set()),
    ]).toEqual([]);
    expect(() =>
      testSupport([write("raw-missing.ts", `import readme from "../GONE.md?raw";`)], new Set()),
    ).toThrow(/cannot find the file \.\.\/GONE\.md\?raw/);
    // A tsconfig `paths` alias is an import too, read from the tsconfig as
    // TypeScript reads it (comments and trailing commas included).
    const aliased = join(dir, "aliased");
    mkdirSync(join(aliased, "src", "fixtures"), { recursive: true });
    const put = (name: string, text: string) => {
      writeFileSync(join(aliased, name), text);
      return join(aliased, name);
    };
    put(
      "tsconfig.json",
      `{\n  // the probe's alias\n  "compilerOptions": { "paths": { "@/*": ["./src/*",], }, },\n}\n`,
    );
    const aliasedFiles = [
      // A product file reaches the fixture only through the alias: it is product code.
      put("src/product.ts", `import { S } from "@/fixtures/shared.js"; export const P = S;`),
      put(
        "src/a.test.ts",
        `import { S } from "./fixtures/shared.js"; import { O } from "@/fixtures/only.js";`,
      ),
      put("src/fixtures/shared.ts", `export const S = 1;`),
      // A test reaches this one only through the alias: it is support.
      put("src/fixtures/only.ts", `export const O = 1;`),
    ];
    expect(
      [...testSupport(aliasedFiles, new Set())].map((f) => f.slice(aliased.length + 1)),
    ).toEqual(["src/fixtures/only.ts"]);
    // An alias nothing maps is refused, not read as a package outside.
    expect(() =>
      testSupport([put("src/unknown.ts", `import { S } from "~/fixtures/shared.js";`)], new Set()),
    ).toThrow(/names no installed package/);
  });

  it("finds a map only in the renderers and the declarations listed with a reason", () => {
    const tracked = trackedFiles(["packages", "functions"]);
    const support = testSupport(tracked, packageEntries(tracked));
    // Not vacuous, and not too wide: fixtures and fakes are support, a
    // package entry and a product file are not.
    expect(support).toContain("packages/core/src/testing/hostile-ids.ts");
    expect(support).toContain("packages/nest/src/testing/memory-kv.ts");
    expect(support).not.toContain("packages/core/src/index.ts");
    expect(support).not.toContain("packages/i18n/src/render-warning.ts");
    const files = tracked.filter((f) => !TEST_FILE.test(f) && !support.has(f));
    const allowed = [...RENDERERS, ...NOT_TEXT];
    const unexpected: string[] = [];
    const byFile = new Map<string, Hits>();
    for (const file of files) {
      const hits = scan(file);
      byFile.set(file, hits);
      const maps = unlistedMaps(file, hits, allowed);
      if (maps.size > 0) unexpected.push(describeHits(file, maps));
    }
    // Not vacuous: the renderers are maps by this scan's own reading, and
    // between them they name every value `DIAGNOSTIC_IDS` lists.
    const rendered = new Set(
      RENDERERS.flatMap((e) => [...(byFile.get(e.file)?.get(e.holder)?.keys() ?? [])]),
    );
    expect([...rendered].sort()).toEqual([...CODES].sort());
    // Each listed holder still maps values, a family at least one and the rest
    // as many as make a map: a stale entry would let a future declaration of
    // that name through unexamined.
    const named = (e: Holder) => byFile.get(e.file)?.get(e.holder)?.size ?? 0;
    const stale = [
      ...RENDERERS.filter((e) => named(e) === 0),
      ...NOT_TEXT.filter((e) => named(e) < THRESHOLD),
    ].map((e) => `${e.file}#${e.holder}`);
    expect(stale).toEqual([]);
    expect(unexpected).toEqual([]);
    // A whole-repo scan: room for a slow CI runner.
  }, 30_000);
});
