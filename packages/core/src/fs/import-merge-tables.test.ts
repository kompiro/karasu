import { describe, it, expect } from "vitest";
import { InMemoryFileSystemProvider } from "./in-memory-provider";
import { importFormOf, type ImportForm } from "./import-form";
import { ImportResolver, type ResolvedProject } from "./import-resolver";
import { Parser } from "../parser/parser";
import { createEmptyKrsFile } from "../types/ast";
import type { DiagnosticParamsByCode, KrsFile } from "../types/ast";

// Exhaustiveness guards for the resolver's merge, keyed by sets the code owns
// rather than by lists kept beside it (ADR-3038 D4).
//
// 1. Every top-level array of `KrsFile` reaches the importer (TPL-1383,
//    TPL-2169). `mergeWildcardResolved` and the own-content merge in
//    `resolveKrsFromMap` copy the arrays one by one, so an array added to
//    `KrsFile` and left out of either parses and then vanishes from every
//    multi-file model. `TOP_LEVEL` must have a case for each array key, so the
//    new array does not typecheck until it has one, and its case runs through
//    every import shape below.
// 2. Every block kind the resolver reopens across files follows S3 / S4
//    (TPL-2168). The kinds are the ones `system-property-conflict` can name,
//    and a test below derives from `TOP_LEVEL` which arrays actually merge by
//    id, so a block kind that starts reopening without joining `REOPEN` goes
//    red too.
//
// The import shapes of 1 are built from `FORMS`, which is keyed by the forms the
// resolver switches on (`ImportForm`): a form added there does not typecheck
// until it has a row, and that row is reached alone, twice, and through a cycle
// (TPL-1381). The rows of 2 write their imports out, so a new form does not join
// them by itself.

type ArrayKeys<T> = {
  // An optional array counts too; the key check below then needs createEmptyKrsFile to set it.
  [K in keyof T]-?: NonNullable<T[K]> extends readonly unknown[] ? K : never;
}[keyof T];
type TopLevelKey = ArrayKeys<KrsFile>;

type TopLevelCase =
  | {
      /** Declares at least one element of the keyed array, and nothing it needs from elsewhere. */
      src: string;
      /** Files beside the declaring file, by name. */
      files?: Record<string, string>;
    }
  | { skip: string };

/**
 * One case per array-valued `KrsFile` key. `satisfies` (not an annotation) is
 * what makes a new key fail to compile until it is listed.
 */
const TOP_LEVEL = {
  styleImports: {
    src: `@import "lib.krs.style"\n`,
    files: { "lib.krs.style": `service {\n  background-color: #1D4ED8;\n}\n` },
  },
  nodeImports: {
    skip:
      "An import is consumed by the merge: what it imports arrives through the other arrays. " +
      "The resolved project's `nodeImports` is not populated, not even with the entry's own.",
  },
  systems: { src: `system Shop {\n  service Orders\n}\n` },
  services: { src: `service Billing {\n  domain Invoice {}\n}\n` },
  clients: { src: `client Browser [web] {\n  label "Browser"\n}\n` },
  domains: { src: `domain Pricing {\n  label "Pricing"\n}\n` },
  databases: { src: `database ShopDB {\n  table Orders\n}\n` },
  queues: { src: `queue Events {\n  label "Events"\n}\n` },
  storages: { src: `storage Assets {\n  label "Assets"\n}\n` },
  deploys: {
    src: `deploy Prod {\n  oci api {\n    runtime "Docker"\n  }\n}\n`,
  },
  organizations: {
    src: `organization Co {\n  team platform { label "Platform" }\n}\n`,
  },
  boundaries: {
    src: `system Shop {\n  service Orders\n}\nboundary money {\n  label "Money"\n  contains Orders\n}\n`,
  },
  facets: { src: `facet pii {\n  label "PII"\n}\n` },
  legends: { src: `legend system "Colors" {\n  swatch #ff0000 "hot"\n}\n` },
} satisfies Record<TopLevelKey, TopLevelCase>;

