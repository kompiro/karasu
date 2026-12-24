import { describe, it, expect } from "vitest";
import type { Diagnostic, KrsFile, KrsNode } from "../types/ast";
import { ImportResolver } from "./import-resolver";
import { InMemoryFileSystemProvider } from "./in-memory-provider";
import { topLevelHomes } from "./merge-identity";

// What an import does when the model already holds a node with the same id
// (#4048, TPL-4048). Three things have to hold for every pair of import forms,
// in both orders:
//
//   lost       a node that arrived and is not in the merged model has a
//              diagnostic on it or on one of its ancestors
//   order      swapping the import lines does not change whether something
//              collides, nor, where nothing does, the nodes and the diagnostics
//   doubled    one declaration is at one place once
//
// And one that holds for every import: what a file was resolved to stays as it
// is, whoever imports it later (TPL-3847). A merge that writes into it breaks
// `leaked`.
//
// `BY_DESIGN` lists the pairs that break one of them on purpose. A pair listed
// there has to still break it.
//
// Not compared: which declaration's `label`, tags, facets and boundaries win.
// The files the entry imports are at the same distance from it, so even the
// `label` of a `system` goes by the order of the lines there (#3809, #4070).

type Files = Record<string, string>;

interface Outcome {
  /** `path kind`, one entry per node, so two nodes at one path count twice. */
  nodes: string[];
  /** Edges, and nodes without children, as `path @file:line` (`path system @file:line`): told apart by declaration. */
  leaves: Set<string>;
  /** Declarations that are at one path more than once. */
  doubled: string[];
  /** `code id`, once each. */
  diagnostics: string[];
  collides: boolean;
  /** The imported files whose own model this import changed. */
  leaked: string[];
}

const COLLISIONS = new Set(["duplicate-node-in-system", "duplicate-node-id-parent"]);
/** The codes that say a node was left out. An infra reopen's info does not: it merges. */
const REPORTS_LOSS = new Set([
  ...COLLISIONS,
  "infra-leaf-redeclared-silently",
  "import-target-not-placed",
]);

/** The id a diagnostic is about. */
function subject({ params }: Diagnostic): string {
  const p = params as Record<string, unknown>;
  return String(p.leafId ?? p.nodeId ?? p.blockId ?? p.serviceId ?? p.id ?? "");
}

function walk(file: KrsFile, visit: (path: string[], node: KrsNode) => void): void {
  const down = (node: KrsNode, above: string[]): void => {
    const path = [...above, node.id];
    visit(path, node);
    for (const child of node.children) down(child, path);
  };
  for (const roots of topLevelHomes(file).values()) for (const root of roots) down(root, []);
}

/** Every node with what it says of itself, to tell whether a model was written into. */
function fingerprint(file: KrsFile): string {
  const lines: string[] = [];
  walk(file, (path, node) => {
    const { label, tags, annotations, properties, boundaries, facets, loc } = node;
    const edges = node.edges.map((e) => [e.from, e.to, e.label, e.loc.start.line]);
    const scoped = boundaries?.map((b) => [b.id, b.loc.start.line]);
    const says = [label, tags, annotations, properties, edges, scoped, facets];
    lines.push(`${path.join(".")} @${loc.file}:${loc.start.line} ${JSON.stringify(says)}`);
  });
  return lines.join("\n");
}

async function resolveEntry(files: Files, entry: string) {
  const fs = new InMemoryFileSystemProvider();
  for (const [name, source] of Object.entries(files)) await fs.writeFile(`/p/${name}`, source);
  const merging = new ImportResolver(fs);
  const resolved = await merging.resolve(`/p/${entry}`);
  // The lists of a reopened block are put together for the entry only. Those of
  // the others are put together here, to compare them with the file on its own.
  const cache = merging["resolvedCache"];
  for (const file of cache.values()) merging["arrival"].gatherLists(file);
  return { ...resolved, cache };
}

/** What each file resolves to as the entry, kept per set of sources: few are distinct. */
const resolvedAlone = new Map<string, Promise<string>>();

