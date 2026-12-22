import { describe, it, expect } from "vitest";
import type { KrsFile, KrsNode } from "../types/ast";
import { ImportResolver } from "./import-resolver";
import { InMemoryFileSystemProvider } from "./in-memory-provider";

// Two declarations that cannot be one are reported whichever import form brings
// the second, and siblings have unique ids whatever their kind (#4044, TPL-4048).
// `import-arrival.test.ts` goes through the pairs of forms; these are the shapes
// on their own, with what stays in the model.

/** `kind id { child id, … }`, one line per node that has children or stands alone. */
function outline(nodes: readonly KrsNode[]): string[] {
  return nodes.map((n) => {
    const inner = outline(n.children);
    return `${n.kind} ${n.id}${inner.length > 0 ? ` { ${inner.join(", ")} }` : ""}`;
  });
}

async function project(files: Record<string, string>) {
  const fs = new InMemoryFileSystemProvider();
  for (const [name, source] of Object.entries(files)) await fs.writeFile(`/p/${name}`, source);
  const { krsFile, diagnostics } = await new ImportResolver(fs).resolve("/p/index.krs");
  return {
    systems: outline(krsFile.systems),
    services: outline(krsFile.services),
    tags: krsFile.systems.map((s) => s.children.flatMap((c) => c.tags)),
    reports: diagnostics
      .filter((d) => d.code !== "service-outside-system")
      .map((d) => [d.code, d.params]),
    files: diagnostics.map((d) => d.loc?.file),
    lines: diagnostics.map((d) => d.loc?.start.line),
  };
}

const inSystem = (nodeId: string, systemId = "S") => [
  "duplicate-node-in-system",
  { nodeId, systemId },
];
const below = (nodeId: string) => ["duplicate-node-id-parent", { nodeId }];

const orders = (a: string, b: string) => [
  ["as listed", `${a}\n${b}\n`, "first"] as const,
  ["reversed", `${b}\n${a}\n`, "second"] as const,
];