function arrayKeysOfEmptyKrsFile(): string[] {
  const empty = createEmptyKrsFile() as unknown as Record<string, unknown>;
  return Object.keys(empty).filter((key) => Array.isArray(empty[key]));
}

type SourceCase = Extract<TopLevelCase, { src: string }>;

const CASES: (readonly [TopLevelKey, SourceCase])[] = Object.entries(
  TOP_LEVEL as Record<TopLevelKey, TopLevelCase>,
).flatMap(([key, c]) => ("src" in c ? [[key as TopLevelKey, c] as const] : []));

/** Every lib carries one nameable node, so the named-import shapes have something to name. */
const ANCHOR = `system Anchor {\n  service AnchorSvc\n}\n`;

/** How an element of a top-level array is told apart from its siblings. */
function identity(element: unknown): string {
  if (typeof element === "string") return element;
  const e = element as { kind?: string; id?: string; label?: string };
  return `${e.kind ?? ""}#${e.id ?? e.label ?? JSON.stringify(element)}`;
}

function identities(file: KrsFile, key: TopLevelKey): string[] {
  return (file[key] as readonly unknown[]).map(identity).sort();
}

function errors(result: ResolvedProject): string[] {
  return result.diagnostics.filter((d) => d.severity === "error").map((d) => d.code);
}

/** A project whose entry is `index.krs`. `lib` is where the case's source sits. */
interface Shape {
  lib: string;
  files: Record<string, string>;
}

interface FormCase {
  /** What the rows call the form. */
  name: string;
  /** Where the imported file sits. */
  lib: string;
  /** The line that imports it, from a file beside `index.krs`. */
  line: string;
  /** Whether the line brings the whole file, or only the nodes it names. */
  whole: boolean;
}

/** One case per import form the resolver has. */
const FORMS = {
  wildcard: { name: "whole-file", lib: "lib.krs", line: `import "lib.krs"\n`, whole: true },
  directory: { name: "directory", lib: "lib/one.krs", line: `import "lib/"\n`, whole: true },
  named: {
    name: "named",
    lib: "lib.krs",
    line: `import { Anchor } from "lib.krs"\n`,
    whole: false,
  },
} satisfies Record<ImportForm, FormCase>;

const FORM_CASES: FormCase[] = Object.values(FORMS);

it.each(Object.entries(FORMS))("the %s case is an import of that form", (form, { line }) => {
  expect(Parser.parse(line).value.nodeImports.map(importFormOf)).toEqual([form]);
});

/** Each form as the only import of the file. */
const ONCE: Record<string, Shape> = Object.fromEntries(
  FORM_CASES.map(({ name, lib, line }) => [
    `${name} import`,
    { lib, files: { "index.krs": line } },
  ]),
);

/**
 * Each form beside a whole-file import of the same file, so that the file is
 * reached twice. The second reach is answered from the resolver's per-file
 * cache (`resolvedCache`), which exercises TPL-1383 items 2 and 3 for that
 * cache.
 */
const TWICE: Record<string, Shape> = Object.fromEntries(
  FORM_CASES.flatMap(({ name, lib, line }) => {
    const whole = `import "${lib}"\n`;
    return [
      [
        `${name}, then whole-file import of the same file`,
        { lib, files: { "index.krs": line + whole } },
      ],
      [
        `whole-file, then ${name} import of the same file`,
        { lib, files: { "index.krs": whole + line } },
      ],
      [
        `diamond: a ${name} branch, then a whole-file branch (cached re-reach)`,
        {
          lib,
          files: { "index.krs": `import "a.krs"\nimport "b.krs"\n`, "a.krs": line, "b.krs": whole },
        },
      ],
    ];
  }),
);

/** The shapes that bring the whole file across, whatever else they do. */
const SHAPES: Record<string, Shape> = {
  ...Object.fromEntries(
    FORM_CASES.filter((f) => f.whole).map(({ name }) => [`${name} import`, ONCE[`${name} import`]]),
  ),
  ...TWICE,
};