function fingerprintAlone(files: Files, entry: string): Promise<string> {
  const { "index.krs": _index, ...imported } = files;
  const key = `${entry}\n${JSON.stringify(imported)}`;
  const known =
    resolvedAlone.get(key) ?? resolveEntry(imported, entry).then((r) => fingerprint(r.krsFile));
  resolvedAlone.set(key, known);
  return known;
}

async function resolve(files: Files): Promise<Outcome> {
  const { krsFile, diagnostics, cache } = await resolveEntry(files, "index.krs");
  const leaked: string[] = [];
  for (const [path, file] of cache) {
    const name = path.replace("/p/", "");
    if (name !== "index.krs" && fingerprint(file) !== (await fingerprintAlone(files, name)))
      leaked.push(name);
  }
  const nodes: string[] = [];
  const declarations: string[] = [];
  const leaves = new Set<string>();
  walk(krsFile, (path, node) => {
    const at = `${path.join(".")} @${node.loc.file}:${node.loc.start.line}`;
    nodes.push(`${path.join(".")} ${node.kind}`);
    declarations.push(at);
    if (node.children.length === 0) {
      leaves.add(node.kind === "system" ? at.replace(" @", " system @") : at);
    }
    for (const { from, to, loc } of node.edges) {
      const edge = `${path.join(".")} @${loc.file}:${loc.start.line} ${from}->${to}`;
      nodes.push(`${path.join(".")} ${from}->${to}`);
      declarations.push(edge);
      leaves.add(edge);
    }
  });
  return {
    nodes: nodes.sort(),
    leaves,
    doubled: declarations.filter((d, i) => declarations.indexOf(d) !== i),
    diagnostics: [...new Set(diagnostics.map((d) => `${d.code} ${subject(d)}`))].sort(),
    collides: diagnostics.some((d) => COLLISIONS.has(d.code)),
    leaked,
  };
}

/**
 * The leaves of `arrived` that `merged` neither holds nor reports on the way to
 * them. A service without content is there when any service is, and a system
 * without children when that system is: it gets those of the other files.
 */
function lost(arrived: Iterable<string>, merged: Outcome): string[] {
  const reported = new Set(
    merged.diagnostics
      .map((d) => d.split(" "))
      .flatMap(([c, id]) => (REPORTS_LOSS.has(c) ? [id] : [])),
  );
  return [...arrived].filter(
    (leaf) =>
      !merged.leaves.has(leaf) &&
      !(leaf.includes(" system @") && merged.nodes.includes(`${leaf.split(" ")[0]} system`)) &&
      !(
        /@\/p\/(empty|index)[^>]*$/.test(leaf) &&
        merged.nodes.includes(`${leaf.split(" ")[0]} service`)
      ) &&
      !leaf
        .split(" ")[0]
        .split(".")
        .some((id) => reported.has(id)),
  );
}

/** When a statement's nodes are placed: bare ids after the rest (#4047), in the order of the lines. */
function turn(line: string): number {
  const id = /{ (\w+) }/.exec(line)?.[1];
  return id === undefined || id === "S" ? 0 : 1;
}

type Broken = "lost" | "order" | "doubled" | "leaked";

/** Which of the three `statements` break, over every order in `orders`. */
async function check(
  files: Files,
  own: string,
  statements: readonly string[],
  orders: readonly (readonly number[])[],
  alone = own,
): Promise<Broken[]> {
  // `own` comes at the same line however many statements there are: the line is
  // part of what tells its nodes apart.
  const index = (lines: readonly string[], entry: string) => ({
    ...files,
    "index.krs": lines.join("\n") + "\n".repeat(statements.length - lines.length) + entry,
  });
  const each = await Promise.all(statements.map((s) => resolve(index([s], alone))));
  const imported = each.flatMap((o) => [...o.leaves].filter((l) => !l.includes("@/p/index.krs")));
  const arrived = new Set([...imported, ...(await resolve(index([""], own))).leaves]);
  // What is placed first stays, whatever collides with it later: the first line,
  // or the first that is not a bare id (#4047). A report names an id both sides
  // have, so it cannot excuse the loss of the first one.
  const first = await Promise.all(statements.map((s) => resolve(index([s], own))));
  const outcomes = await Promise.all(
    orders.map((order) =>
      resolve(
        index(
          order.map((i) => statements[i]),
          own,
        ),
      ),
    ),
  );
  const broken = new Set<Broken>();
  for (const [i, outcome] of outcomes.entries()) {
    if (lost(arrived, outcome).length > 0) broken.add("lost");
    const [placedFirst] = [...orders[i]].sort((x, y) => turn(statements[x]) - turn(statements[y]));
    if (lost(first[placedFirst].leaves, { ...outcome, diagnostics: [] }).length > 0) {
      broken.add("lost");
    }
    if (outcome.doubled.length > 0) broken.add("doubled");
    if (outcome.leaked.length > 0) broken.add("leaked");
    const same = outcome.collides
      ? outcomes[0].collides
      : !outcomes[0].collides &&
        outcome.nodes.join() === outcomes[0].nodes.join() &&
        outcome.diagnostics.join() === outcomes[0].diagnostics.join();
    if (!same) broken.add("order");
  }
  return [...broken].sort();
}

