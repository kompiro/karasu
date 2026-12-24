import { describe, it, expect } from "vitest";
import { InMemoryFileSystemProvider } from "./in-memory-provider";
import { ImportResolver } from "./import-resolver";
import { INFRA_MERGE_POLICY, INFRA_PROPERTY_POLICY, type InfraNode } from "./infra-merge";
import { Parser } from "../parser/parser";
import { INFRA_BLOCK_KINDS, type InfraKind, type KrsFile } from "../types/ast";

// Every field of a reopened infra block follows its rule in
// `INFRA_MERGE_POLICY`, through both paths that reopen one (TPL-1385). The
// policy is typed over the node's own keys, so a new field cannot be left
// unclassified, and each field is checked here against a fixture that the
// test first proves sets it differently in the two declarations: a new field
// the fixture does not exercise goes red until it does.

/**
 * Every infra kind, with the array it lives in and the keyword of its leaf. A
 * `Record` over the kinds `INFRA_BLOCK_KINDS` names, so a new infra kind does
 * not typecheck until it has a row, and every row runs every check below.
 */
const KINDS = {
  database: { key: "databases", leaf: "table" },
  queue: { key: "queues", leaf: "queue" },
  storage: { key: "storages", leaf: "bucket" },
} as const satisfies Record<InfraKind, { key: keyof KrsFile; leaf: string }>;

/** One infra block, with every field set, in a form two files can each declare. */
function declaration(kind: InfraKind, v: string, leaf: string, flag: string): string {
  const keyword = KINDS[kind].leaf;
  return `${kind} DB [${v}Tag] @${flag}(until: "${v}") @migration_target(from: ${v}Old) {
  label "${v}"
  description "${v} description"
  link "https://${v}.example" "${v}"
  facets ${v}Facet
  ${keyword} shared
  ${keyword} ${leaf}
  shared -> ${leaf}
  boundary ${v}Scope {
    label "${v} scope"
    contains ${leaf}
  }
}
`;
}

/** The two paths that reach `mergeInfraBody`, with where they leave the block. */
const PATHS = {
  "top-level block": {
    wrap: (body: string) => body,
    find: (f: KrsFile, kind: InfraKind) =>
      (f[KINDS[kind].key] as InfraNode[]).find((d) => d.id === "DB"),
  },
  "block inside a reopened system": {
    wrap: (body: string) => `system S {\n${body}}\n`,
    find: (f: KrsFile) =>
      f.systems.find((s) => s.id === "S")?.children.find((c) => c.id === "DB") as
        | InfraNode
        | undefined,
  },
};

/** How the elements of a `union` field are told apart. */
function identities(value: unknown): string[] {
  // `annotationParams`: one entry per annotation.
  const entries = Array.isArray(value) ? value : Object.keys(value ?? {});
  return (entries as (string | { id?: string; url?: string; from?: string; to?: string })[])
    .map((e) => (typeof e === "string" ? e : (e.id ?? e.url ?? `${e.from}->${e.to}`)))
    .sort();
}

/** Every field with its rule; `properties` stands for each of its keys. */
const FIELDS: [string, string][] = Object.entries(INFRA_MERGE_POLICY).flatMap(([field, rule]) =>
  rule === "by-key"
    ? Object.entries(INFRA_PROPERTY_POLICY).map(([key, r]): [string, string] => [
        `${field}.${key}`,
        r,
      ])
    : [[field, rule] as [string, string]],
);

function read(block: InfraNode | undefined, field: string): unknown {
  return field
    .split(".")
    .reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], block);
}

const CASES = (Object.keys(KINDS) as InfraKind[]).flatMap((kind) =>
  Object.entries(PATHS).map(
    ([pathName, path]) => [`${kind} as a ${pathName}`, kind, path] as const,
  ),
);

it("covers every infra kind", () => {
  expect(Object.keys(KINDS)).toEqual([...INFRA_BLOCK_KINDS]);
});

