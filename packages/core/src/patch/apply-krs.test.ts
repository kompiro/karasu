import { describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import type { KrsFile, KrsNode } from "../types/ast.js";
import { applyKrs } from "./apply-krs.js";

/** Apply without a refusal, check that a second time changes nothing, and return the text. */
function applied(existing: string, incoming: string): string {
  expect(errorsOf(incoming)).toEqual([]);
  const { source, refused } = applyKrs(existing, incoming);
  expect(refused).toEqual([]);
  expect(errorsOf(source)).toEqual(errorsOf(existing));
  expect(applyKrs(source, incoming)).toEqual({ source, refused: [] });
  return source;
}

function errorsOf(source: string): string[] {
  return Parser.parse(source).diagnostics.flatMap((d) => (d.severity === "error" ? [d.code] : []));
}

const parse = (source: string): KrsFile => Parser.parse(source).value;

describe("applyKrs: what used to be lost (#4406)", () => {
  it("adds every kind of top-level block the file does not have", () => {
    const incoming = [
      '@import "s.krs.style"',
      'import { A.B } from "a.krs"',
      "system S {}",
      "service A {}",
      "client W {}",
      "domain D {}",
      "database DB {}",
      "queue Q {}",
      "storage St {}",
      "deploy P {}",
      "organization O { team T {} }",
      "boundary B {}",
      "facet f {}",
      'legend "L" { swatch #fff "w" }',
    ].join("\n");
    const result = parse(applied("service X {}\n", incoming));
    const count = (file: KrsFile) =>
      Object.entries(file).flatMap(([k, v]) => (Array.isArray(v) ? [[k, v.length]] : []));
    const expected = Object.fromEntries(count(parse(incoming)));
    expect(Object.values(expected)).not.toContain(0);
    expect(Object.fromEntries(count(result))).toEqual({ ...expected, services: 2 });
  });

  it("merges what a system says of itself, and keeps the rest of the file as it is", () => {
    const existing =
      '// mine\nsystem S [a] @deprecated {\n  label "Old" // why\n\n  service A {}   // odd   spacing\n}\n';
    const incoming =
      'system S [a, b] @deprecated(until: "2027") @draft {\n  label "New"\n  description "d"\n  link "https://a.example" "A"\n  facets f\n  service A {}\n}\n';
    expect(applied(existing, incoming)).toBe(
      '// mine\nsystem S [a, b] @deprecated(until: "2027") @draft {\n  label "New" // why\n  description "d"\n  link "https://a.example" "A"\n  facets f\n\n  service A {}   // odd   spacing\n}\n',
    );
  });

  it("adds a child beside the ones the input does not name", () => {
    expect(
      applied(
        'system S {\n  label "Shop"\n  service A {}\n  service B {}\n  A -> B\n}\n',
        'system S {\n  label "New"\n  service C {}\n  C -> A "calls"\n}\n',
      ),
    ).toBe(
      'system S {\n  label "New"\n  service A {}\n  service B {}\n  A -> B\n  service C {}\n  C -> A "calls"\n}\n',
    );
  });

  it("does not take a system for the service of the same id in it", () => {
    const existing =
      "system ShopApi {\n  service ShopApi {\n    domain D {}\n  }\n  queue Q {}\n}\n";
    const incoming =
      'system ShopApi {\n  service ShopApi {\n    label "shop-api"\n  }\n  queue Q {}\n}\n';
    expect(applied(existing, incoming)).toBe(
      'system ShopApi {\n  service ShopApi {\n    label "shop-api"\n    domain D {}\n  }\n  queue Q {}\n}\n',
    );
  });
});

describe("applyKrs: nodes", () => {
  const CONTENT: Record<string, [old: string, own: string]> = {
    service: ["domain D {}", "domain E {}"],
    client: ["N -> D", "N -> E"],
    domain: ["usecase U {}", "usecase V {}"],
    database: ["table T {}", "table U {}"],
    queue: ["queue I {}", "queue J {}"],
    storage: ["bucket B {}", "bucket C {}"],
  };

  describe.each(Object.entries(CONTENT))("%s", (kind, [old, own]) => {
    const wrappers: [string, (s: string) => string][] = [
      ["at the top level", (s) => s],
      ...(kind === "domain"
        ? []
        : [
            ["in a system", (s: string) => `system S {\n  ${s}\n}`] as [
              string,
              (s: string) => string,
            ],
          ]),
    ];
    it.each(wrappers)("%s, takes the input's content whole", (_, wrap) => {
      expect(applied(wrap(`${kind} N { ${old} }`), wrap(`${kind} N [t] { ${own} }`))).toBe(
        wrap(`${kind} N [t] { ${own} }`),
      );
    });

    it.each(wrappers)("%s, keeps the file's content when the input has none", (_, wrap) => {
      const result = applied(wrap(`${kind} N [a] { ${old} }`), wrap(`${kind} N [b] { label "L" }`));
      expect(result.replace(/\s+/g, " ")).toBe(
        wrap(`${kind} N [a, b] { label "L" ${old} }`).replace(/\s+/g, " "),
      );
    });

    it("at the top level of the input, finds the one inside a system", () => {
      const place = kind === "domain" ? "service A { X }" : "X";
      const file = `system S { ${place.replace("X", `${kind} N { ${old} }`)} }`;
      expect(applied(file, `${kind} N { ${own} }`)).toBe(file.replace(old, own));
    });
  });

  it("keeps both sides of every list, and the input's single values", () => {
    const existing =
      'system S {\n  user U { role "old" }\n  service A { handles D\n    delivers C }\n  client C {\n    resource opfs K "k"\n    capability camera\n  }\n}\n';
    const incoming =
      'system S {\n  user U { role "new" }\n  service A {\n    handles D, E."x y"\n    delivers C, C2\n  }\n  client C {\n    resource opfs K "k2"\n    resource file "f"\n    capability camera { label "Cam" }\n    capability face-id\n    handles D\n  }\n}\n';
    const [user, service, client] = parse(applied(existing, incoming)).systems[0].children;
    expect(user.properties).toMatchObject({ role: "new" });
    expect(service.properties).toMatchObject({
      handles: [{ path: ["D"] }, { path: ["E", "x y"] }],
      delivers: ["C", "C2"],
    });
    expect(client.properties).toMatchObject({ handles: [{ path: ["D"] }] });
    const { resources, capabilities } = (client as KrsNode & { kind: "client" }).properties;
    expect(resources.map((r) => r.name).sort()).toEqual(["f", "k2"]);
    expect(capabilities.map((c) => [c.name, c.label])).toEqual(
      expect.arrayContaining([
        ["camera", "Cam"],
        ["face-id", undefined],
      ]),
    );
    expect(capabilities).toHaveLength(2);
  });

  it("gives a node without a block one", () => {
    expect(applied("service A // c\nservice B\n", 'service A [x] { label "A" }\n')).toBe(
      'service A [x] {\n  label "A"\n} // c\nservice B\n',
    );
  });

  it("replaces a node of another kind in the system whole", () => {
    expect(applied("system S {\n  client A { A -> B }\n}", "system S {\n  service A {}\n}")).toBe(
      "system S {\n  service A {}\n}",
    );
  });

  it("tells a domain from the database of the same id", () => {
    const both = "database DB {\n  table T {}\n}\n\ndomain DB {\n  entity E {}\n}\n";
    expect(applied(both, both)).toBe(both);
    expect(applied("database DB { table T {} }", "domain DB { entity E {} }")).toContain("table T");
  });

  it("adds a domain whose old place goes with the service around it", () => {
    const result = applied(
      "service A {\n  domain D { usecase U {} }\n}\n",
      "domain D { usecase V {} }\nservice A { domain E {} }\n",
    );
    expect(result).toBe("service A { domain E {} }\n\ndomain D { usecase V {} }\n");
  });

  it.each(["deploy P { X }", "organization P { X }", "boundary P { X }", "facet P { X }"])(
    "replaces %s whole",
    (shape) => {
      const [old, own] = {
        deploy: ['oci "a" {}', 'oci "b" {}'],
        organization: ["team A {}", "team B {}"],
        boundary: ["contains A", "contains B"],
        facet: ['label "a"', 'description "b"'],
      }[shape.split(" ")[0]]!;
      expect(applied(shape.replace("X", old), shape.replace("X", own))).toBe(
        shape.replace("X", own),
      );
    },
  );

  it("replaces a boundary of a system, which may share its id with a node", () => {
    expect(
      applied(
        "system S {\n  service A {}\n  boundary A { contains A }\n}",
        'system S {\n  boundary A { label "x" }\n}',
      ),
    ).toBe('system S {\n  service A {}\n  boundary A { label "x" }\n}');
  });

  it("adds an import below the others and a legend at the end, once", () => {
    expect(
      applied(
        'import "a.krs" // a\nservice A {}\n',
        'import "a.krs"\n@import "s.krs.style"\nlegend "L" { swatch #fff "w" }\n',
      ),
    ).toBe(
      'import "a.krs" // a\n@import "s.krs.style"\nservice A {}\n\nlegend "L" { swatch #fff "w" }\n',
    );
  });
});

describe("applyKrs: edges of a system", () => {
  const edges = (lines: string) =>
    `system S {\n  service A {}\n  service B {}\n${lines
      .split("\n")
      .map((l) => `  ${l}\n`)
      .join("")}}\n`;
  it.each([
    ["ends only: any edge between them will do", 'A -> B "mine" #x', "A -> B", 'A -> B "mine" #x'],
    ["another arrow is another edge", "A -> B", "A --> B", "A -> B\nA --> B"],
    ["the same #id: replaced", 'A -> B "old" #x', 'A -> B "new" #x', 'A -> B "new" #x'],
    ["the same ends and label: replaced", 'A -> B "r"', 'A -> B "r" [t]', 'A -> B "r" [t]'],
    ["a label alone changes nothing", 'A -> B "r" [t] #x', 'A -> B "r"', 'A -> B "r" [t] #x'],
    ["another label is another edge", 'A -> B "r"', 'A -> B "w"', 'A -> B "r"\nA -> B "w"'],
    [
      "different #id: another edge",
      'A -> B "r" #x',
      'A -> B "r" #y',
      'A -> B "r" #x\nA -> B "r" #y',
    ],
    ["a path through the system is the same end", 'A -> B "r"', 'A -> S.B "r"', 'A -> B "r"'],
    ["the same edge twice in the input is one", "B -> A", "A -> B\nA -> B", "B -> A\nA -> B"],
    [
      "two that match one: the first replaces it, the second is added",
      "A -> B",
      "A -> B [s]\nA -> B [t]",
      "A -> B [s]\nA -> B [t]",
    ],
    [
      "ends only, where the edge between them is replaced by another",
      "A -> B #x",
      "A -> B\nB -> A #x",
      "B -> A #x\nA -> B",
    ],
  ])("%s", (_, old, own, expected) => {
    expect(applied(edges(old), edges(own))).toBe(edges(expected));
  });

  it("refuses an edge that is the same as several", () => {
    const file = edges('A -> B "r" [s]\nA -> B "r" [t]');
    expect(applyKrs(file, edges('A -> B "r" [u]'))).toEqual({
      source: file,
      refused: [
        { block: "edge A -> B", line: 4, reason: "the file has it 2 times, at lines 4, 5" },
      ],
    });
  });
});

describe("applyKrs: a block with no one place", () => {
  it.each([
    [
      "the file has it twice",
      "service A {}\nsystem S { service A {} }\n",
      "service A { domain D {} }",
      ['service "A": the file has it 2 times, at lines 1, 2'],
    ],
    [
      "the file has the system twice",
      "system S {}\nsystem S {}\n",
      "system S { service A {} }",
      ['system "S": the file has it 2 times, at lines 1, 2'],
    ],
    [
      "the input has it twice",
      "service A {}\n",
      "service A {}\nservice A { domain D {} }",
      ['service "A": the input already has it at line 1'],
    ],
    [
      "the input has it at the top level and in a system",
      "system S {}\n",
      "service A { domain D {} }\nsystem S { service A {} }",
      ['service "A": the input already has it at line 1'],
    ],
    [
      "the input has it at the top level and in a system to add",
      "service X {}\n",
      "service A { domain D {} }\nsystem S { service A {} }",
      [
        'service "A": the input already has it at line 1',
        'system "S": it holds service "A", which is refused',
      ],
    ],
    [
      "the one in the file is missing a brace",
      "deploy P {\n  oci A\n  oci B {}\n}\n",
      "deploy P { oci A {} }",
      ['deploy "P": the one in the file is missing a "{". Fix that first'],
    ],
  ])("%s: refuses it and applies the rest", (_, existing, incoming, reasons) => {
    const { source, refused } = applyKrs(existing, `${incoming}\nqueue Rest {}\n`);
    expect(refused.map((r) => `${r.block}: ${r.reason}`)).toEqual(reasons);
    expect(source).toContain("queue Rest {}");
    expect(source.startsWith(existing.split("\n")[0].replace(" {}", ""))).toBe(true);
  });
});

describe("applyKrs: text", () => {
  it("takes the comments of what it adds, and keeps the file's at what it replaces", () => {
    expect(
      applied(
        "system S {\n  // old\n  service A { domain D {} } // kept\n}\n",
        "// stray\n\n// about S\nsystem S {\n  // not used\n  service A { domain E {} } // not used\n\n  // about B\n  // more\n  service B {} // tail\n  // stray\n}\n\n// about Z\nservice Z {} // z\n",
      ),
    ).toBe(
      "system S {\n  // old\n  service A { domain E {} } // kept\n  // about B\n  // more\n  service B {} // tail\n}\n\n// about Z\nservice Z {} // z\n",
    );
  });

  it("moves a block to its new indent without changing a string", () => {
    const service =
      'service A {\n  domain D {\n    description """\n      a\n        b\n\n      """\n  }\n  domain E { label "two\nlines" }\n  domain F {\n    description """\nraw\n    """\n  }\n}';
    const result = applied("system S {\n    service A { domain X {} }\n}\n", service);
    expect(result).toContain("    service A {\n      domain D {\n");
    const texts = (node: KrsNode) => node.children.map((c) => [c.label, c.properties.description]);
    expect(texts(parse(result).systems[0].children[0])).toEqual(texts(parse(service).services[0]));
  });

  it("writes the input as it is into an empty file", () => {
    const incoming = "// head\nservice A {}\nservice A {}\n";
    expect(applyKrs("\n", incoming)).toEqual({ source: incoming, refused: [] });
  });

  it("leaves the file as it is when the input holds nothing but a comment", () => {
    expect(applied("service A {}\n", "// a comment")).toBe("service A {}\n");
  });
});