const OWN = `\nsystem S {\n  service Own {}\n}\n`;

// ─── Every pair of forms ─────────────────────────────────────────────────────

/** Two files that declare the same ids, each with a part of its own. */
const LIBS: Files = {
  "a.krs": `system S {
  service Api {
    domain Order {
      usecase Place {}
      usecase Cancel {}
    }
    domain Catalog {}
    Api -> Mail "sends a"
  }
  database DB {
    table users {}
    table items {}
    items -> users
  }
}
service Top {
  domain Pay {}
  domain Bill {}
  Top -> Bank "pays a"
}
domain Dom {
  usecase Run {}
  usecase Stop {}
}
database Infra {
  table logs {}
  table jobs {}
}
`,
  "b.krs": `system S {
  service Api {
    domain Order {
      usecase Refund {}
    }
    domain Stock {}
    Api -> Queue "sends b"
  }
  database DB {
    table users {}
    table carts {}
    carts -> users
  }
}
service Top {
  domain Pay {}
  domain Tax {}
  Top -> Office "pays b"
}
domain Dom {
  usecase Run {}
  usecase Wait {}
}
database Infra {
  table logs {}
  table runs {}
}
`,
  // The same ids with nothing in them: "defined elsewhere" (ADR-412).
  "empty.krs": `system S {
  service Api {}
}
service Top {}
`,
  "empty2.krs": `system S {
  service Api {}
}
service Top {}
`,
  // A definition at the top level of a service other files put in a system.
  "def.krs": `service Api {
  domain Def {}
}
`,
  // The same id on another kind.
  "kind.krs": `system S {
  client Api {}
}
client Top {}
`,
};

/** Every way to name something both files declare; `*` is the whole file. */
const FORMS = [
  "*",
  "S",
  "Api",
  "S.Api",
  "S.Api.Order",
  "DB",
  "S.DB",
  "S.DB.users",
  "Top",
  "Top.Pay",
  "Dom.Run",
  "Infra.logs",
] as const;

/** What only one of the files declares, named by the same paths a level further down. */
const PARTS: Record<"a" | "b", readonly string[]> = {
  a: ["S.Api.Order.Place", "S.Api.Catalog", "S.DB.items", "Top.Bill", "Dom.Stop", "Infra.jobs"],
  b: ["S.Api.Order.Refund", "S.Api.Stock", "S.DB.carts", "Top.Tax", "Dom.Wait", "Infra.runs"],
};

function statement(form: string, file: string): string {
  return form === "*" ? `import "./${file}.krs"` : `import { ${form} } from "./${file}.krs"`;
}

const BOTH_ORDERS = [
  [0, 1],
  [1, 0],
];

/**
 * Entries that already hold the ids the files declare, as the diagram's own
 * author writes them. What the entry itself keeps out counts as lost too, so
 * each statement is first tried with {@link OWN}; `alone` where an entry moves
 * what arrives to another place.
 */
