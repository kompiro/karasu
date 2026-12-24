import { describe, it, expect } from "vitest";
import { OpenApiTranslator } from "./openapi.js";
import { ComposeTranslator } from "./compose.js";
import { K8sTranslator } from "./k8s.js";
import { Parser } from "../parser/parser.js";
import type { TranslatorContext } from "./translator.js";
import { translateInfraConfig, type TranslateInfraOptions } from "./translate.js";

// Translate emitters take values from files karasu does not control — an
// OpenAPI `summary` is free-form prose. Before #2087 those were interpolated
// raw, so a summary containing `"""` produced a `.krs` that did not parse at
// all. TPL-1101 names the translator a known consumer of the round-trip
// guarantee, so hostile input has to survive here, not just in the formatter.

function parseErrors(krs: string): string[] {
  return Parser.parse(krs)
    .diagnostics.filter((d) => d.severity === "error")
    .map((d) => d.code);
}

const HOSTILE = 'quote " backslash \\ terminator """';

describe("translate emitters survive hostile input", () => {
  it("openapi: a summary containing the triple-quote terminator", async () => {
    const spec = JSON.stringify({
      openapi: "3.0.0",
      info: { title: "Orders", version: "1" },
      paths: {
        "/orders": {
          get: { summary: `List orders ${HOSTILE}`, responses: {} },
          post: { summary: 'Create an "order"', responses: {} },
        },
      },
    });
    const krs = await new OpenApiTranslator().translate(spec, {
      inputName: "api",
    } as TranslatorContext);

    expect(parseErrors(krs)).toEqual([]);
    // The summary text survives into the description, not just "it parses".
    // `service Orders { domain OrdersApi { usecase … } }` — the usecase sits in
    // the provisional domain the translator wraps it in (v2.0, #2677).
    const domain = Parser.parse(krs).value.services[0].children[0];
    expect(domain.kind).toBe("domain");
    const description = domain.children[0].properties.description;
    expect(description).toContain(HOSTILE);
  });

  it("openapi: a summary containing a newline", async () => {
    const spec = JSON.stringify({
      openapi: "3.0.0",
      info: { title: "Orders", version: "1" },
      paths: { "/orders": { get: { summary: "line one\nline two", responses: {} } } },
    });
    const krs = await new OpenApiTranslator().translate(spec, {
      inputName: "api",
    } as TranslatorContext);
    expect(parseErrors(krs)).toEqual([]);
  });

  it("compose: a service name and image containing a quote", async () => {
    const yaml = `services:\n  'we"ird':\n    image: 'repo/img:we"ird'\n`;
    const krs = await new ComposeTranslator().translate(yaml, {
      inputName: "compose",
    } as TranslatorContext);
    expect(parseErrors(krs)).toEqual([]);
  });

  it("k8s: a name containing a quote", async () => {
    const yaml = [
      "apiVersion: apps/v1",
      "kind: Deployment",
      "metadata:",
      '  name: we"ird',
      "  namespace: default",
      "spec:",
      "  template:",
      "    spec:",
      "      containers:",
      '        - image: repo/img:we"ird',
      "",
    ].join("\n");
    const krs = await new K8sTranslator().translate(yaml, {
      inputName: "k8s",
    } as TranslatorContext);
    expect(parseErrors(krs)).toEqual([]);
  });
});

