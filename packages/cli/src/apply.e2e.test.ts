import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { applyKrs } from "@karasu-tools/core";
import { apply } from "./apply.js";
import { translate } from "./translate/index.js";

// ── Capture helpers (mirrors translate.e2e.test.ts) ───────────────────────────

function captureOutput(): { stdout: () => string; restore: () => void } {
  let out = "";
  const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    out += String(chunk);
    return true;
  });
  return {
    stdout: () => out,
    restore: () => stdoutSpy.mockRestore(),
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function mockStdin(content: string): () => void {
  const emitter = new EventEmitter() as NodeJS.ReadableStream & EventEmitter;
  emitter.setEncoding = vi.fn<typeof emitter.setEncoding>();

  const original = process.stdin;
  Object.defineProperty(process, "stdin", { value: emitter, writable: true });

  // Emit data asynchronously to simulate real stdin piping
  setTimeout(() => {
    if (content) emitter.emit("data", content);
    emitter.emit("end");
  }, 0);

  return () => {
    Object.defineProperty(process, "stdin", { value: original, writable: true });
  };
}

const applyIncoming = (existing: string, incoming: string) => applyKrs(existing, incoming).source;

// ── applyIncoming unit tests ───────────────────────────────────────────────────

describe("applyIncoming", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "karasu-apply-e2e-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // AT-0060-01
  it("appends a new block when the target file is empty", () => {
    const incoming = 'deploy "production" {\n  oci "api" {}\n}';
    const result = applyIncoming("", incoming);
    expect(result).toBe(incoming);
  });

  // AT-0060-02
  it("appends a new block when the node ID does not exist in the file", () => {
    const existing = "system ECommerce {}";
    const incoming = 'deploy "production" {\n  oci "api" {}\n}';
    const result = applyIncoming(existing, incoming);
    expect(result).toBe(existing + "\n" + incoming);
  });

  // AT-0060-03
  it("replaces an existing deploy block when the ID already exists", () => {
    const existing = 'deploy "production" {\n  oci "old-api" {}\n}';
    const incoming = 'deploy "production" {\n  oci "new-api" {}\n}';
    const result = applyIncoming(existing, incoming);
    expect(result).toBe(incoming);
    expect(result).not.toContain("old-api");
    expect(result).toContain("new-api");
  });

  // AT-0060-04
  it("replaces an existing logical node (system) when the ID already exists", () => {
    const existing = "system ECommerce {\n  service OrderService {}\n}";
    const incoming =
      "system ECommerce {\n  service OrderService {}\n  service PaymentService {}\n}";
    const result = applyIncoming(existing, incoming);
    expect(result).toBe(incoming);
    expect(result).toContain("PaymentService");
  });

  // AT-0060-05
  it("appends when incoming has a new node, replaces when it has an existing node", () => {
    const existing = 'system ECommerce {}\n\ndeploy "prod" {\n  oci "api" {}\n}';
    // incoming updates the deploy block and adds a new system
    const incoming = 'deploy "prod" {\n  oci "api-v2" {}\n}\n\nsystem Payments {}';
    const result = applyIncoming(existing, incoming);
    expect(result).toContain("system ECommerce {}");
    expect(result).toContain("api-v2");
    expect(result).not.toContain('oci "api" {}');
    expect(result).toContain("system Payments {}");
  });

  // AT-0060-06
  it("writes the result to the target file when the file does not exist", () => {
    const targetPath = join(tmpDir, "new.krs");
    expect(existsSync(targetPath)).toBe(false);

    const incoming = "system Foo {}";
    const result = applyIncoming("", incoming);
    writeFileSync(targetPath, result, "utf-8");

    expect(existsSync(targetPath)).toBe(true);
    expect(readFileSync(targetPath, "utf-8")).toBe(incoming);
  });

  // AT-0060-07
  it("writes the result to the target file when appending", () => {
    const targetPath = join(tmpDir, "arch.krs");
    writeFileSync(targetPath, "system ECommerce {}", "utf-8");

    const incoming = "system Payments {}";
    const existing = readFileSync(targetPath, "utf-8");
    const result = applyIncoming(existing, incoming);
    writeFileSync(targetPath, result, "utf-8");

    const content = readFileSync(targetPath, "utf-8");
    expect(content).toContain("system ECommerce {}");
    expect(content).toContain("system Payments {}");
  });

  it.each([
    [
      "in the file",
      "system Shop {\n  service Orders [external] // main\n  service Billing\n}\n",
      'service Orders { label "Orders" }',
      'system Shop {\n  service Orders [external] {\n    label "Orders"\n  } // main\n  service Billing\n}\n',
    ],
    [
      "in the incoming content",
      "system Shop {\n  service Orders {}\n  service Billing\n}\n",
      "service Orders [external] @draft\n",
      "system Shop {\n  service Orders [external] @draft {}\n  service Billing\n}\n",
    ],
    [
      "as a child of an incoming system",
      "system Shop {\n  service Orders {}\n  service Billing\n}\n",
      "system Shop {\n  service Orders [external]\n}\n",
      "system Shop {\n  service Orders [external] {}\n  service Billing\n}\n",
    ],
    [
      "appended",
      "system Shop {}",
      "service Orders @draft\n",
      "system Shop {}\nservice Orders @draft",
    ],
  ])("takes a node without a block whole, %s (#4371)", (_, existing, incoming, expected) => {
    expect(applyIncoming(existing, incoming)).toBe(expected);
  });

  // AT-0060-08
  it("leaves the file as it is when the incoming content is only a comment", () => {
    expect(applyIncoming("system Foo {}", "// just a comment")).toBe("system Foo {}");
  });

  // AT-0060-19
  it("replaces a database child of an existing system when all incoming children exist in target", () => {
    const existing =
      'system ShopSystem {\n  database OrderDB {\n    table OrdersTable { label "orders" }\n  }\n}';
    const incoming =
      'system ShopSystem {\n  database OrderDB {\n    table OrdersTable { label "orders" }\n    table OrderItemsTable { label "order_items" }\n  }\n}';
    const result = applyIncoming(existing, incoming);
    expect(result).toContain('table OrderItemsTable { label "order_items" }');
    expect(result.match(/database OrderDB \{/g)?.length).toBe(1);
  });

  // AT-0060-20
  it("preserves sibling nodes in the existing system when all incoming children already exist", () => {
    const existing =
      'system ShopSystem {\n  service OrderService {}\n  database OrderDB {\n    table OrdersTable { label "orders" }\n  }\n}';
    const incoming =
      'system ShopSystem {\n  database OrderDB {\n    table OrdersTable { label "orders" }\n    table OrderItemsTable { label "order_items" }\n  }\n}';
    const result = applyIncoming(existing, incoming);
    expect(result).toContain("service OrderService {}");
    expect(result).toContain('table OrderItemsTable { label "order_items" }');
    expect(result.match(/database OrderDB \{/g)?.length).toBe(1);
  });

  // AT-0060-21
  it("does not duplicate a system-wrapped database block when applied twice", () => {
    const incoming =
      'system ShopSystem {\n  database OrderDB {\n    table OrdersTable { label "orders" }\n  }\n}';
    const afterFirst = applyIncoming("", incoming);
    const afterSecond = applyIncoming(afterFirst, incoming);
    expect(afterSecond.match(/database OrderDB \{/g)?.length).toBe(1);
    expect(afterSecond.match(/system ShopSystem \{/g)?.length).toBe(1);
  });
});

// ── apply() integration tests (stdin + file I/O) ──────────────────────────────

describe("apply (stdin integration)", () => {
  let tmpDir: string;
  let restoreStdin: () => void;
  let exitSpy: ReturnType<typeof vi.spyOn>;
  let stderrSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "karasu-apply-stdin-"));
    exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as never);
    stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    restoreStdin?.();
    exitSpy.mockRestore();
    stderrSpy.mockRestore();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it.each([
    ["the file", "service A {\n  domain D {}\n", "service Z {}", 'arch.krs: "{" at line 1'],
    ["stdin", "service A {}\nservice B {}\n", "service A [x\nservice B {}", 'stdin: "[" at line 1'],
    [
      "the file (a comment)",
      "service A {}\n/* x\n",
      "service Z {}",
      "arch.krs: the comment or string at line 2",
    ],
    [
      "stdin (a comment)",
      "service A {}\n",
      "service A {} /* x",
      "stdin: the comment or string at line 1",
    ],
  ])(
    "exits with 1 and writes nothing when %s leaves something open (#4371, #4406)",
    async (_, source, incoming, error) => {
      const targetPath = join(tmpDir, "arch.krs");
      writeFileSync(targetPath, source, "utf-8");
      restoreStdin = mockStdin(incoming);
      await apply(targetPath);

      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining(error));
      expect(readFileSync(targetPath, "utf-8")).toBe(source);
    },
  );

  it("exits with 1 when a node cannot be replaced, and applies the others (#4371)", async () => {
    const targetPath = join(tmpDir, "arch.krs");
    const source = "deploy P {\n  oci A\n  oci B {}\n}\nservice C\n";
    writeFileSync(targetPath, source, "utf-8");
    restoreStdin = mockStdin("deploy P { oci A {} }\nservice C [x]");
    await apply(targetPath);

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(stderrSpy).toHaveBeenCalledWith(
      expect.stringContaining('deploy "P": the one in the file is missing a "{"'),
    );
    expect(readFileSync(targetPath, "utf-8")).toBe(source.replace("service C", "service C [x]"));
  });

  describe("says what it could not apply (#4406)", () => {
    const run = async (existing: string, incoming: string) => {
      const targetPath = join(tmpDir, "arch.krs");
      writeFileSync(targetPath, existing, "utf-8");
      restoreStdin = mockStdin(incoming);
      await apply(targetPath);
      return {
        content: readFileSync(targetPath, "utf-8"),
        stderr: stderrSpy.mock.calls.map((call: unknown[]) => String(call[0])).join(""),
      };
    };
    const EDGES = "system S {\n  service A {}\n  service B {}\n  A -> B #x\n}\n";

    it("writes nothing when stdin has an error, and says where", async () => {
      const { content, stderr } = await run("service X {}\n", 'service A {}\nA -> X "calls"\n');
      expect(content).toBe("service X {}\n");
      expect(stderr).toMatch(/Error\[KRS\d+\]: stdin:2:1: /);
      expect(stderr).toContain("Nothing was applied");
      expect(exitSpy).toHaveBeenCalledWith(1);
    });

    it("applies stdin with a warning, such as a reference to a node it does not hold", async () => {
      const { content } = await run("system S {}\n", "system S { service A { A -> Gone } }");
      expect(content).toContain("A -> Gone");
      expect(exitSpy).not.toHaveBeenCalled();
    });

    it("writes nothing when the two are right alone and wrong together", async () => {
      const { content, stderr } = await run(EDGES, "service A { A -> B #x }");
      expect(content).toBe(EDGES);
      expect(stderr).toMatch(/Error\[KRS\d+\]: .*arch\.krs/);
      expect(stderr).toContain("Nothing was applied");
      expect(exitSpy).toHaveBeenCalledWith(1);
    });

    it("does not mind an error the file already had, wherever its line goes", async () => {
      const broken = EDGES.replace("service A {}", "service A { A -> B #x }");
      const { content } = await run(broken, 'import "./lib.krs"\nsystem S { label "New" }');
      expect(content).toBe(broken);
      expect(exitSpy).toHaveBeenCalledWith(1); // lib.krs is not there

      exitSpy.mockClear();
      const { content: labelled } = await run(broken, 'system S {\n  label "New"\n}');
      expect(labelled).toBe(broken.replace("{\n", '{\n  label "New"\n'));
      expect(exitSpy).not.toHaveBeenCalled();
    });

    it("minds an error of the same kind that comes on top of the file's own", async () => {
      const broken = EDGES.replace("service A {}", "service A { A -> B #x }");
      const { content, stderr } = await run(broken, "service B { B -> A #x }");
      expect(content).toBe(broken);
      expect(stderr).toContain("Nothing was applied");
      expect(exitSpy).toHaveBeenCalledWith(1);
    });

    it("applies the rest when a block has no one place, and exits with 1", async () => {
      const { content, stderr } = await run(
        "service A {}\nsystem S { service A {} }\n",
        "queue Q {}\nservice A { domain D {} }\n",
      );
      expect(content).toBe("service A {}\nsystem S { service A {} }\n\nqueue Q {}\n");
      expect(stderr).toBe(
        'Warning: stdin:2: did not apply service "A": the file has it 2 times, at lines 1, 2\n',
      );
      expect(exitSpy).toHaveBeenCalledWith(1);
    });
  });

  it.each<[string, string, Parameters<typeof translate>[1]]>([
    [
      "docker-compose.yml",
      "services:\n  api:\n    image: api:1\n  db:\n    image: postgres\n",
      { from: "compose" },
    ],
    [
      "k8s.yaml",
      ["a", "b"]
        .flatMap((ns) => ["Deployment", "CronJob"].map((kind) => [kind, ns]))
        .map(([kind, ns]) => `kind: ${kind}\nmetadata:\n  name: api\n  namespace: ${ns}\n`)
        .join("---\n"),
      { from: "k8s" },
    ],
    [
      "api.yaml",
      'openapi: "3.0.0"\ninfo:\n  title: Order API\npaths:\n  /orders:\n    post:\n      operationId: placeOrder\n',
      { from: "openapi", system: "Shop", emitBindings: true },
    ],
    [
      "schema.sql",
      "CREATE TABLE orders (id BIGINT PRIMARY KEY, user_id BIGINT NOT NULL);\nCREATE TABLE users (id BIGINT PRIMARY KEY);\n",
      { from: "db", database: "OrderDB" },
    ],
    [
      "schema.sql",
      "CREATE TABLE orders (id BIGINT PRIMARY KEY, user_id BIGINT NOT NULL);\nCREATE TABLE users (id BIGINT PRIMARY KEY);\n",
      { from: "db", database: "OrderDB", system: "Shop" },
    ],
    [
      "wrangler.toml",
      'name = "shop-api"\n[[d1_databases]]\nbinding = "DB"\n[[kv_namespaces]]\nbinding = "CACHE"\n[[queues.producers]]\nbinding = "JOBS"\nqueue = "jobs"\n',
      { from: "wrangler" },
    ],
  ])("applying the translation of %s again changes nothing (%#)", async (name, text, options) => {
    const inputPath = join(tmpDir, name);
    writeFileSync(inputPath, text);
    const capture = captureOutput();
    await translate(inputPath, options);
    capture.restore();
    const translated = capture.stdout();

    // Beside hand-written blocks, so that the first time is not a plain copy.
    const targetPath = join(tmpDir, "arch.krs");
    writeFileSync(targetPath, "// mine\nservice Mine {}\n");
    const contents: string[] = [];
    for (let i = 0; i < 2; i++) {
      restoreStdin = mockStdin(translated);
      await apply(targetPath);
      restoreStdin();
      contents.push(readFileSync(targetPath, "utf-8"));
    }
    expect(contents[0]).toMatch(/^\/\/ mine\nservice Mine \{\}\n\n\S/);
    expect(contents[1]).toBe(contents[0]);
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it("keeps what was added by hand to the output of wrangler", async () => {
    const inputPath = join(tmpDir, "wrangler.toml");
    writeFileSync(inputPath, 'name = "shop"\n[[kv_namespaces]]\nbinding = "CACHE"\n');
    const capture = captureOutput();
    await translate(inputPath, { from: "wrangler" });
    capture.restore();
    const translated = capture.stdout();
    const byHand = translated
      .replace(/(service \w+[^{\n]*\{\n)/, "$1    domain Orders { usecase PlaceOrder {} }\n")
      .replace(/(database CACHE[^{\n]*\{)(\s*\})/, "$1\n    table Sessions {}\n  }")
      .replace(/(\w+ --> CACHE)/, '$1 "sessions" #cache');
    for (const text of ["domain Orders", "table Sessions", "#cache"]) {
      expect(byHand).toContain(text);
    }
    const targetPath = join(tmpDir, "arch.krs");
    writeFileSync(targetPath, byHand);
    restoreStdin = mockStdin(translated);
    await apply(targetPath);
    expect(readFileSync(targetPath, "utf-8")).toBe(byHand);
    expect(exitSpy).not.toHaveBeenCalled();
  });

  // AT-0060-09
  it("creates a new file when target does not exist", async () => {
    const targetPath = join(tmpDir, "deploy.krs");
    const content = 'deploy "production" {\n  oci "api" {}\n}';
    restoreStdin = mockStdin(content);

    await apply(targetPath);

    expect(existsSync(targetPath)).toBe(true);
    expect(readFileSync(targetPath, "utf-8")).toBe(content);
    expect(exitSpy).not.toHaveBeenCalled();
  });

  // AT-0060-10
  it("appends to an existing file when node ID differs", async () => {
    const targetPath = join(tmpDir, "deploy.krs");
    writeFileSync(targetPath, 'deploy "prod" {\n  oci "api" {}\n}', "utf-8");

    restoreStdin = mockStdin('deploy "staging" {\n  oci "api" {}\n}');
    await apply(targetPath);

    const content = readFileSync(targetPath, "utf-8");
    expect(content).toContain('deploy "prod"');
    expect(content).toContain('deploy "staging"');
    expect(exitSpy).not.toHaveBeenCalled();
  });

  // AT-0060-11
  it("replaces an existing node when node ID matches", async () => {
    const targetPath = join(tmpDir, "deploy.krs");
    writeFileSync(targetPath, 'deploy "prod" {\n  oci "api-v1" {}\n}', "utf-8");

    restoreStdin = mockStdin('deploy "prod" {\n  oci "api-v2" {}\n}');
    await apply(targetPath);

    const content = readFileSync(targetPath, "utf-8");
    expect(content).toContain("api-v2");
    expect(content).not.toContain("api-v1");
    expect(exitSpy).not.toHaveBeenCalled();
  });

  // AT-0060-12
  it("exits with code 1 and prints error when stdin is empty", async () => {
    const targetPath = join(tmpDir, "deploy.krs");
    restoreStdin = mockStdin("");

    await apply(targetPath);

    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("stdin is empty"));
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(existsSync(targetPath)).toBe(false);
  });
});

// ── translate | apply pipeline tests ─────────────────────────────────────────

describe("translate | apply pipeline — openapi", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "karasu-apply-openapi-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // AT-0060-13
  it("appends a new service block translated from OpenAPI to an empty file", async () => {
    const inputPath = join(tmpDir, "order-api.yaml");
    writeFileSync(
      inputPath,
      `
openapi: "3.0.0"
info:
  title: Order API
paths:
  /orders:
    post:
      operationId: placeOrder
  /orders/{id}:
    get:
      operationId: getOrder
`,
    );

    const capture = captureOutput();
    await translate(inputPath, { from: "openapi", service: "OrderService" });
    capture.restore();

    const translated = capture.stdout();
    const targetPath = join(tmpDir, "arch.krs");
    const result = applyIncoming("", translated);
    writeFileSync(targetPath, result, "utf-8");

    const content = readFileSync(targetPath, "utf-8");
    expect(content).toContain("service OrderService {");
    expect(content).toContain("usecase ManageOrders");
  });

  // AT-0060-14
  it("replaces an existing service block when the service ID matches", async () => {
    const inputPath = join(tmpDir, "order-api.yaml");
    writeFileSync(
      inputPath,
      `
openapi: "3.0.0"
info:
  title: Order API
paths:
  /orders:
    post:
      operationId: placeOrder
`,
    );

    // Initial translation → create file
    const capture1 = captureOutput();
    await translate(inputPath, { from: "openapi", service: "OrderService" });
    capture1.restore();
    const targetPath = join(tmpDir, "arch.krs");
    writeFileSync(targetPath, applyIncoming("", capture1.stdout()), "utf-8");

    // Update the spec with a new endpoint
    writeFileSync(
      inputPath,
      `
openapi: "3.0.0"
info:
  title: Order API
paths:
  /orders:
    post:
      operationId: placeOrder
  /orders/{id}/cancel:
    post:
      operationId: cancelOrder
`,
    );

    // Second translation → apply (should replace, not duplicate)
    const capture2 = captureOutput();
    await translate(inputPath, { from: "openapi", service: "OrderService" });
    capture2.restore();
    const result = applyIncoming(readFileSync(targetPath, "utf-8"), capture2.stdout());
    writeFileSync(targetPath, result, "utf-8");

    const content = readFileSync(targetPath, "utf-8");
    // The new operation should be reflected in the regenerated grouped usecase description
    expect(content).toContain("POST /orders/{id}/cancel");
    // Service block should appear exactly once
    expect(content.match(/service OrderService \{/g)?.length).toBe(1);
  });

  // AT-0060-15
  it("appends a second service block when a different service ID is translated", async () => {
    const targetPath = join(tmpDir, "arch.krs");
    writeFileSync(targetPath, "service OrderService {\n  usecase PlaceOrder {}\n}", "utf-8");

    const inputPath = join(tmpDir, "payment-api.yaml");
    writeFileSync(
      inputPath,
      `
openapi: "3.0.0"
info:
  title: Payment API
paths:
  /payments:
    post:
      operationId: createPayment
`,
    );

    const capture = captureOutput();
    await translate(inputPath, { from: "openapi", service: "PaymentService" });
    capture.restore();

    const result = applyIncoming(readFileSync(targetPath, "utf-8"), capture.stdout());
    writeFileSync(targetPath, result, "utf-8");

    const content = readFileSync(targetPath, "utf-8");
    expect(content).toContain("service OrderService {");
    expect(content).toContain("service PaymentService {");
    expect(content).toContain("usecase ManagePayments");
  });
});

describe("translate | apply pipeline — db", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "karasu-apply-db-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  // AT-0060-16
  it("appends a new database block translated from SQL to an empty file", async () => {
    const inputPath = join(tmpDir, "schema.sql");
    writeFileSync(
      inputPath,
      `
CREATE TABLE orders (id BIGINT PRIMARY KEY, user_id BIGINT NOT NULL);
CREATE TABLE order_items (id BIGINT PRIMARY KEY, order_id BIGINT NOT NULL);
`,
    );

    const capture = captureOutput();
    await translate(inputPath, { from: "db", database: "OrderDB" });
    capture.restore();

    const targetPath = join(tmpDir, "arch.krs");
    const result = applyIncoming("", capture.stdout());
    writeFileSync(targetPath, result, "utf-8");

    const content = readFileSync(targetPath, "utf-8");
    expect(content).toContain("database OrderDB {");
    expect(content).toContain("  table OrdersTable {");
    expect(content).toContain("      - order_items — name suffix + inferred FK column to orders");
  });

  // AT-0060-19: the entity scaffold (a top-level `domain` sharing the database id)
  // must survive apply alongside the physical `database` block: apply tells the
  // two apart by their kind.
  it("preserves the entity-scaffold domain alongside the database block on apply", async () => {
    const inputPath = join(tmpDir, "schema.sql");
    writeFileSync(
      inputPath,
      `CREATE TABLE customers (id BIGINT PRIMARY KEY);
CREATE TABLE orders (id BIGINT PRIMARY KEY, customer_id BIGINT NOT NULL REFERENCES customers(id));`,
    );

    const capture = captureOutput();
    await translate(inputPath, { from: "db", database: "OrderDB" });
    capture.restore();

    const targetPath = join(tmpDir, "arch.krs");
    writeFileSync(targetPath, applyIncoming("", capture.stdout()), "utf-8");

    const content = readFileSync(targetPath, "utf-8");
    // Both the physical block and the provisional entity domain are present.
    expect(content).toContain("database OrderDB {");
    expect(content).toContain("domain OrderDB {");
    expect(content).toContain("  entity Orders {");
    expect(content).toContain("    Orders -> Customers");
  });

  // AT-0060-17
  it("keeps one database block when the same translate output is applied again", async () => {
    const inputPath = join(tmpDir, "schema.sql");
    writeFileSync(inputPath, `CREATE TABLE orders (id BIGINT PRIMARY KEY);`);

    const capture1 = captureOutput();
    await translate(inputPath, { from: "db", database: "OrderDB" });
    capture1.restore();
    const targetPath = join(tmpDir, "arch.krs");
    writeFileSync(targetPath, applyIncoming("", capture1.stdout()), "utf-8");

    // Apply the same output again
    const capture2 = captureOutput();
    await translate(inputPath, { from: "db", database: "OrderDB" });
    capture2.restore();
    const result = applyIncoming(readFileSync(targetPath, "utf-8"), capture2.stdout());
    writeFileSync(targetPath, result, "utf-8");

    const content = readFileSync(targetPath, "utf-8");
    expect(content).toBe(capture1.stdout());
  });

  // AT-0060-18
  it("appends a second database block when a different database ID is translated", async () => {
    const targetPath = join(tmpDir, "arch.krs");
    writeFileSync(
      targetPath,
      'database OrderDB {\n  table OrdersTable { label "orders" }\n}',
      "utf-8",
    );

    const inputPath = join(tmpDir, "user_schema.sql");
    writeFileSync(inputPath, `CREATE TABLE users (id BIGINT PRIMARY KEY);`);

    const capture = captureOutput();
    await translate(inputPath, { from: "db", database: "UserDB" });
    capture.restore();

    const result = applyIncoming(readFileSync(targetPath, "utf-8"), capture.stdout());
    writeFileSync(targetPath, result, "utf-8");

    const content = readFileSync(targetPath, "utf-8");
    expect(content).toContain("database OrderDB {");
    expect(content).toContain("database UserDB {");
    expect(content).toContain('table UsersTable { label "users" }');
  });
});