const ENTRIES: Record<string, { own: string; alone?: string; forms: string[] }> = {
  "names Top": { own: `\nservice Top {}\n`, forms: ["*", "Top", "Top.Pay", "Top.Bill"] },
  "names Top in S": {
    own: `\nsystem S {\n  service Top {}\n}\nsystem T {\n  service Top {}\n}\n`,
    alone: `\nsystem S {\n  service Top {}\n}\nsystem T {\n  service Top {}\n}\n`,
    forms: ["*", "Top", "Top.Pay", "Top.Bill"],
  },
  "names Api in S": {
    own: `\nsystem S {\n  service Api {}\n}\n`,
    forms: ["*", "S", "Api", "S.Api", "S.Api.Order.Place"],
  },
  "has its own Api": {
    own: `\nsystem S {\n  service Api {\n    domain Mine {}\n  }\n}\n`,
    forms: ["*", "S", "S.Api", "S.Api.Order.Place"],
  },
  "has its own Top": {
    own: `\nservice Top {\n  domain Own {}\n}\n`,
    forms: ["*", "Top", "Top.Pay", "Top.Bill"],
  },
  // Another kind at the id: nothing may go into it, or beside it.
  "has a client Api": {
    own: `\nsystem S {\n  client Api {}\n}\n`,
    forms: ["*", "S", "Api", "S.Api", "S.Api.Order.Place"],
  },
  "points at its client Top": {
    own: `\nsystem S {\n  client Top {}\n  client Web {}\n  Web -> Top\n}\n`,
    forms: ["Top"],
  },
};
/** `a`'s paths and what `b` calls the part only it has. */
const IN_B: Record<string, string> = {
  "Top.Bill": "Top.Tax",
  "S.Api.Order.Place": "S.Api.Order.Refund",
};

interface Row {
  name: string;
  statements: string[];
  files: Files;
  own?: string;
  alone?: string;
}

function rows(): Row[] {
  const out: Row[] = [];
  const formsOf = (lib: "a" | "b") => [...FORMS, ...PARTS[lib]];
  // One declaration arriving twice: directly, and as another file re-exports it.
  for (const [i, one] of formsOf("a").entries()) {
    for (const two of formsOf("a").slice(i)) {
      out.push({
        name: `a:${one} + a:${two}`,
        statements: [statement(one, "a"), statement(two, "a")],
        files: LIBS,
      });
    }
    for (const two of formsOf("a")) {
      out.push({
        name: `a:${one} + (a:${two} re-exported)`,
        statements: [statement(one, "a"), `import "./barrel.krs"`],
        files: { ...LIBS, "barrel.krs": statement(two, "a") + OWN.replace("Own", "Barrel") },
      });
    }
  }
  // The same with a service that has nothing in it, and a part the other file gives it.
  for (const one of ["*", "S", "S.Api", "Top"]) {
    for (const two of ["*", "S", "Top"]) {
      for (const part of ["S.Api.Stock", "Top.Tax"]) {
        out.push({
          name: `empty:${one} + (empty:${two} with b:${part})`,
          statements: [statement(one, "empty"), `import "./barrel.krs"`],
          files: { ...LIBS, "barrel.krs": `${statement(two, "empty")}\n${statement(part, "b")}\n` },
        });
      }
    }
  }
  // Two declarations.
  for (const one of formsOf("a")) {
    for (const two of formsOf("b")) {
      out.push({
        name: `a:${one} + b:${two}`,
        statements: [statement(one, "a"), statement(two, "b")],
        files: LIBS,
      });
    }
    for (const other of ["empty", "kind"]) {
      for (const two of ["*", "S", "Api", "S.Api", ...(other === "empty" ? ["Top"] : [])]) {
        out.push({
          name: `a:${one} + ${other}:${two}`,
          statements: [statement(one, "a"), statement(two, other)],
          files: LIBS,
        });
      }
    }
  }
  for (const [entry, { own, alone, forms }] of Object.entries(ENTRIES)) {
    for (const one of forms) {
      for (const two of forms) {
        for (const lib of ["a", "b"]) {
          const second = (lib === "b" && IN_B[two]) || two;
          out.push({
            name: `${entry}: a:${one} + ${lib}:${second}`,
            statements: [statement(one, "a"), statement(second, lib)],
            files: LIBS,
            own,
            alone,
          });
        }
      }
    }
  }
  // Two files that each put a part of another declaration into one empty service.
  out.push({
    name: "(empty:* with a:Top.Bill) + empty:* with b:Top.Tax",
    statements: [`import "./barrel-a.krs"`, `import "./barrel-b.krs"`],
    files: {
      ...LIBS,
      "barrel-a.krs": `${statement("*", "empty")}\n${statement("Top.Bill", "a")}\n`,
      "barrel-b.krs": `${statement("*", "empty")}\n${statement("Top.Tax", "b")}\n`,
    },
  });
  // The definition that completes a service the system names, with a part of
  // another declaration, or with another declaration without content. `barrel`
  // re-exports the part, so it arrives on a block another file made.
  for (const [two, barrel] of [
    ["b:S.Api"],
    ["b:S.Api.Stock"],
    ["b:S.Api.Order.Refund"],
    ["empty:*"],
    ["empty:S.Api"],
    ["barrel:*", `import { S.Api.Stock } from "./b.krs"\n`],
    [
      "barrel:S.Api",
      `import { S.Api.Stock } from "./b.krs"\nimport { S.Api } from "./empty.krs"\n`,
    ],
    ["barrel:S.Api", `import { S.Api.Stock } from "./b.krs"\nimport { Api } from "./def.krs"\n`],
  ]) {
    const { own } = ENTRIES["names Api in S"];
    const [file, form] = two.split(":");
    out.push({
      name: `names Api in S: def:Api + ${two}${barrel ? ` (${barrel.trim().replace(/\n/g, ", ")})` : ""}`,
      statements: [statement("Api", "def"), statement(form, file)],
      files: { ...LIBS, ...(barrel ? { "barrel.krs": barrel } : {}) },
      own,
      alone: own,
    });
  }
  for (const one of ["*", "S", "Api", "S.Api", "Top"]) {
    for (const two of ["*", "S", "Api", "S.Api", "Top"]) {
      out.push({
        name: `empty:${one} + empty2:${two}`,
        statements: [statement(one, "empty"), statement(two, "empty2")],
        files: LIBS,
      });
    }
  }
  return out;
}

