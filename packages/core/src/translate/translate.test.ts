import { describe, it, expect } from "vitest";
import { translateInfraConfig, wrapInSystem, SYSTEM_NAME_PATTERN } from "./translate.js";
import { Parser } from "../parser/parser.js";

// ---------------------------------------------------------------------------
// wrapInSystem
// ---------------------------------------------------------------------------

describe("wrapInSystem", () => {
  it("indents non-empty lines by 2 spaces and adds system wrapper", () => {
    const body = `service Foo {\n  usecase Bar {}\n}\n`;
    expect(wrapInSystem(body, "Orders")).toBe(
      `system Orders {\n  service Foo {\n    usecase Bar {}\n  }\n}\n`,
    );
  });

  it("preserves blank lines inside body as truly blank (no trailing spaces)", () => {
    const body = `service A {}\n\nservice B {}\n`;
    expect(wrapInSystem(body, "Acme")).toBe(`system Acme {\n  service A {}\n\n  service B {}\n}\n`);
  });

  it("handles empty body", () => {
    expect(wrapInSystem("", "Empty")).toBe(`system Empty {\n}\n`);
  });

  it("handles body that is only newlines", () => {
    expect(wrapInSystem("\n\n", "Empty")).toBe(`system Empty {\n}\n`);
  });

  it("accepts an id with letters outside ASCII (#3790)", () => {
    const out = wrapInSystem("service Foo {}\n", "注文");
    expect(out).toBe("system 注文 {\n  service Foo {}\n}\n");
    expect(Parser.parse(out).diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  });

  it("throws on invalid identifier — space in name", () => {
    expect(() => wrapInSystem("service Foo {}\n", "bad name")).toThrow(/not a valid identifier/);
  });

  it("throws on invalid identifier — empty string", () => {
    expect(() => wrapInSystem("service Foo {}\n", "")).toThrow(/not a valid identifier/);
  });

  it("throws on invalid identifier — leading digit", () => {
    expect(() => wrapInSystem("service Foo {}\n", "1Leading")).toThrow(/not a valid identifier/);
  });

  it("accepts underscore-leading identifiers", () => {
    const out = wrapInSystem("service Foo {}\n", "_Root");
    expect(out).toContain("system _Root {");
  });

  it("accepts identifiers with digits after the first character", () => {
    const out = wrapInSystem("service Foo {}\n", "System2");
    expect(out).toContain("system System2 {");
  });
});

// ---------------------------------------------------------------------------
// SYSTEM_NAME_PATTERN
// ---------------------------------------------------------------------------

describe("SYSTEM_NAME_PATTERN", () => {
  it("accepts simple alpha identifiers", () => {
    expect(SYSTEM_NAME_PATTERN.test("Orders")).toBe(true);
  });

  it("accepts identifiers with underscores and digits", () => {
    expect(SYSTEM_NAME_PATTERN.test("my_system_2")).toBe(true);
  });

  it("rejects names with spaces", () => {
    expect(SYSTEM_NAME_PATTERN.test("my system")).toBe(false);
  });

  it("rejects names starting with a digit", () => {
    expect(SYSTEM_NAME_PATTERN.test("2system")).toBe(false);
  });

  it("rejects empty string", () => {
    expect(SYSTEM_NAME_PATTERN.test("")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// translateInfraConfig — format dispatch
// ---------------------------------------------------------------------------

describe("translateInfraConfig — format dispatch", () => {
  const COMPOSE_INPUT = `
name: production
services:
  order-service:
    image: order-service:1.0.0
`;

  const K8S_INPUT = `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: order-service
  namespace: production
spec:
  template:
    spec:
      containers:
        - name: app
          image: order-service:1.0.0
`;

  const OPENAPI_INPUT = `
openapi: "3.0.0"
info:
  title: Orders API
paths:
  /orders:
    get:
      operationId: listOrders
`;

  const DB_INPUT = `CREATE TABLE orders (id BIGINT PRIMARY KEY);`;

  it("dispatches compose format to ComposeTranslator", async () => {
    const result = await translateInfraConfig(COMPOSE_INPUT, { from: "compose" });
    expect(result.krs).toContain('deploy "production" {');
    expect(result.krs).toContain('oci "order-service" {');
  });

  it("dispatches k8s format to K8sTranslator", async () => {
    const result = await translateInfraConfig(K8S_INPUT, { from: "k8s" });
    expect(result.krs).toContain('deploy "production" {');
    expect(result.krs).toContain('oci "order-service" {');
  });

  it("dispatches openapi format to OpenApiTranslator", async () => {
    const result = await translateInfraConfig(OPENAPI_INPUT, { from: "openapi" });
    expect(result.krs).toContain("service Orders");
  });

  it("dispatches db format to DbTranslator", async () => {
    const result = await translateInfraConfig(DB_INPUT, { from: "db" });
    expect(result.krs).toContain("database");
    expect(result.krs).toContain("table OrdersTable");
  });

  it("dispatches wrangler format to WranglerTranslator", async () => {
    const result = await translateInfraConfig(`name = "hato"\n`, { from: "wrangler" });
    expect(result.krs).toContain("system Hato {");
    expect(result.krs).toContain('deploy "hato" {');
  });
});

// ---------------------------------------------------------------------------
// translateInfraConfig — system wrapping
// ---------------------------------------------------------------------------

describe("translateInfraConfig — system wrapping", () => {
  const OPENAPI_INPUT = `
openapi: "3.0.0"
info:
  title: Orders
paths:
  /orders:
    get: {}
`;

  const DB_INPUT = `CREATE TABLE orders (id BIGINT PRIMARY KEY);`;

  const COMPOSE_INPUT = `
services:
  order-service:
    image: order-service:1.0.0
`;

  const K8S_INPUT = `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: order-service
  namespace: prod
spec:
  template:
    spec:
      containers:
        - name: order-service
          image: order-service:1.0.0
`;

  it("wraps openapi output in system block when system is provided", async () => {
    const result = await translateInfraConfig(OPENAPI_INPUT, {
      from: "openapi",
      system: "OrderSystem",
    });
    expect(result.krs.startsWith("system OrderSystem {")).toBe(true);
    expect(result.warnings).toHaveLength(0);
  });

  it("wraps db output in system block when system is provided", async () => {
    const result = await translateInfraConfig(DB_INPUT, {
      from: "db",
      database: "OrderDB",
      system: "OrderSystem",
    });
    expect(result.krs.startsWith("system OrderSystem {")).toBe(true);
    expect(result.warnings).toHaveLength(0);
  });

  it("ignores system for compose and emits a warning", async () => {
    const result = await translateInfraConfig(COMPOSE_INPUT, {
      from: "compose",
      system: "Orders",
    });
    expect(result.krs).not.toContain("system Orders {");
    expect(result.warnings).toEqual([{ code: "system-ignored", params: {} }]);
  });

  it("ignores system for k8s and emits a warning", async () => {
    const result = await translateInfraConfig(K8S_INPUT, {
      from: "k8s",
      system: "Orders",
    });
    expect(result.krs).not.toContain("system Orders {");
    expect(result.warnings).toEqual([{ code: "system-ignored", params: {} }]);
  });

  it("does not wrap when system is undefined", async () => {
    const result = await translateInfraConfig(OPENAPI_INPUT, { from: "openapi" });
    expect(result.krs.startsWith("service")).toBe(true);
    expect(result.warnings).toHaveLength(0);
  });

  it("lets wrangler self-wrap: system overrides the derived name without a warning", async () => {
    const result = await translateInfraConfig(`name = "hato"\n`, {
      from: "wrangler",
      system: "MyApp",
    });
    expect(result.krs.startsWith("system MyApp {")).toBe(true);
    expect(result.warnings).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// translateInfraConfig — warnings propagated from realizes
// ---------------------------------------------------------------------------

describe("translateInfraConfig — warnings propagated from realizes", () => {
  it("includes warnings from compose translator when realizes is unresolvable", async () => {
    // 'app' has no hyphen and no map entry → realizes is unresolvable → warning
    const input = `
services:
  app:
    image: app:1.0.0
`;
    const result = await translateInfraConfig(input, { from: "compose" });
    expect(result.warnings).toEqual([{ code: "realizes-unresolved", params: { unitName: "app" } }]);
  });

  it("propagates warning from realizes when mapFile is provided but unit is absent", async () => {
    // Use a non-hyphen service name: 'monolith' won't resolve via heuristic
    // (needs a hyphen) and is not in the map → warning expected.
    const noHyphenInput = `
services:
  monolith:
    image: monolith:1.0.0
`;
    const mapFile = "other-service: OtherService\n";
    const result = await translateInfraConfig(noHyphenInput, { from: "compose", mapFile });
    expect(result.warnings).toEqual([
      { code: "realizes-unresolved", params: { unitName: "monolith" } },
    ]);
  });

  it("returns empty warnings array when all realizes are resolved", async () => {
    const input = `
services:
  order-service:
    image: order-service:1.0.0
`;
    const result = await translateInfraConfig(input, { from: "compose" });
    expect(result.warnings).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// translateInfraConfig — options passthrough
// ---------------------------------------------------------------------------

describe("translateInfraConfig — options passthrough", () => {
  it("passes inputName to the translator context (used as deploy name fallback)", async () => {
    // When compose YAML has no `name:` key, inputName is used as the deploy name.
    const input = `
services:
  api:
    image: api:1.0.0
`;
    const result = await translateInfraConfig(input, {
      from: "compose",
      inputName: "my-deployment",
    });
    expect(result.krs).toContain('deploy "my-deployment" {');
  });

  it("passes mapFile content to resolve realizes via map lookup", async () => {
    const input = `
services:
  app:
    image: app:1.0.0
`;
    const result = await translateInfraConfig(input, {
      from: "compose",
      mapFile: "app: ECommerce\n",
    });
    expect(result.krs).toContain("realizes ECommerce");
    expect(result.warnings).toHaveLength(0);
  });

  it("passes service option to openapi translator", async () => {
    const input = `
openapi: "3.0.0"
info:
  title: Generic
paths:
  /items:
    get: {}
`;
    const result = await translateInfraConfig(input, {
      from: "openapi",
      service: "MyService",
    });
    expect(result.krs).toContain("service MyService {");
  });

  it("passes database option to db translator", async () => {
    const input = `CREATE TABLE users (id BIGINT PRIMARY KEY);`;
    const result = await translateInfraConfig(input, {
      from: "db",
      database: "MyDB",
    });
    expect(result.krs).toContain("database MyDB {");
  });
});

describe("siblings of the output have different ids (#4432)", () => {
  const errorsOf = (krs: string) =>
    Parser.parse(krs).diagnostics.filter((d) => d.severity === "error");
  const sql = "CREATE TABLE orders (id BIGINT PRIMARY KEY);";
  const workload = (kind: string, name: string, namespace?: string) =>
    `kind: ${kind}\nmetadata:\n  name: ${name}\n${namespace ? `  namespace: ${namespace}\n` : ""}`;
  const k8s = (...workloads: string[]) =>
    translateInfraConfig(workloads.join("---\n"), { from: "k8s" });

  it.each([{}, { emitBindings: true }, { granularity: "table" as const }])(
    "db in a system, with %o",
    async (flags) => {
      const options = { from: "db" as const, database: "OrderDB", ...flags };
      const { krs } = await translateInfraConfig(sql, { ...options, system: "Shop" });
      expect(errorsOf(krs)).toEqual([]);
      const ids = Parser.parse(krs).value.systems[0].children.map((n) => n.id);
      expect(new Set(ids).size).toBe(ids.length);
    },
  );

  it("db names the domain after the database, and adds Domain only in a system", async () => {
    const options = { from: "db" as const, database: "OrderDB" };
    const flat = await translateInfraConfig(sql, options);
    const wrapped = await translateInfraConfig(sql, { ...options, system: "Shop" });
    expect(flat.krs).toContain("\ndomain OrderDB {");
    expect(wrapped.krs).toContain("\n  domain OrderDBDomain {");
    expect(wrapped.krs).toContain("table OrderDB.OrdersTable");
  });

  it("k8s puts each workload in the deploy of its namespace", async () => {
    const { krs, warnings } = await k8s(
      workload("Deployment", "api", "staging"),
      workload("Deployment", "api", "production"),
      workload("Deployment", "web", "staging"),
      workload("Deployment", "api"),
    );
    expect(errorsOf(krs)).toEqual([]);
    expect(Parser.parse(krs).value.deploys.map((d) => [d.id, d.nodes.map((n) => n.id)])).toEqual([
      ["staging", ["api", "web"]],
      ["production", ["api"]],
      ["default", ["api"]],
    ]);
    expect(warnings.filter((w) => w.code === "workload-id-renamed")).toEqual([]);
  });

  it("k8s renames a workload whose name another one of the namespace has", async () => {
    const { krs, warnings } = await k8s(
      workload("Deployment", "api", "prod"),
      workload("CronJob", "api", "prod"),
      workload("Deployment", "api2", "prod"),
    );
    expect(errorsOf(krs)).toEqual([]);
    expect(Parser.parse(krs).value.deploys[0].nodes.map((n) => [n.kind, n.id])).toEqual([
      ["oci", "api"],
      ["job", "api3"],
      ["oci", "api2"],
    ]);
    expect(warnings).toContainEqual({
      code: "workload-id-renamed",
      params: { namespace: "prod", id: "api", renamedTo: "api3" },
    });
  });

  it("k8s names a renamed workload by its new id when realizes is unresolved", async () => {
    const { warnings } = await k8s(workload("Deployment", "api"), workload("Job", "api"));
    expect(
      warnings.flatMap((w) => (w.code === "realizes-unresolved" ? [w.params.unitName] : [])),
    ).toEqual(["api", "api2"]);
  });

  it("k8s writes no deploy for a namespace whose workloads have no name", async () => {
    const { krs } = await k8s(
      workload("Deployment", "api", "prod"),
      "kind: Job\nmetadata:\n  namespace: jobs\n",
    );
    expect(Parser.parse(krs).value.deploys.map((d) => d.id)).toEqual(["prod"]);
  });

  it("wrangler keeps a store apart from a Worker of the same name", async () => {
    const toml = 'name = "DBStore"\n[[d1_databases]]\nbinding = "DB"\n';
    const { krs } = await translateInfraConfig(toml, { from: "wrangler" });
    expect(errorsOf(krs)).toEqual([]);
    expect(Parser.parse(krs).value.deploys[0].nodes.map((n) => [n.kind, n.id])).toEqual([
      ["function", "DBStore"],
      ["store", "DBStore2"],
    ]);
  });
});