// #3790: the cases above are string values. A name karasu does not control
// also lands in id positions (`service <id>`, `usecase <id>`, `realizes <ref>`);
// every one goes through identifier.ts.
describe("translate emitters survive hostile names in id positions (#3790)", () => {
  const openapi = (spec: object, extra: Partial<TranslateInfraOptions> = {}) =>
    translateInfraConfig(JSON.stringify(spec), { from: "openapi", inputName: "api", ...extra });

  it("openapi: the Issue's reproduction parses, with the braces dropped from the ids", async () => {
    const yaml = [
      "openapi: 3.0.0",
      'info: { title: "Orders }", version: "1" }',
      "paths:",
      "  /x}:",
      '    get: { responses: { "200": { description: ok } } }',
      "",
    ].join("\n");
    const { krs } = await translateInfraConfig(yaml, { from: "openapi", inputName: "api" });
    expect(parseErrors(krs)).toEqual([]);
    expect(krs).toContain("service Orders {");
    expect(krs).toContain("  domain OrdersApi {");
    expect(krs).toContain("    usecase ManageX {");
    // The label keeps the name as written.
    expect(krs).toContain('label "manage x}"');
  });

  it("openapi: a title with nothing usable falls back to the input name", async () => {
    const { krs } = await openapi({ info: { title: "}}" }, paths: { "/a": { get: {} } } });
    expect(parseErrors(krs)).toEqual([]);
    expect(krs).toContain("service Api {");
  });

  it("openapi: a leading digit gets a leading _, and only where it leads", async () => {
    const { krs } = await openapi(
      { info: { title: "2fa" }, paths: { "/2fa": { get: {} } } },
      { granularity: "operation" },
    );
    expect(parseErrors(krs)).toEqual([]);
    expect(krs).toContain("service _2fa {");
    expect(krs).toContain("usecase Get2fa {");
  });

  it("openapi: a resource whose name starts with a digit gets parseable usecase and resource ids", async () => {
    const { krs } = await openapi(
      { info: { title: "Auth" }, paths: { "/2fa/codes": { get: {} } } },
      { emitCrudDecoration: true },
    );
    expect(parseErrors(krs)).toEqual([]);
    expect(krs).toContain("usecase Manage2fa {");
    expect(krs).toContain("resource _2faResource {");
  });

  it("compose: the naming heuristic's guess is made a reference without a warning", async () => {
    const { krs, warnings } = await translateInfraConfig("services:\n  2fa-svc:\n    image: x\n", {
      from: "compose",
    });
    expect(parseErrors(krs)).toEqual([]);
    expect(krs).toContain("realizes _2faSvc");
    expect(warnings).toEqual([]);
  });

  it("system: a keyword is refused as the system name", async () => {
    await expect(
      translateInfraConfig(JSON.stringify({ info: { title: "A" }, paths: {} }), {
        from: "openapi",
        system: "service",
      }),
    ).rejects.toThrow('system name "service" is a keyword; choose another name');
  });

  it("openapi: different resources whose names give the same id stay apart, the later one suffixed", async () => {
    const { krs, warnings } = await openapi(
      {
        info: { title: "Shop" },
        paths: {
          "/x}": { get: {} },
          "/x": { post: {} },
          "/order-items": { get: {} },
          "/order_items": { delete: {} },
        },
      },
      { emitBindings: true },
    );
    expect(parseErrors(krs)).toEqual([]);
    expect(krs.match(/usecase \w+ \{/g)).toEqual([
      "usecase ManageX {",
      "usecase ManageX2 {",
      "usecase ManageOrderItems {",
      "usecase ManageOrderItems2 {",
    ]);
    expect(krs).toContain('label "manage x}"');
    expect(krs).toContain('label "manage x"');
    expect(krs).toContain("resource X2Resource {");
    expect(krs).toContain("resource OrderItems2Resource {");
    expect(warnings).toEqual([
      { code: "usecase-id-renamed", params: { id: "ManageX", renamedTo: "ManageX2" } },
      {
        code: "usecase-id-renamed",
        params: { id: "ManageOrderItems", renamedTo: "ManageOrderItems2" },
      },
    ]);
  });

  it.each([
    [
      ["/x", "/x}", "/x2"],
      ["ManageX", "ManageX3", "ManageX2"],
    ],
    [
      ["/x2", "/x", "/x}"],
      ["ManageX2", "ManageX", "ManageX3"],
    ],
  ])("openapi: %j: a resource whose own id looks suffixed keeps it", async (paths, ids) => {
    const { krs, warnings } = await openapi({
      info: { title: "Shop" },
      paths: Object.fromEntries(paths.map((p) => [p, { get: {} }])),
    });
    expect(parseErrors(krs)).toEqual([]);
    expect(krs.match(/usecase \w+ \{/g)).toEqual(ids.map((id) => `usecase ${id} {`));
    expect(warnings).toEqual([
      { code: "usecase-id-renamed", params: { id: "ManageX", renamedTo: "ManageX3" } },
    ]);
  });

  it.each([
    [
      ["/order-items", "/ORDER-ITEMS", "/ORDER_ITEMS"],
      ["ManageOrderItems", "ManageORDERITEMS"],
    ],
    [
      ["/ORDER_ITEMS", "/order-items", "/ORDER-ITEMS"],
      ["ManageORDERITEMS", "ManageOrderItems"],
    ],
  ])(
    "openapi: %j: only the paths differing in case share a usecase (ADR-643)",
    async (paths, ids) => {
      const { krs } = await openapi({
        info: { title: "Shop" },
        paths: Object.fromEntries(paths.map((p) => [p, { get: {} }])),
      });
      expect(parseErrors(krs)).toEqual([]);
      expect(krs.match(/usecase \w+ \{/g)).toEqual(ids.map((id) => `usecase ${id} {`));
      // `/order-items` and `/ORDER-ITEMS` are one resource, in the spec's order.
      const caseGroup = krs.slice(krs.indexOf("usecase ManageOrderItems {"));
      expect(caseGroup).toMatch(/- GET \/order-items\n\s*- GET \/ORDER-ITEMS\n/);
    },
  );

  it("openapi: two operations whose ids collide get a numeric suffix and a warning", async () => {
    const { krs, warnings } = await openapi(
      {
        info: { title: "Shop" },
        paths: { "/a": { get: { operationId: "getX" } }, "/b": { get: { operationId: "get_x" } } },
      },
      { granularity: "operation" },
    );
    expect(parseErrors(krs)).toEqual([]);
    expect(krs).toContain('usecase GetX { label "GET /a" }');
    expect(krs).toContain('usecase GetX2 { label "GET /b" }');
    expect(warnings).toEqual([
      { code: "usecase-id-renamed", params: { id: "GetX", renamedTo: "GetX2" } },
    ]);
  });

  it("openapi: a resource usecase and an operation usecase that collide; the resource keeps its pair", async () => {
    const { krs } = await openapi(
      {
        info: { title: "Shop" },
        paths: { "/x": { get: {} }, "/{id}": { get: { operationId: "ManageX" } } },
      },
      { emitBindings: true },
    );
    expect(parseErrors(krs)).toEqual([]);
    expect(krs).toContain("usecase ManageX {");
    expect(krs).toContain("resource XResource {");
    expect(krs).toContain('usecase ManageX2 { label "GET /{id}" }');
  });

  it("openapi: an explicit service name that is not an id is refused, not rewritten", async () => {
    const spec = { info: { title: "Shop" }, paths: { "/a": { get: {} } } };
    await expect(openapi(spec, { service: "Order Service" })).rejects.toThrow(
      'service name "Order Service" is not a valid identifier',
    );
    await expect(openapi(spec, { service: "service" })).rejects.toThrow(/not a valid identifier/);
    // An id the lexer reads, ASCII or not, is used as given.
    expect((await openapi(spec, { service: "注文" })).krs).toContain("service 注文 {");
    // `service` is an openapi option; another format ignores it.
    await expect(
      translateInfraConfig("services: {}\n", { from: "compose", service: "Order Service" }),
    ).resolves.toBeDefined();
  });

  it("db: a table name with a leading digit becomes an id", async () => {
    const sql = "CREATE TABLE 2fa_codes (id INT PRIMARY KEY);\n";
    const { krs } = await translateInfraConfig(sql, {
      from: "db",
      inputName: "app",
      emitBindings: true,
    });
    expect(parseErrors(krs)).toEqual([]);
    expect(krs).toContain("table _2faCodesTable");
    expect(krs).toContain("entity _2faCodes {");
    expect(krs).toContain("usecase Manage2faCodes {");
  });

  it("db: two tables whose ids collide are suffixed alike in every id that names them", async () => {
    const sql = [
      "CREATE TABLE order_items (id INT PRIMARY KEY);",
      "CREATE TABLE orderItems (id INT PRIMARY KEY);",
      "",
    ].join("\n");
    const { krs, warnings } = await translateInfraConfig(sql, {
      from: "db",
      inputName: "app",
      emitBindings: true,
    });
    expect(parseErrors(krs)).toEqual([]);
    for (const id of ["OrderItems", "OrderItems2"]) {
      expect(krs).toContain(`table ${id}Table`);
      expect(krs).toContain(`entity ${id} {`);
      expect(krs).toContain(`table App.${id}Table`);
      expect(krs).toContain(`usecase Manage${id} {`);
      expect(krs).toContain(`resource App.${id}Table {`);
    }
    expect(warnings).toEqual([
      { code: "table-id-renamed", params: { id: "OrderItems", renamedTo: "OrderItems2" } },
    ]);
  });

  it.each([
    [
      ["order_items", "orderItems", "order_items2"],
      ["OrderItems", "OrderItems3", "OrderItems2"],
    ],
    [
      ["order_items2", "order_items", "orderItems"],
      ["OrderItems2", "OrderItems", "OrderItems3"],
    ],
  ])("db: %j: a table whose own id looks suffixed keeps it", async (tables, ids) => {
    const sql = tables.map((t) => `CREATE TABLE ${t} (id INT PRIMARY KEY);`).join("\n");
    const { krs, warnings } = await translateInfraConfig(sql, { from: "db", inputName: "app" });
    expect(parseErrors(krs)).toEqual([]);
    expect(krs.match(/table \w+Table/g)).toEqual(ids.map((id) => `table ${id}Table`));
    expect(warnings).toEqual([
      { code: "table-id-renamed", params: { id: "OrderItems", renamedTo: "OrderItems3" } },
    ]);
  });

  it("db: an explicit database name that is not an id is refused", async () => {
    await expect(
      translateInfraConfig("CREATE TABLE a (id INT);\n", { from: "db", database: "1db" }),
    ).rejects.toThrow('database name "1db" is not a valid identifier');
  });

  it("compose: a realizes label that is not a reference is canonicalized, with a warning", async () => {
    const yaml = [
      "services:",
      "  api:",
      "    labels:",
      '      karasu/realizes: "Foo }, Foo, Shop.Api, }"',
      "  web-}:",
      "    image: web",
      "",
    ].join("\n");
    const { krs, warnings } = await translateInfraConfig(yaml, { from: "compose" });
    expect(parseErrors(krs)).toEqual([]);
    // `Foo }` and `Foo` name the same node: one line.
    expect(krs.match(/realizes Foo$/gm)).toHaveLength(1);
    expect(krs).toContain("realizes Shop.Api");
    // The naming heuristic goes through the same canonicalization, without a
    // warning about a name the user never wrote.
    expect(krs).toContain("realizes Web");
    expect(warnings).toEqual([
      {
        code: "realizes-target-rewritten",
        params: { unitName: "api", target: "Foo }", emitted: "Foo" },
      },
      { code: "realizes-target-ignored", params: { unitName: "api", target: "}" } },
    ]);
  });

  it("compose: a quoted realizes target is kept as written, so it still resolves", async () => {
    const yaml =
      'services:\n  api:\n    labels:\n      karasu/realizes: \'"order service", Shop."order service"\'\n';
    const { krs, warnings } = await translateInfraConfig(yaml, { from: "compose" });
    expect(parseErrors(krs)).toEqual([]);
    expect(krs).toContain('    realizes "order service"\n');
    expect(krs).toContain('    realizes Shop."order service"\n');
    expect(warnings).toEqual([]);
  });

  it("k8s: a realizes label with nothing usable leaves the TODO, as an unresolved one does", async () => {
    const yaml = [
      "apiVersion: apps/v1",
      "kind: Deployment",
      "metadata:",
      "  name: api",
      "  labels:",
      '    karasu/realizes: "}"',
      "",
    ].join("\n");
    const { krs, warnings } = await translateInfraConfig(yaml, { from: "k8s" });
    expect(parseErrors(krs)).toEqual([]);
    expect(krs).toContain("// TODO: realizes ?");
    expect(warnings).toEqual([
      { code: "realizes-target-ignored", params: { unitName: "api", target: "}" } },
      { code: "realizes-unresolved", params: { unitName: "api" } },
    ]);
  });

  it("wrangler: a binding name with a leading digit becomes an id", async () => {
    const toml = 'name = "w"\n\n[[kv_namespaces]]\nbinding = "2FA"\nid = "x"\n';
    const { krs } = await translateInfraConfig(toml, { from: "wrangler" });
    expect(parseErrors(krs)).toEqual([]);
    expect(krs).toContain("_2FA");
  });
});