function checkRow({ files, own = OWN, alone = OWN, statements }: Row): Promise<Broken[]> {
  return check(files, own, statements, BOTH_ORDERS, alone);
}

/**
 * Sharing only a declaration without content does not make two top-level nodes
 * the same (#4048), so it is drawn once with each definition.
 */
const BY_DESIGN = new Map<string, Broken[]>([
  ["(empty:* with a:Top.Bill) + empty:* with b:Top.Tax", ["doubled"]],
]);

describe("every pair of import forms, in both orders (TPL-4048)", () => {
  const all = rows();

  it("every BY_DESIGN entry names a row", () => {
    const names = new Set(all.map((r) => r.name));
    expect([...BY_DESIGN.keys()].filter((name) => !names.has(name))).toEqual([]);
  });

  // Each form has to bring something, or its rows compare nothing.
  const imports = [...new Set(all.flatMap((r) => r.statements))].filter(
    (s) => !s.includes("barrel"),
  );
  it.each(imports)("%s brings a node", async (s) => {
    const { nodes, diagnostics } = await resolve({ ...LIBS, "index.krs": s + OWN });
    expect(nodes.length).toBeGreaterThan(2);
    expect(diagnostics.filter((d) => d.startsWith("import-"))).toEqual([]);
  });

  it.each(all)("$name", async (row) => {
    expect(await checkRow(row)).toEqual(BY_DESIGN.get(row.name) ?? []);
  });
});

describe("every pair of import forms, into a file without their system (#4047)", () => {
  const own = `\nsystem Elsewhere {\n  service Own {}\n}\n`;
  const pairs = rows().filter((row) => row.own === undefined);

  it.each(pairs)("$name", async (row) => {
    expect(await checkRow({ ...row, own, alone: own })).toEqual(BY_DESIGN.get(row.name) ?? []);
  });
});

// ─── Three imports, in every order ───────────────────────────────────────────

