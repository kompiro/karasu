import { describe, it, expect } from "vitest";
import type { KrsNode } from "../types/ast";
import { ImportResolver } from "./import-resolver";
import { InMemoryFileSystemProvider } from "./in-memory-provider";

// `import { Api }` puts a node of `system S` into the importer's own `system S`.
// Without one the line brings nothing in, and says so (#4047, TPL-4048).
// `import-arrival.test.ts` goes through the pairs of forms.

const lib = `system S {\n  service Api {\n    domain Order {}\n    domain Pay {}\n  }\n  client Web {}\n}\n`;
const named = `import { Api } from "./lib.krs"\n`;

async function project(files: Record<string, string>) {
  const fs = new InMemoryFileSystemProvider();
  for (const [name, source] of Object.entries({ "lib.krs": lib, ...files }))
    await fs.writeFile(`/p/${name}`, source);
  const { krsFile, diagnostics } = await new ImportResolver(fs).resolve("/p/index.krs");
  const found = diagnostics.filter((d) => d.code === "import-target-not-placed");
  return {
    systems: krsFile.systems,
    ids: krsFile.systems.map((s) => `${s.id}: ${s.children.map((c: KrsNode) => c.id).join(", ")}`),
    held: [
      ...krsFile.systems.flatMap((s) => [s.id, ...s.children.map((c: KrsNode) => c.id)]),
      ...krsFile.services.map((s) => s.id),
      ...krsFile.deploys.flatMap((d) => d.nodes.map((n) => n.id)),
    ],
    params: found.map((d) => d.params),
    at: found.map((d) => `${d.loc?.file}:${d.loc?.start.line}:${d.loc?.start.column}`),
    codes: diagnostics.map((d) => `${d.severity} ${d.code}`),
  };
}

const notPlaced = (id = "Api", systemId = "S", path = "./lib.krs") => ({
  id,
  path,
  systemId,
  target: `${systemId}.${id}`,
});