/**
 * Rows that fail on main, each with its Issue. A row listed here is asserted to
 * still fail, so the entry has to go when the fix lands.
 */
const KNOWN_GAPS: Record<string, { issue: string; actual: string[] }> = {};

function dirOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash + 1);
}

async function project(files: Record<string, string>): Promise<InMemoryFileSystemProvider> {
  const fs = new InMemoryFileSystemProvider();
  for (const [path, content] of Object.entries(files)) await fs.writeFile(`/p/${path}`, content);
  return fs;
}

async function resolveShape(
  c: SourceCase,
  shape: Shape,
): Promise<{ alone: ResolvedProject; merged: ResolvedProject }> {
  const beside = Object.fromEntries(
    Object.entries(c.files ?? {}).map(([name, content]) => [`${dirOf(shape.lib)}${name}`, content]),
  );
  const fs = await project({
    ...shape.files,
    ...beside,
    [shape.lib]: `${c.src}${ANCHOR}`,
  });
  return {
    alone: await new ImportResolver(fs).resolve(`/p/${shape.lib}`),
    merged: await new ImportResolver(fs).resolve("/p/index.krs"),
  };
}

describe("every top-level KrsFile array reaches the importer (TPL-1383, TPL-2169)", () => {
  // `skip` is an escape hatch the type cannot narrow, so the skipped keys are
  // pinned here: a new array cannot opt out of the rows below unnoticed.
  it("skips only nodeImports", () => {
    const skipped = Object.entries(TOP_LEVEL as Record<TopLevelKey, TopLevelCase>).flatMap(
      ([key, c]) => ("skip" in c ? [key] : []),
    );
    expect(skipped).toEqual(["nodeImports"]);
  });

  it("has a case for every array-valued KrsFile key", () => {
    expect(Object.keys(TOP_LEVEL).sort()).toEqual(arrayKeysOfEmptyKrsFile().sort());
  });

  // A case that stopped declaring its construct would pass every row below.
  it.each(CASES)("the %s case declares what it is named for", (key, c) => {
    const parsed = Parser.parse(c.src);
    expect(parsed.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect(parsed.value[key].length).toBeGreaterThan(0);
  });

  const rows = Object.entries(SHAPES).flatMap(([shapeName, shape]) =>
    CASES.map(([key, c]) => ({ name: `${shapeName} / ${key}`, shape, key, c })),
  );

  it.each(rows.filter((r) => !KNOWN_GAPS[r.name]))("$name", async ({ shape, key, c }) => {
    const { alone, merged } = await resolveShape(c, shape);
    expect(errors(merged)).toEqual([]);
    // The importer holds exactly what the file holds on its own: nothing
    // dropped, and a cached re-reach adds no second copy.
    expect(identities(merged.krsFile, key)).toEqual(identities(alone.krsFile, key));
    expect(identities(alone.krsFile, key).length).toBeGreaterThan(0);
  });

  it("every KNOWN_GAPS entry names a row", () => {
    const names = new Set(rows.map((r) => r.name));
    expect(Object.keys(KNOWN_GAPS).filter((name) => !names.has(name))).toEqual([]);
  });

  it.each(rows.filter((r) => KNOWN_GAPS[r.name]))(
    "$name still differs (known gap, remove from KNOWN_GAPS when fixed)",
    async ({ name, shape, key, c }) => {
      const { merged } = await resolveShape(c, shape);
      expect(identities(merged.krsFile, key)).toEqual(KNOWN_GAPS[name].actual);
    },
  );

  // `styleImports` reaching the merged model is half of item 4: the sheet must
  // also be loaded into the cascade. Named imports carry the file's sheets too,
  // though they carry only the named nodes.
  it.each(Object.entries({ ...ONCE, ...TWICE }))(
    "%s: a sheet the imported file @imports is in the cascade, once",
    async (_name, shape) => {
      const { merged } = await resolveShape(TOP_LEVEL.styleImports, shape);
      expect(merged.diagnostics.filter((d) => d.code === "style-file-not-found")).toEqual([]);
      expect(merged.styleSheets.map((s) => s.sheetId)).toEqual([
        `/p/${dirOf(shape.lib)}lib.krs.style`,
      ]);
    },
  );
});

// ─── S5: re-reach and cycles, by import form (TPL-1381) ──────────────────────

describe("only a true cycle draws circular-import, whatever the import form (TPL-1381)", () => {
  const circular = (result: ResolvedProject) =>
    result.diagnostics.filter((d) => d.code === "circular-import");

  it.each(Object.entries(TWICE))(
    "%s: reaching a file twice is not a cycle",
    async (_name, shape) => {
      const { merged } = await resolveShape(TOP_LEVEL.services, shape);
      expect(circular(merged)).toEqual([]);
    },
  );

  it.each(FORM_CASES)(
    "a $name import of a file that imports back is one",
    async ({ lib, line }) => {
      const fs = await project({
        "index.krs": `import "a.krs"\n`,
        "a.krs": line,
        [lib]: `import "${"../".repeat(lib.split("/").length - 1)}a.krs"\n${ANCHOR}`,
      });
      const result = await new ImportResolver(fs).resolve("/p/index.krs");
      expect(circular(result).map((d) => d.params)).toEqual([{ filePath: "/p/a.krs" }]);
    },
  );
});

// ─── S3 / S4: reopening a block across files (TPL-2168) ──────────────────────

type ReopenKind = DiagnosticParamsByCode["system-property-conflict"]["blockKind"];
type ReopenProperty = DiagnosticParamsByCode["system-property-conflict"]["property"];

interface ReopenCase {
  /** The `KrsFile` array the kind's blocks live in. */
  key: TopLevelKey;
  /**
   * Every property `system-property-conflict` can name: reconciled for this
   * kind, or the reason the kind does not have it.
   */
  properties: Record<ReopenProperty, true | { absent: string }>;
  /** The error two same-id children of this kind's block draw. */
  collision: string;
  /**
   * The named import that brings block `B` for one of its children, `child`
   * (the entries between the braces), or the reason no named import does.
   */
  namedImport: ((child: string) => string) | { absent: string };
  /** Block `B` with the given properties and one child per id. */
  block(props: Partial<Record<ReopenProperty, string>>, children: readonly string[]): string;
  read(file: KrsFile, property: ReopenProperty): string | undefined;
  children(file: KrsFile): string[];
}

function propLines(props: Partial<Record<ReopenProperty, string>>): string {
  return Object.entries(props)
    .map(([p, v]) => `  ${p} "${v}"\n`)
    .join("");
}

function blockB<T extends { id: string }>(blocks: readonly T[]): T | undefined {
  return blocks.find((b) => b.id === "B");
}

/**
 * Every block kind `system-property-conflict` can name. `satisfies` over the
 * diagnostic's own union makes a kind added there fail to compile until it has
 * a row, and the derivation test below makes a kind that reopens without
 * joining the union go red.
 */
const REOPEN = {
  system: {
    key: "systems",
    properties: { label: true, description: true },
    collision: "duplicate-node-in-system",
    namedImport: (child) => `B.${child}`,
    block: (props, children) =>
      `system B {\n${propLines(props)}${children.map((c) => `  client ${c}\n`).join("")}}\n`,
    read: (f, p) => {
      const b = blockB(f.systems);
      return p === "label" ? b?.label : b?.properties.description;
    },
    children: (f) => (blockB(f.systems)?.children ?? []).map((c) => c.id),
  },
  deploy: {
    key: "deploys",
    properties: { label: true, description: { absent: "`DeployBlock` has no description" } },
    collision: "duplicate-node-in-deploy",
    namedImport: (child) => child,
    block: (props, children) =>
      `deploy B {\n${propLines(props)}${children
        .map((c) => `  oci ${c} {\n    runtime "Docker"\n  }\n`)
        .join("")}}\n`,
    read: (f) => blockB(f.deploys)?.label,
    children: (f) => (blockB(f.deploys)?.nodes ?? []).map((n) => n.id),
  },
  organization: {
    key: "organizations",
    properties: { label: true, description: true },
    collision: "duplicate-team-in-organization",
    namedImport: { absent: "No named import names a team: an organization arrives whole only." },
    block: (props, children) =>
      `organization B {\n${propLines(props)}${children.map((c) => `  team ${c} { label "${c}" }\n`).join("")}}\n`,
    read: (f, p) => {
      const b = blockB(f.organizations);
      return p === "label" ? b?.label : b?.properties.description;
    },
    children: (f) => (blockB(f.organizations)?.teams ?? []).map((t) => t.id),
  },
} satisfies Record<ReopenKind, ReopenCase>;

/**
 * Arrays whose blocks merge by id across files but whose conflicts S3 does not
 * report, each with the rule that applies instead. An entry here must
 * keep merging by id (asserted below), so the list cannot outlive the fact.
 */
const MERGED_WITHOUT_S3: Partial<Record<TopLevelKey, string>> = {
  databases:
    "S4.5: shared infra merges its body with an `infra-redeclared-across-files` info; " +
    "the label closest to the entry wins silently (TPL-1385, #4234).",
  queues: "S4.5, as for databases.",
  storages: "S4.5, as for databases.",
};

const REOPEN_ROWS = Object.entries(REOPEN) as [ReopenKind, ReopenCase][];

/** The named import of a kind that has one, as a list of zero or one. */
function namedImportsOf(c: ReopenCase): ((child: string) => string)[] {
  return typeof c.namedImport === "function" ? [c.namedImport] : [];
}

/** Which arrays merge two same-id blocks from two files into one. */
async function arraysThatMergeById(): Promise<TopLevelKey[]> {
  const merging: TopLevelKey[] = [];
  for (const [key, c] of CASES) {
    const fs = await project({
      "index.krs": `import "a.krs"\nimport "b.krs"\n`,
      "a.krs": c.src,
      "b.krs": c.src,
      ...(c.files ?? {}),
    });
    const merged = (await new ImportResolver(fs).resolve("/p/index.krs")).krsFile;
    const ids = (merged[key] as readonly unknown[]).flatMap((e) =>
      typeof e === "object" && e !== null && "id" in e ? [(e as { id: string }).id] : [],
    );
    const declared = (Parser.parse(c.src).value[key] as readonly unknown[]).filter(
      (e) => typeof e === "object" && e !== null && "id" in e,
    ).length;
    // Declared once in each of two files: two entries if they stay apart.
    if (declared > 0 && ids.length < declared * 2) merging.push(key);
  }
  return merging.sort();
}

describe("every block kind reopened across files follows S3 / S4 (TPL-2168)", () => {
  it("the kinds that merge by id are exactly the S3 kinds plus the listed exceptions", async () => {
    const expected = [...REOPEN_ROWS.map(([, c]) => c.key), ...Object.keys(MERGED_WITHOUT_S3)];
    expect(await arraysThatMergeById()).toEqual(expected.sort());
  });

  describe.each(REOPEN_ROWS)("%s", (kind, c) => {
    const reconciled = (Object.keys(c.properties) as ReopenProperty[]).filter(
      (property) => c.properties[property] === true,
    );
    for (const property of reconciled) {
      // Item 1 and 2: y.krs carries a value from two levels down, x.krs one
      // from a single level down. x is closer and wins in either order, and
      // the warning names both values and points at the losing declaration.
      it.each(["y-first", "x-first"] as const)(
        `${property}: the value closest to the entry wins (%s)`,
        async (order) => {
          const imports = order === "y-first" ? ["y.krs", "x.krs"] : ["x.krs", "y.krs"];
          const fs = await project({
            "index.krs": imports.map((f) => `import "${f}"\n`).join(""),
            "y.krs": `import "z.krs"\n${c.block({}, ["FromY"])}`,
            "z.krs": c.block({ [property]: "FromZ" }, ["FromZChild"]),
            "x.krs": c.block({ [property]: "FromX" }, ["FromXChild"]),
          });
          const result = await new ImportResolver(fs).resolve("/p/index.krs");
          expect(c.read(result.krsFile, property)).toBe("FromX");
          const conflicts = result.diagnostics.filter((d) => d.code === "system-property-conflict");
          expect(conflicts.map((d) => [d.params, d.loc?.file])).toEqual([
            [
              {
                blockId: "B",
                blockKind: kind,
                property,
                chosen: "FromX",
                ignored: "FromZ",
              },
              "/p/z.krs",
            ],
          ]);
        },
      );

      // Item 7: a named import that brings the block for one of its children
      // decides the block's value by the same rule, into a block already
      // there or before one arrives (#3720).
      for (const named of namedImportsOf(c)) {
        it.each(["y-first", "x-first"] as const)(
          `${property}: a named import of a child decides it by the same rule (%s)`,
          async (order) => {
            const lines = [`import "y.krs"\n`, `import { ${named("FromXChild")} } from "x.krs"\n`];
            const fs = await project({
              "index.krs": (order === "y-first" ? lines : lines.reverse()).join(""),
              "y.krs": `import "z.krs"\n${c.block({}, ["FromY"])}`,
              "z.krs": c.block({ [property]: "FromZ" }, ["FromZChild"]),
              "x.krs": c.block({ [property]: "FromX" }, ["FromXChild", "NotImported"]),
            });
            const result = await new ImportResolver(fs).resolve("/p/index.krs");
            expect(c.read(result.krsFile, property)).toBe("FromX");
            expect(c.children(result.krsFile).sort()).toEqual([
              "FromXChild",
              "FromY",
              "FromZChild",
            ]);
            const conflicts = result.diagnostics.filter(
              (d) => d.code === "system-property-conflict",
            );
            expect(conflicts.map((d) => [d.params, d.loc?.file])).toEqual([
              [
                {
                  blockId: "B",
                  blockKind: kind,
                  property,
                  chosen: "FromX",
                  ignored: "FromZ",
                },
                "/p/z.krs",
              ],
            ]);
          },
        );
      }

      // Item 4: which value is adopted follows the entry, so swapping the
      // entry and the file it imports swaps the value.
      it(`${property}: swapping the entry and its import swaps the adopted value`, async () => {
        const adopted = async (entry: "a" | "b") => {
          const other = entry === "a" ? "b" : "a";
          const fs = await project({
            [`${entry}.krs`]: `import "${other}.krs"\n${c.block({ [property]: entry }, [`${entry}C`])}`,
            [`${other}.krs`]: c.block({ [property]: other }, [`${other}C`]),
          });
          return c.read(
            (await new ImportResolver(fs).resolve(`/p/${entry}.krs`)).krsFile,
            property,
          );
        };
        expect([await adopted("a"), await adopted("b")]).toEqual(["a", "b"]);
      });
    }

    // Item 3: children are unioned by id, whatever the import order. q and r
    // both declare Shared, so every order reports the same collision.
    it("the merged children and the collision errors do not depend on the import order", async () => {
      const files = {
        "p.krs": c.block({}, ["P"]),
        "q.krs": c.block({}, ["Q", "Shared"]),
        "r.krs": c.block({}, ["R", "Shared"]),
      };
      const orders = [
        ["p", "q", "r"],
        ["p", "r", "q"],
        ["q", "p", "r"],
        ["q", "r", "p"],
        ["r", "p", "q"],
        ["r", "q", "p"],
      ];
      const outcomes = await Promise.all(
        orders.map(async (order) => {
          const fs = await project({
            ...files,
            "index.krs": order.map((f) => `import "${f}.krs"\n`).join(""),
          });
          const result = await new ImportResolver(fs).resolve("/p/index.krs");
          return {
            children: c.children(result.krsFile).sort(),
            errors: errors(result).sort(),
          };
        }),
      );
      expect(outcomes[0].children).toEqual(["P", "Q", "R", "Shared"]);
      expect(outcomes[0].errors).toEqual([c.collision]);
      for (const outcome of outcomes) expect(outcome).toEqual(outcomes[0]);
    });
  });
});