/** Mulberry32: the same models on every run. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALL_ORDERS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

/**
 * Two declaring files, two barrels that each import parts of them, and three
 * import statements for the entry. The declaring files share the ids of the
 * blocks and name their own parts apart, so a path names something only one file
 * declares. `empty.krs` declares the services without content, which collides
 * with nothing. With `topInSystem` the system has a service `Top` as well. With
 * `shared` both files use some ids for parts of their own, at times on another
 * kind, and the blocks they both declare are named too.
 */
function generate(
  next: () => number,
  { topInSystem = false, shared = false } = {},
): { files: Files; statements: string[] } {
  const chance = (p: number) => next() < p;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
  const files: Files = {};
  const paths: { file: string; path: string }[] = [];
  for (const own of [0, 1]) {
    const file = `f${own}`;
    const n = shared && chance(0.5) ? "" : own;
    const other = shared && own === 1 && chance(0.5);
    const [web, usecase] = other ? ["client", "entity"] : ["service", "usecase"];
    if (shared) {
      for (const path of ["Api", "S.Api", "S.Api.Order", "DB", "S.DB"]) paths.push({ file, path });
    }
    const part = (path: string, source: string) => {
      paths.push({ file, path });
      return source;
    };
    const some = (parts: (() => string)[]) => parts.map((p) => (chance(0.7) ? p() : "")).join("");
    files[`${file}.krs`] = [
      `system S {\n`,
      topInSystem ? `service Top {\n${part(`S.Top.E${n}`, `domain E${n} {}\n`)}}\n` : "",
      some([
        () =>
          `service Api {\n${part(`S.Api.A${n}`, `domain A${n} {}\n`)}${some([
            () => part(`S.Api.B${n}`, `domain B${n} {}\n`),
            () =>
              `domain Order {\n${part(`S.Api.Order.U${n}`, `${usecase} U${n} {}\n`)}${part(`S.Api.Order.V${n}`, `usecase V${n} {}\n`)}}\n`,
          ])}}\n`,
        () => part(`S.Web${n}`, `${web} Web${n} {${other ? "" : `\ndomain W${n} {}\n`}}\n`),
        () =>
          `database DB {\n${part(`S.DB.t${n}`, `table t${n} {}\n`)}${part(`S.DB.u${n}`, `table u${n} {}\n`)}}\n`,
      ]),
      `}\n`,
      some([
        () =>
          `service Top {\n${part(`Top.C${n}`, `domain C${n} {}\n`)}${part(`Top.D${n}`, `domain D${n} {}\n`)}}\n`,
        () =>
          `domain Dom {\n${part(`Dom.X${n}`, `usecase X${n} {}\n`)}${part(`Dom.Y${n}`, `usecase Y${n} {}\n`)}}\n`,
        () => `database Infra {\n${part(`Infra.l${n}`, `table l${n} {}\n`)}}\n`,
      ]),
    ].join("");
  }
  files["empty.krs"] = `system S {\nservice Api [named] {}\n}\nservice Top {}\n`;
  const fromDeclaring = (): string => {
    if (chance(0.2)) return statement(pick(["*", "S", "S.Api", "Top"]), "empty");
    if (chance(0.5)) return statement(pick(["*", "S", "Top"]), pick(["f0", "f1"]));
    const { file, path } = pick(paths);
    return statement(path, file);
  };
  // What a barrel does not hold draws the same error in every order.
  const fromBarrel = (barrels: readonly string[]): string =>
    statement(pick(["*", "*", "S", "Top", pick(paths).path]), pick(barrels));
  files["x.krs"] = `${fromDeclaring()}\n${fromDeclaring()}\n`;
  files["y.krs"] = `${chance(0.3) ? fromBarrel(["x"]) : fromDeclaring()}\n${fromDeclaring()}\n`;
  const statements = [0, 1, 2].map(() => (chance(0.5) ? fromDeclaring() : fromBarrel(["x", "y"])));
  return { files, statements };
}

