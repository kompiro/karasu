import { describe, it, expect } from "vitest";
import { Parser } from "../parser/parser.js";
import type { LogicalNodeKind } from "../types/ast.js";
import { applyKrsPatch } from "./krs-patch.js";

describe("applyKrsPatch", () => {
  // ── append ────────────────────────────────────────────────────────────────

  describe("append", () => {
    it("appends a new top-level block to the end", () => {
      const src = "system Foo {}";
      const result = applyKrsPatch(src, "append", undefined, "system Bar {}");
      expect(result).toEqual({ ok: true, source: "system Foo {}\nsystem Bar {}" });
    });

    it("appends to an empty source without leading newline", () => {
      const result = applyKrsPatch("", "append", undefined, "system Foo {}");
      expect(result).toEqual({ ok: true, source: "system Foo {}" });
    });

    it("returns error when content is missing", () => {
      const result = applyKrsPatch("system Foo {}", "append", undefined, undefined);
      expect(result).toEqual({ ok: false, error: "content is required for append" });
    });

    it("returns error when content is empty string", () => {
      const result = applyKrsPatch("system Foo {}", "append", undefined, "");
      expect(result).toEqual({ ok: false, error: "content is required for append" });
    });
  });

  // ── replace ───────────────────────────────────────────────────────────────

  describe("replace", () => {
    it("replaces a top-level node", () => {
      const src = "system Foo {}\n\nsystem Bar {}";
      const result = applyKrsPatch(src, "replace", "Foo", 'system Foo {\n  label: "Updated"\n}');
      expect(result).toEqual({
        ok: true,
        source: 'system Foo {\n  label: "Updated"\n}\n\nsystem Bar {}',
      });
    });

    it("replaces a child node", () => {
      const src = "system Foo {\n  service Bar {}\n  service Baz {}\n}";
      const result = applyKrsPatch(src, "replace", "Bar", 'service Bar {\n  label: "New"\n}');
      expect(result).toEqual({
        ok: true,
        source: 'system Foo {\n  service Bar {\n  label: "New"\n}\n  service Baz {}\n}',
      });
    });

    it("replaces a node to add a child (simulating insert-child)", () => {
      const src = "system Foo {\n  service Bar {}\n}";
      const result = applyKrsPatch(
        src,
        "replace",
        "Foo",
        "system Foo {\n  service Bar {}\n  service Baz {}\n}",
      );
      expect(result).toEqual({
        ok: true,
        source: "system Foo {\n  service Bar {}\n  service Baz {}\n}",
      });
    });

    it("returns error when targetNodeId is missing", () => {
      const result = applyKrsPatch("system Foo {}", "replace", undefined, "system Foo {}");
      expect(result).toEqual({ ok: false, error: "targetNodeId is required for replace" });
    });

    it("returns error when content is missing", () => {
      const result = applyKrsPatch("system Foo {}", "replace", "Foo", undefined);
      expect(result).toEqual({ ok: false, error: "content is required for replace" });
    });

    it("returns error when content is empty string", () => {
      const result = applyKrsPatch("system Foo {}", "replace", "Foo", "");
      expect(result).toEqual({ ok: false, error: "content is required for replace" });
    });

    it("returns error when targetNodeId is not found", () => {
      const result = applyKrsPatch("system Foo {}", "replace", "Unknown", "system Unknown {}");
      expect(result).toEqual({ ok: false, error: 'Node "Unknown" not found' });
    });
  });

  // ── remove ────────────────────────────────────────────────────────────────

  describe("remove", () => {
    it("removes a child node", () => {
      const src = "system Foo {\n  service Bar {}\n  service Baz {}\n}";
      const result = applyKrsPatch(src, "remove", "Bar");
      expect(result).toEqual({ ok: true, source: "system Foo {\n  service Baz {}\n}" });
    });

    it("removes a middle top-level node", () => {
      const src = "system Foo {}\n\nsystem Bar {}\n\nsystem Baz {}";
      const result = applyKrsPatch(src, "remove", "Bar");
      expect(result).toEqual({ ok: true, source: "system Foo {}\n\nsystem Baz {}" });
    });

    it("removes a trailing top-level node", () => {
      const src = "system Foo {}\n\nsystem Bar {}";
      const result = applyKrsPatch(src, "remove", "Bar");
      expect(result).toEqual({ ok: true, source: "system Foo {}\n" });
    });

    it("removes the first top-level node", () => {
      const src = "system Foo {}\n\nsystem Bar {}";
      const result = applyKrsPatch(src, "remove", "Foo");
      expect(result).toEqual({ ok: true, source: "system Bar {}" });
    });

    it("removes the only node", () => {
      const src = "system Foo {}";
      const result = applyKrsPatch(src, "remove", "Foo");
      expect(result).toEqual({ ok: true, source: "" });
    });

    it("removes a middle child node", () => {
      const src = "system Foo {\n  service A {}\n  service B {}\n  service C {}\n}";
      const result = applyKrsPatch(src, "remove", "B");
      expect(result).toEqual({
        ok: true,
        source: "system Foo {\n  service A {}\n  service C {}\n}",
      });
    });

    it("returns error when targetNodeId is missing", () => {
      const result = applyKrsPatch("system Foo {}", "remove", undefined);
      expect(result).toEqual({ ok: false, error: "targetNodeId is required for remove" });
    });

    it("returns error when targetNodeId is not found", () => {
      const result = applyKrsPatch("system Foo {}", "remove", "Unknown");
      expect(result).toEqual({ ok: false, error: 'Node "Unknown" not found' });
    });
  });

  // ── insert-child ──────────────────────────────────────────────────────────

  describe("insert-child", () => {
    it("inserts a child into a block that already has children", () => {
      const src = "system Foo {\n  service Bar {}\n}";
      const result = applyKrsPatch(src, "insert-child", "Foo", "service Baz {}");
      expect(result).toEqual({
        ok: true,
        source: "system Foo {\n  service Bar {}\n  service Baz {}\n}",
      });
    });

    it("inserts a child into an empty block (inline `{}`)", () => {
      const src = "system Foo {}";
      const result = applyKrsPatch(src, "insert-child", "Foo", "service Bar {}");
      expect(result).toEqual({
        ok: true,
        source: "system Foo {\n  service Bar {}\n}",
      });
    });

    it("inserts a multi-line child, preserving relative indentation", () => {
      const src = "system Foo {\n  service Existing {}\n}";
      const content = "service New {\n  usecase DoThing {}\n}";
      const result = applyKrsPatch(src, "insert-child", "Foo", content);
      expect(result).toEqual({
        ok: true,
        source:
          "system Foo {\n  service Existing {}\n  service New {\n    usecase DoThing {}\n  }\n}",
      });
    });

    it("inserts into a nested block at the correct indentation level", () => {
      const src = "system Outer {\n  service Inner {\n    domain Foo {}\n  }\n}";
      const result = applyKrsPatch(src, "insert-child", "Inner", "domain Bar {}");
      expect(result).toEqual({
        ok: true,
        source: "system Outer {\n  service Inner {\n    domain Foo {}\n    domain Bar {}\n  }\n}",
      });
    });

    it("normalizes content that arrives with extra leading indentation", () => {
      const src = "system Foo {}";
      // content indented by 4 spaces — should be normalised to childIndent (2 spaces)
      const result = applyKrsPatch(src, "insert-child", "Foo", "    service Bar {}");
      expect(result).toEqual({
        ok: true,
        source: "system Foo {\n  service Bar {}\n}",
      });
    });

    it("returns error when targetNodeId is missing", () => {
      const result = applyKrsPatch("system Foo {}", "insert-child", undefined, "service Bar {}");
      expect(result).toEqual({ ok: false, error: "targetNodeId is required for insert-child" });
    });

    it("returns error when content is missing", () => {
      const result = applyKrsPatch("system Foo {}", "insert-child", "Foo", undefined);
      expect(result).toEqual({ ok: false, error: "content is required for insert-child" });
    });

    it("returns error when content is empty string", () => {
      const result = applyKrsPatch("system Foo {}", "insert-child", "Foo", "");
      expect(result).toEqual({ ok: false, error: "content is required for insert-child" });
    });

    it("returns error when targetNodeId is not found", () => {
      const result = applyKrsPatch("system Foo {}", "insert-child", "Unknown", "service Bar {}");
      expect(result).toEqual({ ok: false, error: 'Node "Unknown" not found' });
    });
  });

  // ── org nodes (organization / team / member) ──────────────────────────────

  describe("org nodes", () => {
    const orgSrc = `organization ExampleOrg "Example Org" {
  team BackendTeam {
    label "バックエンドチーム"
    member AliceUser { label "Alice" }
  }
  team FrontendTeam { label "フロントエンドチーム" }
}`;

    it("replaces an organization block", () => {
      const replacement = `organization ExampleOrg "Example Org (updated)" {
  team BackendTeam { label "バックエンドチーム" }
}`;
      const result = applyKrsPatch(orgSrc, "replace", "ExampleOrg", replacement);
      expect(result).toEqual({ ok: true, source: replacement });
    });

    it("replaces a team block to add a sub-team", () => {
      const replacement = `team BackendTeam "バックエンドチーム" {
    member AliceUser { label "Alice" }
    team CoreSubTeam { label "コアサブチーム" }
  }`;
      const result = applyKrsPatch(orgSrc, "replace", "BackendTeam", replacement);
      expect(result).toMatchObject({ ok: true, source: expect.stringContaining("CoreSubTeam") });
      expect(result).toMatchObject({ ok: true, source: expect.stringContaining("FrontendTeam") });
    });

    it("removes a team block", () => {
      const result = applyKrsPatch(orgSrc, "remove", "FrontendTeam");
      expect(result).toMatchObject({
        ok: true,
        source: expect.not.stringContaining("FrontendTeam"),
      });
      expect(result).toMatchObject({ ok: true, source: expect.stringContaining("BackendTeam") });
    });

    it("replaces a member node inside a team", () => {
      const replacement = `member AliceUser "Alice Updated" {}`;
      const result = applyKrsPatch(orgSrc, "replace", "AliceUser", replacement);
      expect(result).toMatchObject({ ok: true, source: expect.stringContaining("Alice Updated") });
    });

    it("insert-child adds a sub-team to a team block", () => {
      const result = applyKrsPatch(
        orgSrc,
        "insert-child",
        "BackendTeam",
        'team CoreSubTeam "コア" {}',
      );
      expect(result).toMatchObject({ ok: true, source: expect.stringContaining("CoreSubTeam") });
      expect(result).toMatchObject({ ok: true, source: expect.stringContaining("FrontendTeam") });
    });
  });

  // ── deploy nodes ──────────────────────────────────────────────────────────

  describe("deploy nodes", () => {
    const deploySrc = `deploy Production {
  oci AppServer {
    image: "app:1.0"
  }
  oci DbServer {
    image: "db:5.7"
  }
}`;

    it("replaces a deploy block by id", () => {
      const replacement = `deploy Production {\n  oci AppServer {}\n}`;
      const result = applyKrsPatch(deploySrc, "replace", "Production", replacement);
      expect(result).toEqual({ ok: true, source: replacement });
    });

    it("replaces a DeployNode inside a deploy block", () => {
      const result = applyKrsPatch(
        deploySrc,
        "replace",
        "AppServer",
        'oci AppServer {\n    image: "app:2.0"\n  }',
      );
      expect(result).toMatchObject({ ok: true, source: expect.stringContaining("app:2.0") });
      expect(result).toMatchObject({ ok: true, source: expect.stringContaining("DbServer") });
    });

    it("removes a DeployNode inside a deploy block", () => {
      const result = applyKrsPatch(deploySrc, "remove", "AppServer");
      expect(result).toMatchObject({ ok: true, source: expect.not.stringContaining("AppServer") });
      expect(result).toMatchObject({ ok: true, source: expect.stringContaining("DbServer") });
    });
  });

  // ── ambiguous ID (same id across diagram types) ───────────────────────────

  describe("ambiguous ID", () => {
    it("returns error when the same id exists in both a logical node and an org team", () => {
      const src = `system SharedId {}\n\norganization Org {\n  team SharedId "Shared Team" {}\n}`;
      const result = applyKrsPatch(src, "replace", "SharedId", "system SharedId {}");
      expect(result).toEqual({
        ok: false,
        error: 'Ambiguous targetNodeId "SharedId": id matches nodes in multiple diagram types',
      });
    });

    it("returns error when the same id exists in both a deploy node and an org team", () => {
      const src = `deploy Env {\n  oci SharedId {}\n}\n\norganization Org {\n  team SharedId "Shared Team" {}\n}`;
      const result = applyKrsPatch(src, "replace", "SharedId", "oci SharedId {}");
      expect(result).toEqual({
        ok: false,
        error: 'Ambiguous targetNodeId "SharedId": id matches nodes in multiple diagram types',
      });
    });
  });
});