describe.each(CASES)("a %s reopened across files (TPL-1385)", (_n, kind, path) => {
  const ROOT = declaration(kind, "root", "rootLeaf", "deprecated");
  const OTHER = declaration(kind, "other", "otherLeaf", "experimental");
  const entry = `import "b.krs"\n${path.wrap(ROOT)}`;
  const parsedRoot = path.find(Parser.parse(entry, "/p/index.krs").value, kind);
  const parsedOther = path.find(Parser.parse(path.wrap(OTHER), "/p/b.krs").value, kind);

  async function merged(source = entry) {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/index.krs", source);
    await fs.writeFile("/p/b.krs", path.wrap(OTHER));
    const result = await new ImportResolver(fs).resolve("/p/index.krs");
    return { block: path.find(result.krsFile, kind), diagnostics: result.diagnostics };
  }

  const byRule = (...rules: string[]) =>
    FIELDS.filter(([, r]) => rules.includes(r)).map(([f]) => f);

  it.each(byRule("identity"))("%s is the same in both declarations (identity)", async (field) => {
    const { block } = await merged();
    expect(read(parsedOther, field)).toEqual(read(parsedRoot, field));
    expect(read(block, field)).toEqual(read(parsedRoot, field));
  });

  // The fixture must set each remaining field, and set it differently in the
  // two files, or the rule is not being tested.
  it.each(byRule("kept", "closest"))("%s is the entry's (kept, closest)", async (field) => {
    const { block } = await merged();
    expect(read(parsedRoot, field)).toBeDefined();
    expect(read(parsedOther, field)).not.toEqual(read(parsedRoot, field));
    expect(read(block, field)).toEqual(read(parsedRoot, field));
  });

  it.each(byRule("closest"))("%s is filled in where the entry leaves it unset", async (field) => {
    const bare = `${kind} DB {}\n`;
    const { block } = await merged(`import "b.krs"\n${path.wrap(bare)}`);
    expect(read(parsedOther, field)).toBeDefined();
    expect(read(block, field)).toEqual(read(parsedOther, field));
  });

  it.each(byRule("union"))("%s holds both declarations' entries (union)", async (field) => {
    const { block } = await merged();
    const root = identities(read(parsedRoot, field));
    const other = identities(read(parsedOther, field));
    expect(root.length).toBeGreaterThan(0);
    expect(other).not.toEqual(root);
    expect(identities(read(block, field))).toEqual([...new Set([...root, ...other])].sort());
  });

  it("every rule in the policy is one of those tested above", () => {
    const tested = ["identity", "kept", "closest", "union"];
    expect(FIELDS.filter(([, r]) => !tested.includes(r))).toEqual([]);
  });

  // The distance is recorded for each kind and place: one left out would fall
  // back to the order of the imports (#4234).
  it("a file one level down beats one two levels down, in either import order", async () => {
    for (const order of [`import "y.krs"\nimport "x.krs"\n`, `import "x.krs"\nimport "y.krs"\n`]) {
      const fs = new InMemoryFileSystemProvider();
      await fs.writeFile("/p/index.krs", order);
      await fs.writeFile("/p/y.krs", `import "z.krs"\n`);
      await fs.writeFile("/p/z.krs", path.wrap(`${kind} DB [z] {\n  label "Z"\n}\n`));
      await fs.writeFile("/p/x.krs", path.wrap(`${kind} DB [x] {\n  label "X"\n}\n`));
      const { krsFile } = await new ImportResolver(fs).resolve("/p/index.krs");
      expect(path.find(krsFile, kind)).toMatchObject({ label: "X", tags: ["x", "z"] });
    }
  });

  it("reports the reopen and the leaf both declare as info, and nothing louder", async () => {
    const { diagnostics } = await merged();
    expect(diagnostics.filter((d) => d.severity !== "info")).toEqual([]);
    expect(
      diagnostics.filter((d) => d.code === "infra-leaf-redeclared-silently").map((d) => d.params),
    ).toEqual([expect.objectContaining({ leafId: "shared" })]);
  });
});