// One of these takes 3 to 6 s in CI, past the default limit of 5 s (#4128).
describe("three imports in every order, generated (TPL-4048)", { timeout: 30_000 }, () => {
  const NAMES = `\nsystem S {\n  service Api {}\n}\nservice Top {}\n`;

  it.each([
    ["an entry of its own", OWN, {}],
    ["an entry that names the services", NAMES, {}],
    ["an entry of its own, ids both files use", OWN, { shared: true }],
    [
      "an entry without their system, ids both files use",
      `\nsystem Elsewhere {\n  service Own {}\n}\n`,
      { shared: true, withoutSystem: true },
    ],
    ["an entry that names the services, ids both files use", NAMES, { shared: true }],
    [
      "two systems that name a service, ids both files use",
      ENTRIES["names Top in S"].own,
      { shared: true, topInSystem: true },
    ],
  ])("nothing is lost, doubled, or decided by the order, %s", async (_name, own, options) => {
    const next = random("shared" in options ? 4044 : 4048);
    const models = Array.from({ length: 500 }, () => generate(next, options));
    // The two systems decide where `Top` goes, so there it is tried with them.
    // Without the system, what a line alone brings is told by the same entry.
    const alone = "topInSystem" in options || "withoutSystem" in options ? own : OWN;
    const failures: unknown[] = [];
    let colliding = 0;
    for (const { files, statements } of models) {
      const broken = await check(files, own, statements, ALL_ORDERS, alone);
      if (broken.length > 0) failures.push({ broken, files, statements });
      const { collides } = await resolve({ ...files, "index.krs": statements.join("\n") + own });
      if (collides) colliding++;
    }
    expect(failures).toEqual([]);
    // Both halves of the rule are exercised: models that fit, and that collide.
    expect(colliding).toBeGreaterThan(25);
    expect(colliding).toBeLessThan(models.length / 2);
  });

  it("no imported file is written into, also where services are completed (TPL-3847)", async () => {
    const next = random(3847);
    const leaks: unknown[] = [];
    for (let i = 0; i < 1000; i++) {
      const { files, statements } = generate(next, { topInSystem: true });
      const { leaked } = await resolve({
        ...files,
        "index.krs": statements.join("\n") + ENTRIES["names Top in S"].own,
      });
      if (leaked.length > 0) leaks.push({ leaked, files, statements });
    }
    expect(leaks).toEqual([]);
  });
});

describe("a definition and what asks for it, all named by their ids (#4047)", () => {
  // `S` asks for `Api` only once a bare id has brought a child or an edge into it.
  const files: Files = {
    "web.krs": `system S {\n  service Web {}\n}\n`,
    "asks.krs": `system S {\n  service Api {}\n  client App {}\n  App -> Api\n}\n`,
    "calls.krs": `system S {\n  service Web {}\n  Web -> Api\n}\n`,
    "def.krs": `service Api {\n  domain Pay {}\n}\n`,
  };
  it.each([
    ["the service without content", statement("Api", "asks")],
    ["an edge to it, with the service it is from", statement("Web", "calls")],
  ])("the definition goes into the system in every order: %s", async (_name, asks) => {
    const statements = [`import { S.Web } from "./web.krs"`, asks, statement("Api", "def")];
    const outcomes = await Promise.all(
      ALL_ORDERS.map((order) =>
        resolve({ ...files, "index.krs": order.map((i) => statements[i]).join("\n") }),
      ),
    );
    for (const { nodes, diagnostics } of outcomes) {
      expect(nodes).toContain("S.Api.Pay domain");
      expect(nodes).not.toContain("Api service");
      expect(diagnostics).toEqual([]);
    }
    expect(new Set(outcomes.map((o) => o.nodes.join("\n"))).size).toBe(1);
  });
});

// ─── A bare id without a system to go to ─────────────────────────────────────

/**
 * Whether the bare-id import `named`, one of `lines`, should be reported: the
 * entry its message gives, added as a last line, would still bring something in
 * or collide with something new.
 */