describe("a node without a block (#4371)", () => {
  const kinds: Record<LogicalNodeKind, { id: string; decl: string; frame: [string, string] }> = {
    system: { id: "X", decl: "system X", frame: ["", ""] },
    service: { id: "X", decl: "service X", frame: ["system S {", "}"] },
    domain: { id: "X", decl: "domain X", frame: ["service S {", "}"] },
    usecase: { id: "X", decl: "usecase X", frame: ["domain S {", "}"] },
    entity: { id: "X", decl: "entity X", frame: ["domain S {", "}"] },
    resource: { id: "DB.X", decl: "resource DB.X", frame: ["domain D {\n  usecase S {", "  }\n}"] },
    user: { id: "X", decl: "user X", frame: ["system S {", "}"] },
    client: { id: "X", decl: "client X", frame: ["system S {", "}"] },
    database: { id: "X", decl: "database X", frame: ["system S {", "}"] },
    queue: { id: "X", decl: "queue X", frame: ["system S {", "}"] },
    storage: { id: "X", decl: "storage X", frame: ["system S {", "}"] },
    table: { id: "X", decl: "table X", frame: ["system S {\n  database S2 {", "  }\n}"] },
    "queue-item": { id: "X", decl: "queue X", frame: ["system S {\n  queue S2 {", "  }\n}"] },
    bucket: { id: "X", decl: "bucket X", frame: ["system S {\n  storage S2 {", "  }\n}"] },
  };
  const headers = [
    "",
    " [external]",
    " @draft",
    ' [external, my-tag] @my-mark @deprecated(until: "a)b")',
  ];
  const cases = Object.entries(kinds).flatMap(([kind, k]) =>
    [...headers, ...(kind === "resource" ? [" #w", " [external] @draft #w"] : [])].map((h) => ({
      ...k,
      decl: k.decl + h,
    })),
  );

  /** The file with `middle` where the node stands, between two lines that must not change. */
  const file = ([open, close]: [string, string], middle: string) =>
    [open, "    // above", ...(middle ? [middle] : []), "    // below", close, "// end", ""].join(
      "\n",
    );
  const patched = (...args: Parameters<typeof applyKrsPatch>) => {
    const result = applyKrsPatch(...args);
    if (!result.ok) throw new Error(result.error);
    expect(syntaxErrors(result.source)).toEqual([]);
    return result.source;
  };

  it.each(cases)("remove, replace and insert-child keep every other line: $decl", (c) => {
    const source = file(c.frame, `    ${c.decl} // note`);
    expect(syntaxErrors(source)).toEqual([]);

    expect(patched(source, "remove", c.id)).toBe(file(c.frame, "    // note"));
    expect(patched(file(c.frame, `    ${c.decl}`), "remove", c.id)).toBe(file(c.frame, ""));
    const block = `${c.decl} { label "New" }`;
    expect(patched(source, "replace", c.id, block)).toBe(file(c.frame, `    ${block} // note`));
    expect(patched(source, "insert-child", c.id, 'label "New"')).toBe(
      file(c.frame, `    ${c.decl} {\n      label "New"\n    } // note`),
    );
  });

  it("opens the block after a header that runs over several lines", () => {
    const source = "system S {\n  service A\n    [external]\n    @draft\n  service B\n}";
    expect(patched(source, "insert-child", "A", "domain D {}")).toBe(
      "system S {\n  service A\n    [external]\n    @draft {\n    domain D {}\n  }\n  service B\n}",
    );
  });

  it("keeps words on one line apart", () => {
    const source = 'system S { service "A"service B }';
    expect(patched(source, "replace", "A", "service A")).toBe("system S { service A service B }");
    expect(patched(source, "remove", "A")).toBe("system S { service B }");
    expect(patched("system S { service A }", "remove", "A")).toBe("system S { }");
  });
});