describe("a bare-id import that brings nothing in (#4047)", () => {
  it("is a warning on the entry, and the model still draws", async () => {
    const { ids, params, at, codes } = await project({
      "index.krs": `import { S, Web } from "./web.krs"\nimport { Own, Api } from "./lib2.krs"\nsystem Shop {\n  service Cart {}\n}\n`,
      "web.krs": `system S {\n  client Web {}\n}\n`,
      "lib2.krs": `service Own {}\nsystem T {\n  service Api {}\n}\n`,
    });
    expect(ids).toEqual(["Shop: Cart", "S: Web"]);
    expect(params).toEqual([notPlaced("Api", "T", "./lib2.krs")]);
    expect(at).toEqual(["/p/index.krs:2:15"]);
    expect(codes).toEqual(["warning import-target-not-placed"]);
  });

  it("goes away with the entry the message gives", async () => {
    const before = await project({ "index.krs": named });
    expect(before.ids).toEqual([]);
    const target = before.params[0]?.target;
    const after = await project({ "index.krs": `import { ${target} } from "./lib.krs"\n` });
    expect(after.ids).toEqual(["S: Api"]);
    expect(after.codes).toEqual([]);
  });

  // An import entry takes bare ids only.
  it("gives no entry where the system's id needs quotes", async () => {
    const { params } = await project({
      "lib.krs": `system "my shop" {\n  service Api {}\n}\n`,
      "index.krs": named,
    });
    expect(params).toEqual([{ id: "Api", path: "./lib.krs", systemId: "my shop" }]);
  });

  it.each([
    ["the file has the system", `${named}system S {}\n`, "Api"],
    ["a later line brings the whole file", `${named}import "./lib.krs"\n`, "Api"],
    ["a later line brings the system", `${named}import { S } from "./lib.krs"\n`, "Api"],
    ["a later line brings it by its path", `${named}import { S.Api } from "./lib.krs"\n`, "Api"],
    ["a later line brings it by way of another file", `${named}import "./barrel.krs"\n`, "Api"],
    [
      "a later line brings all its parts",
      `${named}import { S.Api } from "./more.krs"\nimport { S } from "./lib.krs"\n`,
      "Api",
    ],
    [
      "it is the copy another file made",
      `import { Api } from "./barrel.krs"\nimport "./lib.krs"\n`,
      "Api",
    ],
    [
      "the node is in another system of the file it is named from",
      `import { Api } from "./shared.krs"\nimport { V2 } from "./shared.krs"\n`,
      "Api",
    ],
    [
      "a later line brings an infra block without a declaration that adds nothing",
      `import { DB } from "./infra.krs"\nimport "./db.krs"\n`,
      "DB",
    ],
    [
      "a later line brings the same tags and annotations",
      `import { Api } from "./tagged.krs"\nimport "./same.krs"\n`,
      "Api",
    ],
    [
      "a later line brings the same facets on a service with content",
      `import { Api } from "./pii.krs"\nimport "./pii-body.krs"\n`,
      "Api",
    ],
    [
      "a later line brings the same facets on a service without content",
      `import { Api } from "./pii.krs"\nimport "./pii2.krs"\n`,
      "Api",
    ],
    [
      "a later line brings the content, whose label is the one that is drawn",
      `import { Api } from "./labelled.krs"\nimport "./lib.krs"\n`,
      "Api",
    ],
    [
      "a place has the facets already",
      `import { Api } from "./reopen.krs"\nimport { S.Api.Order } from "./reopen.krs"\n`,
      "Api",
    ],
    [
      "an error says that it collides",
      `import { Api } from "./same.krs"\nimport "./lib.krs"\nimport "./same.krs"\n`,
      "Api",
    ],
    [
      "an error says that a part of it collides",
      `import { Api } from "./lib.krs"\nimport { S.Api.Order } from "./lib.krs"\nimport { S.Api.Pay } from "./pay.krs"\nimport { S.Api.Pay } from "./lib.krs"\n`,
      "Api",
    ],
    [
      "an error in a file it imports says so, and a line adds beside it",
      `import { Api } from "./lib.krs"\nimport "./collides.krs"\nimport { S.Cart } from "./cart.krs"\n`,
      "Api",
    ],
    [
      "an error in a file it imports says so of a part, and a line adds beside that",
      `import { Api } from "./lib.krs"\nimport "./part-collides.krs"\nimport { S.Api.Extra } from "./extra.krs"\n`,
      "Api",
    ],
    [
      "that file arrives where a line has put the system",
      `import { Api } from "./lib.krs"\nimport { S.Cart } from "./cart.krs"\nimport "./collides.krs"\n`,
      "Api",
    ],
    [
      "that file arrives where a line has put the node",
      `import { Api } from "./lib.krs"\nimport { S.Api.Extra } from "./extra.krs"\nimport "./part-collides.krs"\n`,
      "Api",
    ],
    [
      "a later line brings the one of another system",
      `import { Api } from "./two.krs"\nimport { V2.Api } from "./two.krs"\n`,
      "Api",
    ],
    ["the id is a system too", `import { S } from "./both.krs"\n`, "S"],
    ["the id is a top-level service too", `import { Top } from "./both.krs"\n`, "Top"],
    ["the id is a deploy unit too", `import { unit } from "./both.krs"\n`, "unit"],
    ["one of two systems has a place", `import { Api } from "./two.krs"\nsystem V2 {}\n`, "Api"],
  ])("is not reported where %s", async (_name, index, id) => {
    const { held, params } = await project({
      "index.krs": index,
      "barrel.krs": `import "./lib.krs"\nsystem S {}\n`,
      "more.krs": `system S {\n  service Api {}\n}\n`,
      "api.krs": `service Api {\n  domain Order {}\n}\n`,
      "shared.krs": `import { Api } from "./api.krs"\nsystem V1 {\n  service W1 {}\n  W1 -> Api\n}\nsystem V2 {\n  service W2 {}\n  W2 -> Api\n}\n`,
      "db.krs": `system S {\n  database DB {\n    table users {}\n  }\n}\n`,
      "infra.krs": `import "./db.krs"\nsystem S {\n  database DB {\n    table users {}\n  }\n}\n`,
      "tagged.krs": `system S {\n  service Api [external] @deprecated {}\n}\n`,
      "same.krs": `system S {\n  service Api [external] @deprecated {\n    domain Order {}\n  }\n}\n`,
      "labelled.krs": `system S {\n  service Api { label "API" }\n}\n`,
      "pii.krs": `system S {\n  service Api { facets pii }\n}\n`,
      "pii2.krs": `system S {\n  service Api { facets pii }\n}\n`,
      "pii-body.krs": `system S {\n  service Api {\n    facets pii\n    domain Order {}\n  }\n}\n`,
      "reopen.krs": `import "./pii.krs"\nsystem S {\n  service Api {\n    domain Order {}\n  }\n}\n`,
      "collides.krs": `import "./same.krs"\nimport "./lib.krs"\n`,
      "cart.krs": `system S {\n  service Cart {}\n}\n`,
      "part-collides.krs": `import { S.Api.Order } from "./lib.krs"\nimport { S.Api.Pay } from "./pay.krs"\nimport { S.Api.Pay } from "./lib.krs"\n`,
      "extra.krs": `system S {\n  service Api {\n    domain Extra {}\n  }\n}\n`,
      "pay.krs": `system S {\n  service Api {\n    domain Pay {\n      usecase Refund {}\n    }\n  }\n}\n`,
      "both.krs": `system S {\n  client S {}\n  client Top {}\n  client unit {}\n}\nservice Top {}\ndeploy D {\n  oci unit {}\n}\n`,
      "two.krs": `system V1 {\n  service Api {}\n}\nsystem V2 {\n  service Api {}\n}\n`,
    });
    expect(params).toEqual([]);
    expect(held).toContain(id);
  });

  it.each([
    ["without the node", `import "./web.krs"\n`],
    ["with a part of the node", `import { S.Api.Order } from "./lib.krs"\n`],
    ["with another declaration of it", `import "./other.krs"\n`],
    ["with another kind at the id", `import "./client.krs"\n`],
    [
      "with a part of it that would collide",
      `import { S.Api.Order } from "./lib.krs"\nimport { S.Api.Pay } from "./pay.krs"\n`,
    ],
  ])("is reported where a later line brings the system %s", async (_name, later) => {
    const { params } = await project({
      "index.krs": named + later,
      "web.krs": `system S {\n  client Web {}\n}\n`,
      "other.krs": `system S {\n  service Api {\n    domain Other {}\n  }\n}\n`,
      "client.krs": `system S {\n  client Api {}\n}\n`,
      "pay.krs": `system S {\n  service Api {\n    domain Pay {\n      usecase Refund {}\n    }\n  }\n}\n`,
    });
    expect(params).toEqual([notPlaced()]);
  });

  it.each([
    ["edge", "Api", `import { S.Api.Order, S.Web } from "./full.krs"\n`],
    ["boundary", "Api", `import "./name.krs"\nimport { S.Api.Order, S.Web } from "./full.krs"\n`],
    ["relation", "DB", `import { S.DB.users, S.DB.sessions } from "./full.krs"\n`],
    ["facet", "DB", `import "./leaves.krs"\n`],
  ])("is reported where later lines bring its parts without its %s", async (what, id, later) => {
    const lines: Record<string, string> = {
      edge: "    Api -> Web\n",
      boundary: "    boundary Core { contains Order }\n",
      relation: "    sessions -> users\n",
      facet: "    facets pii\n",
    };
    const [api, db] = id === "Api" ? [lines[what], ""] : ["", lines[what]];
    const full = `system S {\n  service Api {\n    domain Order {}\n${api}  }\n  client Web {}\n  database DB {\n    table users {}\n    table sessions {}\n${db}  }\n}\n`;
    const files = {
      "full.krs": full,
      "name.krs": `system S {\n  service Api {}\n}\n`,
      "leaves.krs": `system S {\n  database DB {\n    table users {}\n    table sessions {}\n  }\n}\n`,
    };
    const index = `import { ${id} } from "./full.krs"\n${later}`;
    expect((await project({ ...files, "index.krs": index })).params).toEqual([
      notPlaced(id, "S", "./full.krs"),
    ]);
    // Without it, nothing is missing.
    const bare = { ...files, "full.krs": full.replace(lines[what], "") };
    expect((await project({ ...bare, "index.krs": index })).params).toEqual([]);
  });

  it.each([
    ["tag", "service Api [external] {}"],
    ["annotation", "service Api @deprecated {}"],
    ["facet", "service Api { facets pii }"],
    [
      "parameter of an annotation",
      `service Api @experimental(until: "2027") {}`,
      `@experimental(until: "2026")`,
    ],
  ])(
    "is reported where a service without content has a %s of its own",
    async (_what, api, held = "") => {
      const files = {
        "index.krs": named + `import "./body.krs"\n`,
        "body.krs": `system S {\n  service Api ${held} {\n    domain Order {}\n  }\n}\n`,
      };
      const says = await project({ ...files, "lib.krs": `system S {\n  ${api}\n}\n` });
      expect(says.params).toEqual([notPlaced()]);
      const saysNothing = await project({
        ...files,
        "lib.krs": `system S {\n  service Api {}\n}\n`,
      });
      expect(saysNothing.params).toEqual([]);
    },
  );

  it.each([
    ["label", `label "API"`],
    ["description", `description "public"`],
    ["link", `link "https://example.com/other" "Docs"`],
    ["caption of a link", `link "https://example.com/api" "API"`],
  ])("is reported where a place shows no %s of the service", async (_what, line) => {
    const index = `import { Api } from "./say.krs"\nimport { S.Api.Order } from "./part.krs"\n`;
    const part = `system S {\n  service Api {\n    link "https://example.com/api" "Docs"\n    domain Order {}\n  }\n}\n`;
    const say = (body: string) => `system S {\n  service Api { ${body} }\n}\n`;
    const missing = await project({
      "index.krs": index,
      "part.krs": part,
      "say.krs": say(line),
    });
    expect(missing.params).toEqual([notPlaced("Api", "S", "./say.krs")]);
    const nothing = { "index.krs": index, "part.krs": part, "say.krs": say("") };
    expect((await project(nothing)).params).toEqual([]);
  });

  it.each([
    ["label", `label "API"`, ""],
    ["facet", `facets pii`, ""],
    ["tag", "", "[external]"],
    ["annotation", "", "@deprecated"],
  ])("is reported where a place has every part but not the %s", async (_what, line, head) => {
    const declared = (at: string, body: string) =>
      `system S {\n  service Api ${at} {\n    ${body}\n    domain Order {}\n    domain Pay {}\n  }\n}\n`;
    const index = `import { Api } from "./lib.krs"\nimport { S.Api.Extra } from "./extra.krs"\nimport { S.Api.Order, S.Api.Pay } from "./lib.krs"\n`;
    const extra = `system S {\n  service Api {\n    domain Extra {}\n  }\n}\n`;
    const files = { "index.krs": index, "extra.krs": extra };
    expect((await project({ ...files, "lib.krs": declared(head, line) })).params).toEqual([
      notPlaced(),
    ]);
    expect((await project({ ...files, "lib.krs": declared("", "") })).params).toEqual([]);
    // The same where another file declares the service without content.
    const withName = { ...files, "name.krs": `system S {\n  service Api {}\n}\n` };
    withName["index.krs"] += `import "./name.krs"\n`;
    expect((await project({ ...withName, "lib.krs": declared(head, line) })).params).toEqual([
      notPlaced(),
    ]);
    expect((await project({ ...withName, "lib.krs": declared("", "") })).params).toEqual([]);
  });

  it("names the first system that an entry can name", async () => {
    const { params } = await project({
      "lib.krs": `system "my shop" {\n  service Api {}\n}\nsystem V2 {\n  service Api {}\n}\n`,
      "index.krs": named,
    });
    expect(params).toEqual([notPlaced("Api", "V2")]);
  });

  it("is reported once, in the file that has the line", async () => {
    const { at, ids } = await project({
      "index.krs": `import "./x.krs"\nimport "./y.krs"\nsystem S {}\n`,
      "x.krs": `import "./barrel.krs"\n`,
      "y.krs": `import "./barrel.krs"\n`,
      "barrel.krs": named,
    });
    expect(ids).toEqual(["S: "]);
    expect(at).toEqual(["/p/barrel.krs:1:10"]);
  });

  it("stays quick where one large node is named very many times", { timeout: 15_000 }, async () => {
    const domains = Array.from({ length: 3000 }, (_, i) => `domain D${i} {}`).join("\n");
    const entries = Array(3000).fill("Api").join(", ");
    const { params } = await project({
      "index.krs": `import { ${entries} } from "./large.krs"\nimport "./copy.krs"\n`,
      "large.krs": `system S {\n  service Api {\n${domains}\n  }\n}\n`,
      "copy.krs": `import "./large.krs"\nsystem S {\n  service Api {}\n}\n`,
    });
    expect(params).toEqual([]);
  });
});