async function bringsNothing(files: Files, lines: readonly string[], named: string) {
  const id = /{ (\w+) }/.exec(named)?.[1];
  const outcome = async (all: readonly string[]) => {
    const source = { ...files, "index.krs": all.join("\n") };
    const { krsFile, diagnostics } = await resolveEntry(source, "index.krs");
    const collisions = diagnostics
      .filter((d) => COLLISIONS.has(d.code))
      .map((d) => subject(d))
      .sort();
    // Not which file a node is from: another file's says the same or collides.
    const says = fingerprint(krsFile).replace(/ @\S+(?= \[)/g, "");
    return { collisions, diagnostics, says: says.split("\n").sort() };
  };
  const once = await outcome(lines);
  const again = await outcome([...lines, named.replace(`{ ${id} }`, `{ S.${id} }`)]);
  const inModel = (o: typeof once) => JSON.stringify([o.says, [...new Set(o.collisions)]]);
  return {
    expected: inModel(once) !== inModel(again),
    collides: once.collisions.includes(String(id)),
    // Another line, also one in a file it imports, can be reported for its own sake.
    reported: once.diagnostics.some(
      ({ code, loc }) =>
        code === "import-target-not-placed" &&
        loc?.file === "/p/index.krs" &&
        loc.start.line === lines.indexOf(named) + 1,
    ),
  };
}

describe("a bare-id import into a file without its system (#4047)", { timeout: 30_000 }, () => {
  const others = new Set([
    ...rows().flatMap((r) => (r.own === undefined ? r.statements : [])),
    statement("*", "copy"),
    statement("S.Api", "copy"),
    ...["says", "bounded"].flatMap((f) => [statement("*", f), statement("S.Api", f)]),
    statement("S.Api.Order", "bounded"),
    statement("S.DB", "says"),
  ]);
  const files: Files = {
    ...LIBS,
    "barrel.krs": statement("S.Api.Stock", "b") + OWN.replace("Own", "Barrel"),
    // What a declaration says besides its children, with and without content.
    "says.krs": `system S {
  service Api [external] @deprecated { facets pii }
  database DB {
    facets pii
    table users {}
  }
}
`,
    "bounded.krs": `system S {
  service Api [legacy] {
    facets pci
    domain Order {}
    boundary Core { contains Order }
    Api -> Web
  }
  client Web {}
  Web -> Api
}
`,
    "copy.krs": `${statement("*", "a")}\nsystem S {\n  service Api {}\n}\n`,
  };
  const pairs = ["a", "b", "empty", "kind", "says", "bounded"].flatMap((lib) =>
    (["a", "b", "says"].includes(lib) ? ["Api", "DB"] : ["Api"]).flatMap((id) =>
      [...others]
        // This one has nothing to say, but as the last line it would take from the
        // place the tags it has from its declaration.
        .filter((other) => !(lib === "empty" && other === statement("S.Api.Order", "bounded")))
        .map((other) => [statement(id, lib), other] as const),
    ),
  );

  it.each(pairs)("%s with %s: reported exactly where it is missing", async (named, other) => {
    for (const lines of [
      [named, other],
      [other, named],
    ]) {
      const { expected, reported } = await bringsNothing(files, lines, named);
      expect({ lines, reported }).toEqual({ lines, reported: expected });
    }
  });

  it("is reported exactly where it is missing, among generated imports", async () => {
    const next = random(4047);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
    const failures: unknown[] = [];
    const seen = { reported: 0, silent: 0 };
    for (let i = 0; i < 1500; i++) {
      const { files: made, statements } = generate(next, { shared: i % 2 === 0 });
      const ids = ["Api", "DB", "Web0", "Web1", "Web"];
      const named = statement(pick(ids), pick(["f0", "f1", "x", "y", "empty"]));
      const alone = await resolve({ ...made, "index.krs": named });
      if (alone.diagnostics.some((d) => d.startsWith("import-id-not-found"))) continue;
      const lines = [named, ...statements.slice(0, 1 + (i % 3))];
      const { expected, reported, collides } = await bringsNothing(made, lines, named);
      // Where a later line's copy of it collided, an error says that it is missing.
      if (collides) continue;
      if (expected !== reported) failures.push({ expected, reported, made, lines });
      seen[reported ? "reported" : "silent"]++;
    }
    expect(failures).toEqual([]);
    expect(seen.reported).toBeGreaterThan(100);
    expect(seen.silent).toBeGreaterThan(100);
  });
});