describe("remove leaves the lines around the node as they are (#4371)", () => {
  it.each([
    [
      "a line without indentation",
      "service A // one\nservice B {}\nservice C\n",
      "service A // one\nservice C\n",
    ],
    ["the last line", "service A // one\nservice B", "service A // one\n"],
    [
      "CRLF line ends",
      "service A\r\n\r\nservice B\r\n\r\nservice C\r\n",
      "service A\r\n\r\nservice C\r\n",
    ],
    ["a file that opens with blank lines", "\nservice B\n\n  service C\n", "\n  service C\n"],
    ["a node after another on its line", "service A service B // two\n", "service A // two\n"],
  ])("%s", (_, source, expected) => {
    expect(applyKrsPatch(source, "remove", "B")).toEqual({ ok: true, source: expected });
  });
});

describe("a file where the end of a node is a guess (#4371)", () => {
  const refused = (source: string, id: string) =>
    (["remove", "replace", "insert-child"] as const).map((operation) => {
      const result = applyKrsPatch(source, operation, id, "service N {}");
      return result.ok ? result.source : result.error;
    });

  it.each([
    ["its own } is missing", "system S {\n  service A {\n  service B {}\n}\n", "{", 1],
    ["a tag list is open", "system S {\n  service A [x\n  service B [y]\n}\n", "[", 2],
    ["a tag list is open before {", "service A [x {\n}\nservice B {}\n", "[", 1],
    ["a parameter list is open", "service A @draft(\nservice B\n", "(", 1],
  ])("is refused when %s", (_, source, bracket, line) => {
    const error = `"${bracket}" at line ${line} has no partner. Fix that before changing a node`;
    expect(refused(source, "A")).toEqual([error, error, error]);
  });

  it.each([
    ["deploy P {\n  oci A\n  oci B {}\n}\n"],
    ["organization P {\n  team A\n  team B {}\n}\n"],
  ])("is refused when A without its { took the block of the next: %j", (source) => {
    const error = 'Node "A" is missing a "{". Fix that before changing it';
    expect(refused(source, "A")).toEqual([error, error, error]);
  });
});

function syntaxErrors(source: string): string[] {
  return Parser.parse(source)
    .diagnostics.filter((d) => d.severity === "error")
    .map((d) => d.code);
}