describe("naming another declaration of a node that is there (#4044)", () => {
  const one = `system S {\n  service Api {\n    domain Order {}\n  }\n}\n`;
  const two = `system S {\n  service Api {\n    domain Pay {}\n  }\n}\n`;

  it.each([
    ...orders(`import "./one.krs"`, `import { S.Api } from "./two.krs"`),
    ...orders(`import { S.Api } from "./one.krs"`, `import { S.Api } from "./two.krs"`),
    ...orders(`import "./one.krs"`, `import { S } from "./two.krs"`),
  ])("is an error, and the first stays, %s", async (_name, index, first) => {
    const { systems, reports } = await project({
      "index.krs": index,
      "one.krs": one,
      "two.krs": two,
    });
    const kept = first === "first" ? "Order" : "Pay";
    expect(systems).toEqual([`system S { service Api { domain ${kept} } }`]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  // The author has to find the declaration to rename: the one that is not drawn.
  it.each([
    ["the whole file", `import "./one.krs"\nimport "./two.krs"\n`, "/p/two.krs", 2],
    ["its system", `import "./one.krs"\nimport { S } from "./two.krs"\n`, "/p/two.krs", 2],
    ["its path", `import "./two.krs"\nimport { S.Api } from "./one.krs"\n`, "/p/one.krs", 2],
    ["its bare id", `import { Api } from "./two.krs"\n${one}`, "/p/two.krs", 2],
    [
      "a path through another kind",
      `import { S.Api.Order } from "./one.krs"\nsystem S {\n  client Api {}\n}\n`,
      "/p/one.krs",
      2,
    ],
    ["a top-level definition", `import { Api } from "./top.krs"\n${one}`, "/p/top.krs", 1],
    [
      "a declaration another file fills",
      `import "./one.krs"\nimport { S.Api } from "./filled.krs"\n`,
      "/p/top.krs",
      1,
    ],
  ])("the error points at the declaration left out, by %s", async (_name, index, file, line) => {
    const { reports, files, lines } = await project({
      "index.krs": index,
      "one.krs": one,
      "two.krs": two,
      "top.krs": `service Api {\n  domain Top {}\n}\n`,
      "filled.krs": `import { Api } from "./top.krs"\nsystem S {\n  service Api {}\n}\n`,
    });
    expect(reports).toEqual([inSystem("Api")]);
    expect(files).toEqual([file]);
    expect(lines).toEqual([line]);
  });

  it("is an error by its bare id too, and is reported once however often it is named", async () => {
    const { systems, reports } = await project({
      "index.krs": `import { Api } from "./two.krs"\nimport { S.Api, Api } from "./two.krs"\n${one}`,
      "two.krs": two,
    });
    expect(systems).toEqual(["system S { service Api { domain Order } }"]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it("is an error on the node itself further down", async () => {
    const { systems, reports, files } = await project({
      "index.krs": `import { S.Api.Order } from "./two.krs"\n${one}`,
      "two.krs": one.replace("Order {}", "Order {\n      usecase Place {}\n    }"),
    });
    expect(systems).toEqual(["system S { service Api { domain Order } }"]);
    expect(reports).toEqual([below("Order")]);
    expect(files).toEqual(["/p/two.krs"]);
  });

  it.each([["DB"], ["S.DB"]])("merges an infra block, with an info, named %s", async (name) => {
    const { systems, reports } = await project({
      "index.krs": `import { ${name} } from "./two.krs"\nsystem S {\n  database DB {\n    table users {}\n  }\n}\n`,
      "two.krs": `system S {\n  database DB {\n    table carts {}\n  }\n}\n`,
    });
    expect(systems).toEqual(["system S { database DB { table users, table carts } }"]);
    expect(reports).toEqual([
      ["infra-redeclared-across-files", { blockId: "DB", blockKind: "database" }],
    ]);
  });

  // `third.krs` says nothing of either definition. Where it was read used to decide.
  it.each([["none"], ["first"], ["between"], ["last"]])(
    "is an error wherever a file that brings neither is read, %s",
    async (where) => {
      const third = (at: string) => (at === where ? `import "./third.krs"\n` : "");
      const { systems, reports } = await project({
        "index.krs": `${third("first")}import "./x.krs"\n${third("between")}import { S.Api } from "./y.krs"\n${third("last")}`,
        "x.krs": `import "./names1.krs"\nimport { Api } from "./order.krs"\n`,
        "y.krs": `import "./names2.krs"\nimport { Api } from "./pay.krs"\n`,
        "third.krs": `import "./names1.krs"\nimport "./names2.krs"\n`,
        "names1.krs": `system S {\n  service Api {}\n}\n`,
        "names2.krs": `system S {\n  service Api {}\n}\n`,
        "order.krs": `service Api {\n  domain Order {}\n}\n`,
        "pay.krs": `service Api {\n  domain Pay {}\n}\n`,
      });
      expect(systems).toEqual(["system S { service Api { domain Order } }"]);
      expect(reports).toEqual([inSystem("Api")]);
    },
  );
});

describe("another kind at the id (#4044)", () => {
  const service = `system S {\n  service Api {\n    domain Order {}\n  }\n}\n`;
  const client = `system S {\n  client Api {}\n}\n`;

  it.each([
    ...orders(`import { S.Api } from "./client.krs"`, `import { S.Api } from "./service.krs"`),
    // The path goes through `Api`, and stops there.
    ...orders(
      `import { S.Api } from "./client.krs"`,
      `import { S.Api.Order } from "./service.krs"`,
    ),
  ])("is an error under a system, %s", async (_name, index, first) => {
    const { systems, reports } = await project({
      "index.krs": index,
      "client.krs": client,
      "service.krs": service,
    });
    const kept = first === "first" ? "client Api" : "service Api { domain Order }";
    expect(systems).toEqual([`system S { ${kept} }`]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it.each(orders(`import "./a.krs"`, `import { S.Api.Order.Item } from "./b.krs"`))(
    "is an error further down, %s",
    async (_name, index, first) => {
      const holding = (item: string) =>
        `system S {\n  service Api {\n    domain Order {\n      ${item} Item {}\n    }\n  }\n}\n`;
      const { systems, reports } = await project({
        "index.krs": index,
        "a.krs": holding("usecase"),
        "b.krs": holding("entity"),
      });
      const kept = first === "first" ? "usecase" : "entity";
      expect(systems).toEqual([`system S { service Api { domain Order { ${kept} Item } } }`]);
      expect(reports).toEqual([below("Item")]);
    },
  );

  it("is an error in the file that puts the two together, whoever imports that file", async () => {
    const { systems, reports } = await project({
      "index.krs": `import "./barrel.krs"\nsystem S {\n  service Own {}\n}\n`,
      "barrel.krs": `import { X } from "./client.krs"\nsystem S {\n  service X {}\n}\n`,
      "client.krs": `system S {\n  client X {}\n}\n`,
    });
    expect(systems).toEqual(["system S { service Own, service X }"]);
    expect(reports).toEqual([inSystem("X")]);
  });

  const both = `import "./both.krs"\n`;
  const x = `import { S.X } from "./both.krs"\n`;
  const d = `import { S.X.D } from "./both.krs"\n`;

  it.each([
    [x],
    [x + x],
    [`import { X } from "./both.krs"\nsystem S {}\n`],
    [x + both + x],
    [d + x],
    [x + d],
    [d + both],
    [both + d],
    [`import "./barrel.krs"\n${x}system S {}\n`],
  ])("what one block declares twice stays, with its one report, after %j", async (index) => {
    const { systems, reports } = await project({
      "index.krs": index,
      "both.krs": `system S {\n  client X {}\n  service X {\n    domain D {}\n  }\n}\n`,
      "barrel.krs": `${both}system S {}\n`,
    });
    expect(systems).toHaveLength(1);
    expect(systems[0]).toMatch(
      /^system S \{ (client X, service X \{ domain D \}|service X \{ domain D \}, client X) \}$/,
    );
    expect(reports.filter(([code]) => code !== "import-target-ambiguous")).toEqual([below("X")]);
  });

  it("so does it where another file fills one of them", async () => {
    const { systems, reports } = await project({
      "index.krs": `import { S.X } from "./filled.krs"\n${both}`,
      "filled.krs": `${x}import { S.X } from "./content.krs"\n`,
      "both.krs": `system S {\n  client X {}\n  service X {}\n}\n`,
      "content.krs": `system S {\n  service X {\n    domain D {}\n  }\n}\n`,
    });
    expect(systems).toEqual(["system S { client X, service X { domain D } }"]);
    expect(reports.filter(([code]) => code !== "import-target-ambiguous")).toEqual([below("X")]);
  });

  it("so do two of one kind, and two further down", async () => {
    const twice = `service X {\n    domain A {\n      usecase P {}\n      entity P {}\n    }\n  }`;
    const { systems, reports } = await project({
      "index.krs": `import { S.X.A.P } from "./both.krs"\n${x}${x}`,
      "both.krs": `system S {\n  service X {\n    domain B {}\n  }\n  ${twice}\n}\n`,
    });
    expect(systems).toEqual([
      "system S { service X { domain A { usecase P, entity P } }, service X { domain B } }",
    ]);
    const codes = reports.filter(([code]) => code !== "import-target-ambiguous");
    expect(codes).toEqual([below("X"), below("P")]);
  });

  it("another file's nodes at that id collide with them", async () => {
    const two = `system S {\n  client X {}\n  service X {\n    domain D {}\n  }\n}\n`;
    const { systems, reports } = await project({
      "index.krs": `${x}import { S.X } from "./again.krs"\n`,
      "both.krs": two,
      "again.krs": two,
    });
    expect(systems).toEqual(["system S { client X, service X { domain D } }"]);
    expect(reports).toContainEqual(inSystem("X"));
  });

  it("and each of another file's two meets the one of its kind", async () => {
    const { systems } = await project({
      "index.krs": `${both}system S {\n  client X {}\n  service X {}\n}\n`,
      "both.krs": `system S {\n  client X {}\n  service X {\n    domain D {}\n  }\n}\n`,
    });
    expect(systems).toEqual(["system S { client X, service X { domain D } }"]);
  });

  // Both of these take about a second, and took most of a minute when looking
  // for a node read the children again each time. CI measures coverage, hence the room.
  it(
    "very many of them, named very many times, are merged in time",
    { timeout: 15_000 },
    async () => {
      const many = Array.from({ length: 1500 }, (_, i) => `service X {\n    domain D${i} {}\n  }`);
      const { systems } = await project({
        "index.krs": `import { ${Array(1500).fill("S.X").join(", ")} } from "./both.krs"\n`,
        "both.krs": `system S {\n  ${many.join("\n  ")}\n}\n`,
      });
      expect(systems[0].match(/service X/g)).toHaveLength(1500);
    },
  );

  it("so are very many ids declared twice, through many files", { timeout: 15_000 }, async () => {
    const ids = Array.from({ length: 4000 }, (_, i) => `  client X${i} {}\n  client X${i} {}`);
    const through = Array.from({ length: 400 }, (_, i) => `b${i}.krs`);
    const { systems } = await project({
      "index.krs": through.map((name) => `import "./${name}"\n`).join(""),
      "both.krs": `system S {\n${ids.join("\n")}\n}\n`,
      ...Object.fromEntries(through.map((name) => [name, `${both}system S {}\n`])),
    });
    expect(systems[0].match(/client X/g)).toHaveLength(8000);
  });

  it("two kinds one file declares itself each meet their own", async () => {
    const { systems, reports } = await project({
      "index.krs": `import "./both.krs"\nimport "./again.krs"\nsystem S {}\n`,
      "both.krs": `system S {\n  client X {}\n  service X {}\n}\n`,
      "again.krs": `import "./both.krs"\nsystem S {}\n`,
    });
    expect(systems).toEqual(["system S { client X, service X }"]);
    expect(reports).toEqual([below("X")]);
  });
});

describe("where a top-level definition goes (#4044, ADR-412, ADR-927)", () => {
  const files = {
    "api.krs": `service Api {\n  domain Order {}\n}\n`,
    "pay.krs": `service Api {\n  domain Pay {}\n}\n`,
  };
  const api = `import { Api } from "./api.krs"\n`;

  it("content a system has is not replaced, and the definition left out is an error", async () => {
    const { systems, services, reports } = await project({
      ...files,
      "index.krs": `${api}system S {\n  service Api {\n    domain Own {}\n  }\n}\n`,
    });
    expect(systems).toEqual(["system S { service Api { domain Own } }"]);
    expect(services).toEqual([]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it.each([
    ["", ""],
    [", which an edge points at", "  client Web {}\n  Web -> Api\n"],
  ])("a migration fills the new system and leaves the old one's service%s", async (_n, edge) => {
    const { systems, reports } = await project({
      ...files,
      "index.krs": `${api}system New {\n  service Api {}\n}\nsystem Legacy {\n  service Api {\n    domain Old {}\n  }\n${edge}}\n`,
    });
    expect(systems[0]).toBe("system New { service Api { domain Order } }");
    expect(systems[1]).toContain("service Api { domain Old }");
    expect(reports.map(([code]) => code)).toEqual(["node-id-multiple-locations"]);
  });

  it("a system that declares the service without content takes one definition, not two", async () => {
    const { systems, reports } = await project({
      ...files,
      "index.krs": `${api}import { Api } from "./pay.krs"\nsystem S {\n  service Api {}\n}\n`,
    });
    expect(systems).toEqual(["system S { service Api { domain Order } }"]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it("so do two systems that only point at it, and one report is enough", async () => {
    const { systems, reports } = await project({
      ...files,
      "index.krs": `${api}import { Api } from "./pay.krs"\nsystem S {\n  client W {}\n  W -> Api\n}\nsystem T {\n  client V {}\n  V -> Api\n}\n`,
    });
    expect(systems).toEqual([
      "system S { client W, service Api { domain Order } }",
      "system T { client V, service Api { domain Order } }",
    ]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it("a whole path counts as pointing at it", async () => {
    const { systems, reports } = await project({
      ...files,
      "index.krs": `${api}import { Api } from "./pay.krs"\nsystem S {\n  service A {}\n  A -> S.Api\n}\n`,
    });
    expect(systems).toEqual(["system S { service A, service Api { domain Order } }"]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it("without content it collides with no system's service, and reaches each", async () => {
    const fs = new InMemoryFileSystemProvider();
    const own = (id: string) => `system ${id} {\n  service Api {\n    domain Own {}\n  }\n}\n`;
    await fs.writeFile("/p/index.krs", `import { Api } from "./tags.krs"\n${own("S")}${own("T")}`);
    await fs.writeFile("/p/tags.krs", `service Api [external] {}\n`);
    const { krsFile, diagnostics } = await new ImportResolver(fs).resolve("/p/index.krs");
    expect(krsFile.systems.map((s) => s.children[0].tags)).toEqual([["external"], ["external"]]);
    expect(krsFile.services).toEqual([]);
    expect(diagnostics.map((d) => d.code)).toEqual(["node-id-multiple-locations"]);
  });

  // Filling a system does not stop it from asking: the next definition, or the
  // same one again, must not go to a system that did not ask.
  const pointing = `system S {\n  client W {}\n  W -> Api\n}\n`;
  const part = `import { T.Api.Part } from "./lib.krs"\n`;
  const lib = `system T {\n  service Api {\n    domain Part {}\n    domain Rest {}\n  }\n}\n`;

  const beside = [
    ["only parts", part, `system T {\n  client V {}\n}\n`, "client V, service Api { domain Part }"],
    [
      "a definition of its own",
      "",
      `system T {\n  service Api {\n    domain Own {}\n  }\n}\n`,
      "service Api { domain Own }",
    ],
  ];
  const pay = `import { Api } from "./pay.krs"\n`;
  const named = [
    ["one definition twice", api + api, "Order", []],
    ["two definitions", api + pay, "Order", [inSystem("Api")]],
    ["two definitions, reversed", pay + api, "Pay", [inSystem("Api")]],
  ] as const;

  it.each(beside.flatMap((b) => named.map((n) => [b[0], n[0], b, n] as const)))(
    "a system beside the one that asks keeps %s, after %s",
    async (_beside, _named, [, first, other, kept], [, imports, content, collisions]) => {
      const { systems, reports } = await project({
        ...files,
        "lib.krs": lib,
        "index.krs": first + imports + pointing + other,
      });
      expect(systems).toEqual([
        `system S { client W, service Api { domain ${content} } }`,
        `system T { ${kept} }`,
      ]);
      expect(reports.filter(([code]) => code !== "node-id-multiple-locations")).toEqual(collisions);
    },
  );

  it.each(orders(`import { Api } from "./tags.krs"`, `import { Api } from "./api.krs"`))(
    "one without content goes where the definition goes, %s",
    async (_name, index) => {
      const own = `system T {\n  service Api {\n    domain Own {}\n  }\n}\n`;
      const tags = { "tags.krs": `service Api [external] {}\n` };
      const asked = await project({ ...files, ...tags, "index.krs": index + pointing + own });
      expect(asked.systems).toEqual([
        "system S { client W, service Api { domain Order } }",
        "system T { service Api { domain Own } }",
      ]);
      expect(asked.tags).toEqual([["external"], []]);
      expect(asked.reports.map(([code]) => code)).toEqual(["node-id-multiple-locations"]);
      const alone = await project({ ...files, ...tags, "index.krs": index + own });
      expect(alone.systems).toEqual(["system T { service Api { domain Own } }"]);
      expect(alone.tags).toEqual([["external"]]);
      expect(alone.reports).toEqual([inSystem("Api", "T")]);
    },
  );

  const other = `system S {\n  database Api {}\n  service A {}\n  A -> Api\n}\n`;

  it("is not put beside another kind an edge points at", async () => {
    const { systems, services, reports } = await project({ ...files, "index.krs": api + other });
    expect(systems).toEqual(["system S { database Api, service A }"]);
    expect(services).toEqual([]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it("another kind no edge points at leaves it at the top level", async () => {
    const { systems, services, reports } = await project({
      ...files,
      "index.krs": `${api}system S {\n  client Api {}\n}\n`,
    });
    expect(systems).toEqual(["system S { client Api }"]);
    expect(services).toEqual(["service Api { domain Order }"]);
    expect(reports.map(([code]) => code)).toEqual(["node-id-multiple-locations"]);
  });

  it("goes to the service where a system declares two kinds at the id", async () => {
    const { systems, reports } = await project({
      ...files,
      "index.krs": `${api}system S {\n  client Api {}\n  service Api {}\n}\n`,
    });
    expect(systems).toEqual(["system S { client Api, service Api { domain Order } }"]);
    expect(reports).toEqual([below("Api")]);
  });

  it("a system whose service came from another top-level definition collides", async () => {
    const { systems, reports } = await project({
      ...files,
      "x.krs": `${api}${pointing}`,
      "index.krs": `import { S.Api } from "./x.krs"\n${pay}`,
    });
    expect(systems).toEqual(["system S { service Api { domain Order } }"]);
    expect(reports).toEqual([inSystem("Api")]);
  });

  it("a system that also declares the service without content asks for it", async () => {
    const { systems, reports } = await project({
      ...files,
      "legacy.krs": `system Legacy {\n  service Api {\n    domain Old {}\n  }\n}\n`,
      "index.krs": `import "./legacy.krs"\n${api}system New {\n  service Api {}\n}\nsystem Legacy {\n  service Api @deprecated {}\n}\n`,
    });
    expect(systems).toContain("system New { service Api { domain Order } }");
    expect(systems).toContain("system Legacy { service Api { domain Old } }");
    expect(reports).toContainEqual(inSystem("Api", "Legacy"));
  });

  it("another kind is no error where the definition has a system to go to", async () => {
    const { systems, reports } = await project({
      ...files,
      "index.krs": `${api}${other}system T {\n  service Api {}\n}\n`,
    });
    expect(systems).toEqual([
      "system S { database Api, service A }",
      "system T { service Api { domain Order } }",
    ]);
    expect(reports.filter(([code]) => code === "duplicate-node-in-system")).toEqual([]);
  });
});

// The merge reports a unit or team two files declare in one `deploy` /
// `organization`. Like `duplicate-node-in-system`, the error points at the
// declaration that was not kept, in its own file (#4183, ADR-4048).
describe("a deploy unit or team declared in two files names the one not kept (#4183)", () => {
  // `oci X` on line 2, `team T` on line 5.
  const declares = (runtime: string) =>
    `deploy D {\n  oci X { runtime "${runtime}" }\n}\norganization O {\n  team T {}\n}\n`;

  async function collisions(files: Record<string, string>) {
    const fs = new InMemoryFileSystemProvider();
    for (const [name, source] of Object.entries(files)) await fs.writeFile(`/p/${name}`, source);
    const { krsFile, diagnostics } = await new ImportResolver(fs).resolve("/p/index.krs");
    return {
      kept: {
        unit: krsFile.deploys[0]?.nodes.map((n) => n.loc.file),
        team: krsFile.organizations[0]?.teams.map((t) => t.loc.file),
      },
      reports: diagnostics.map((d) => [d.code, d.loc?.file, d.loc?.start.line]),
    };
  }

  const both = (file: string) => [
    ["duplicate-node-in-deploy", file, 2],
    ["duplicate-team-in-organization", file, 5],
  ];

  it.each([
    [
      "shared first",
      `import "./shared.krs"\nimport "./other.krs"\n`,
      "/p/shared.krs",
      "/p/other.krs",
    ],
    [
      "other first",
      `import "./other.krs"\nimport "./shared.krs"\n`,
      "/p/other.krs",
      "/p/shared.krs",
    ],
  ])("through whole-file imports, %s", async (_order, index, kept, dropped) => {
    const result = await collisions({
      "index.krs": index,
      "shared.krs": declares("shared"),
      "other.krs": declares("other"),
    });
    expect(result.kept).toEqual({ unit: [kept], team: [kept] });
    expect(result.reports).toEqual(both(dropped));
  });

  it("against the importing file's own declaration", async () => {
    const result = await collisions({
      "index.krs": `import "./other.krs"\n${declares("mine")}`,
      "other.krs": declares("other"),
    });
    expect(result.kept).toEqual({ unit: ["/p/index.krs"], team: ["/p/index.krs"] });
    expect(result.reports).toEqual(both("/p/other.krs"));
  });

  it("through named imports of the unit", async () => {
    const result = await collisions({
      "index.krs": `import { X } from "./shared.krs"\nimport { X } from "./other.krs"\n`,
      "shared.krs": declares("shared"),
      "other.krs": declares("other"),
    });
    expect(result.kept.unit).toEqual(["/p/shared.krs"]);
    expect(result.reports).toEqual([["duplicate-node-in-deploy", "/p/other.krs", 2]]);
  });

  // The collision is made in mid.krs's merge; the files that import mid.krs
  // carry that one report up instead of making another. Here only mid.krs's
  // merge meets both declarations; the describe below has the shapes where
  // several files' merges do.
  it.each([
    ["a two-level chain", { "index.krs": `import "./mid.krs"\n` }],
    [
      "a diamond",
      {
        "index.krs": `import "./a.krs"\nimport "./b.krs"\n`,
        "a.krs": `import "./mid.krs"\n`,
        "b.krs": `import "./mid.krs"\n`,
      },
    ],
  ])("once, through %s", async (_shape, files) => {
    const result = await collisions({
      ...files,
      "mid.krs": `import "./shared.krs"\nimport "./other.krs"\n`,
      "shared.krs": declares("shared"),
      "other.krs": declares("other"),
    });
    expect(result.reports).toEqual(both("/p/other.krs"));
  });

  // other.krs reaches index.krs's own merge twice, directly and through a.krs:
  // one collision, one report.
  it("once, when the left-out declaration arrives through two imports", async () => {
    const result = await collisions({
      "index.krs": `import "./shared.krs"\nimport "./other.krs"\nimport "./a.krs"\n`,
      "a.krs": `import "./other.krs"\n`,
      "shared.krs": declares("shared"),
      "other.krs": declares("other"),
    });
    expect(result.kept).toEqual({ unit: ["/p/shared.krs"], team: ["/p/shared.krs"] });
    expect(result.reports).toEqual(both("/p/other.krs"));
  });
});

// Each file merges its own imports, so several of them can meet one collision,
// and keep different sides of it. The project has one error for it, at the
// declaration the entry's model left out (#4183).
describe("a collision several files' merges meet is one error (#4183)", () => {
  // The colliding declaration is on line 2, or 3 where it is below a service.
  const CASES = {
    "duplicate-node-in-deploy": {
      source: (name: string) => `deploy D {\n  oci X { runtime "${name}" }\n}\n`,
      line: 2,
      kept: (f: KrsFile) => f.deploys.flatMap((d) => d.nodes),
    },
    "duplicate-team-in-organization": {
      source: (name: string) => `organization O {\n  team X { label "${name}" }\n}\n`,
      line: 2,
      kept: (f: KrsFile) => f.organizations.flatMap((o) => o.teams),
    },
    "duplicate-node-in-system": {
      source: (name: string) => `system S {\n  service X {\n    domain ${name} {}\n  }\n}\n`,
      line: 2,
      kept: (f: KrsFile) => f.systems.flatMap((s) => s.children),
    },
    // Below a service: named by path, so the two `A` are places and only X collides.
    "duplicate-node-id-parent": {
      source: (name: string) =>
        `system S {\n  service A {\n    domain X {\n      usecase ${name} {}\n    }\n  }\n}\n`,
      line: 3,
      kept: (f: KrsFile) => f.systems.flatMap((s) => s.children.flatMap((c) => c.children)),
      named: "{ S.A.X } from ",
    },
  };

  const imports = (...names: string[]) => names.map((n) => `import "./${n}.krs"\n`).join("");

  async function collide(code: keyof typeof CASES, files: Record<string, string>) {
    const { source, kept, ...rest } = CASES[code];
    const named = "named" in rest ? rest.named : "";
    const fs = new InMemoryFileSystemProvider();
    for (const name of ["shared", "other", "third"]) {
      await fs.writeFile(`/p/${name}.krs`, source(name));
    }
    for (const [name, text] of Object.entries(files)) {
      const declaring = /import (?="\.\/(?:shared|other|third)\.krs")/g;
      await fs.writeFile(`/p/${name}.krs`, text.replace(declaring, `import ${named}`));
    }
    const { krsFile, diagnostics } = await new ImportResolver(fs).resolve("/p/index.krs");
    return {
      kept: kept(krsFile).map((n) => n.loc.file),
      reports: diagnostics
        .filter((d) => d.code === code)
        .map((d) => [d.loc?.file, d.loc?.start.line]),
    };
  }

  const CODES = Object.keys(CASES) as (keyof typeof CASES)[];
  const SHAPES: [string, Record<string, string>][] = [
    [
      "a.krs in the other order",
      { index: imports("shared", "other", "a"), a: imports("other", "shared") },
    ],
    [
      "a.krs in the same order",
      { index: imports("shared", "other", "a"), a: imports("shared", "other") },
    ],
    ["a.krs first", { index: imports("a", "shared", "other"), a: imports("other", "shared") }],
    ["a.krs between", { index: imports("shared", "a", "other"), a: imports("other", "shared") }],
    [
      "only a.krs keeping the other side",
      { index: imports("shared", "a"), a: imports("other", "shared") },
    ],
    [
      "two files that keep different sides",
      { index: imports("a", "b"), a: imports("shared", "other"), b: imports("other", "shared") },
    ],
  ];

  it.each(CODES.flatMap((code) => SHAPES.map(([shape, files]) => [code, shape, files] as const)))(
    "%s: %s",
    async (code, _shape, files) => {
      const { kept, reports } = await collide(code, files);
      expect(kept).toHaveLength(1);
      const leftOut = kept[0] === "/p/shared.krs" ? "/p/other.krs" : "/p/shared.krs";
      expect(reports).toEqual([[leftOut, CASES[code].line]]);
    },
  );

  it.each(CODES)("%s: each declaration left out has one error of its own", async (code) => {
    const { kept, reports } = await collide(code, {
      index: imports("shared", "other", "third", "a"),
      a: imports("third", "other", "shared"),
    });
    const { line } = CASES[code];
    expect(kept).toEqual(["/p/shared.krs"]);
    expect(reports.sort()).toEqual([
      ["/p/other.krs", line],
      ["/p/third.krs", line],
    ]);
  });

  it.each(CODES)("%s: one error too where the entry shows neither", async (code) => {
    const { kept, reports } = await collide(code, {
      index: `import { Z } from "./a.krs"\nimport { Z } from "./b.krs"\n`,
      a: `${imports("shared", "other")}service Z {}\n`,
      b: `${imports("other", "shared")}service Z {}\n`,
    });
    expect(kept).toEqual([]);
    expect(reports).toEqual([["/p/other.krs", CASES[code].line]]);
  });

  // b.krs keeps other.krs, a.krs keeps third.krs and the entry shared.krs, so the
  // entry's merge never meets other.krs.
  it.each(CODES)("%s: one the entry's own merge did not meet is named too", async (code) => {
    const { kept, reports } = await collide(code, {
      index: imports("shared", "a"),
      a: imports("third", "b"),
      b: imports("other", "third"),
    });
    const { line } = CASES[code];
    expect(kept).toEqual(["/p/shared.krs"]);
    expect(reports.sort()).toEqual([
      ["/p/other.krs", line],
      ["/p/third.krs", line],
    ]);
  });

  async function located(files: Record<string, string>) {
    const fs = new InMemoryFileSystemProvider();
    for (const [name, source] of Object.entries(files)) await fs.writeFile(`/p/${name}`, source);
    const { diagnostics } = await new ImportResolver(fs).resolve("/p/index.krs");
    return diagnostics.map((d) => [d.code, d.loc?.file]);
  }

  it("does not name infra that is merged into the entry's", async () => {
    const database = (table: string) =>
      `system S {\n  database X {\n    table ${table} {}\n  }\n}\n`;
    const reports = await located({
      "index.krs": imports("one", "two", "a"),
      "a.krs": imports("client", "two"),
      "one.krs": database("t1"),
      "two.krs": database("t2"),
      "client.krs": `system S {\n  client X {}\n}\n`,
    });
    expect(reports.filter(([code]) => code === "duplicate-node-in-system")).toEqual([
      ["duplicate-node-in-system", "/p/client.krs"],
    ]);
  });

  it("does not name a service without content that the entry's fills", async () => {
    const reports = await located({
      "index.krs": `import "./shared.krs"\nimport { X } from "./defs.krs"\nimport "./a.krs"\n`,
      "a.krs": imports("client", "shared"),
      "shared.krs": `system S {\n  service X {}\n}\n`,
      "defs.krs": `service X {\n  domain D {}\n}\n`,
      "client.krs": `system S {\n  client X {}\n}\n`,
    });
    expect(reports.filter(([code]) => code === "duplicate-node-in-system")).toEqual([
      ["duplicate-node-in-system", "/p/client.krs"],
    ]);
  });

  it("names infra whose table did not reach the entry", async () => {
    const database = (table: string) =>
      `system S {\n  database X {\n    table ${table} {}\n  }\n}\n`;
    const reports = await located({
      "index.krs": imports("one", "a"),
      "a.krs": imports("client", "two"),
      "one.krs": database("t1"),
      "two.krs": database("t2"),
      "client.krs": `system S {\n  client X {}\n}\n`,
    });
    expect(reports.filter(([code]) => code === "duplicate-node-in-system").sort()).toEqual([
      ["duplicate-node-in-system", "/p/client.krs"],
      ["duplicate-node-in-system", "/p/two.krs"],
    ]);
  });

  describe("with only a part of a declaration in some file", () => {
    const at = (name: string) =>
      `system S {\n  service A {\n    domain X {\n      usecase ${name} {}\n    }\n  }\n}\n`;
    const service = (name: string) =>
      `system S {\n  service X {\n    domain ${name} {}\n    domain ${name}2 {}\n  }\n}\n`;

    it("an X under another service does not count as shown", async () => {
      const reports = await located({
        "index.krs": `import { S.A.X } from "./shared.krs"\nimport "./a.krs"\nimport { S.B.X.Q } from "./b.krs"\n`,
        "a.krs": `import { S.A.X } from "./other.krs"\nimport { S.A.X } from "./shared.krs"\n`,
        "b.krs": `system S {\n  service B {\n    domain X {\n      usecase Q {}\n    }\n  }\n}\n`,
        "shared.krs": at("Shared"),
        "other.krs": at("Other"),
      });
      expect(reports.filter(([code]) => code === "duplicate-node-id-parent")).toEqual([
        ["duplicate-node-id-parent", "/p/other.krs"],
      ]);
    });

    it("a declaration that first arrived in part is named when the rest is left out", async () => {
      const reports = await located({
        "index.krs": `import { S.X.Shared } from "./shared.krs"\n${imports("client", "other", "shared")}`,
        "client.krs": `system S {\n  client X {}\n}\n`,
        "shared.krs": service("Shared"),
        "other.krs": service("Other"),
      });
      expect(reports.filter(([code]) => code === "duplicate-node-in-system")).toEqual([
        ["duplicate-node-in-system", "/p/shared.krs"],
        ["duplicate-node-in-system", "/p/client.krs"],
      ]);
    });

    it("a part that did not reach the entry is named", async () => {
      const reports = await located({
        "index.krs": imports("other", "a"),
        "a.krs": imports("client", "part"),
        "part.krs": `import { S.X.Shared } from "./shared.krs"\n`,
        "client.krs": `system S {\n  client X {}\n}\n`,
        "shared.krs": service("Shared"),
        "other.krs": service("Other"),
      });
      expect(reports.filter(([code]) => code === "duplicate-node-in-system").sort()).toEqual([
        ["duplicate-node-in-system", "/p/client.krs"],
        ["duplicate-node-in-system", "/p/shared.krs"],
      ]);
    });

    it("the declaration the entry shows a part of is not the one named", async () => {
      const reports = await located({
        "index.krs": `import { Z } from "./a.krs"\nimport { S.X.Shared } from "./shared.krs"\n`,
        "a.krs": `${imports("other", "shared")}service Z {}\n`,
        "shared.krs": service("Shared"),
        "other.krs": service("Other"),
      });
      expect(reports.filter(([code]) => code === "duplicate-node-in-system")).toEqual([
        ["duplicate-node-in-system", "/p/other.krs"],
      ]);
    });

    it("the X a system took from a top-level service is not the one named", async () => {
      const top = (name: string) => `service A {\n  domain X {\n    usecase ${name} {}\n  }\n}\n`;
      const reports = await located({
        "index.krs": `import { S.A.X } from "./sys.krs"\nimport "./a.krs"\n`,
        "sys.krs": `import { A.X } from "./shared.krs"\nimport { A } from "./a.krs"\nsystem S {\n  service A {}\n}\n`,
        "a.krs": `import { A.X } from "./other.krs"\nimport { A.X } from "./shared.krs"\n`,
        "shared.krs": top("Shared"),
        "other.krs": top("Other"),
      });
      expect(reports.filter(([code]) => code === "duplicate-node-id-parent")).toEqual([
        ["duplicate-node-id-parent", "/p/shared.krs"],
      ]);
    });
  });
});
