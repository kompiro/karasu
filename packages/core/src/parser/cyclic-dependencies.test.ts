import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { Parser } from "./parser.js";
import { findCyclicDependencies, markCyclicEdges } from "./cyclic-dependencies.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { ImportResolver } from "../fs/import-resolver.js";
import { compile, compileProject } from "../compile/compile.js";
import { compileDeployDiff, compileSystemDiff } from "../compile/compile-diff.js";
import { diffSystemViewSlices } from "../diff/view-diff.js";
import { extractView } from "../view/view-extract.js";
import type { KrsEdge, KrsFile, KrsNode } from "../types/ast.js";

// `KrsEdge.cyclic` is derived while a model is built (#2791): by the Parser on
// a single file and by the ImportResolver on the merged model. These pin the
// two construction paths and the one surface that opts out (diff).

const MUTUAL = `
system S {
  service A {}
  service B {}
  A -> B
  B -> A
}
`;

type Pair = readonly [from: string, to: string];

/** A system whose services are the ends of `pairs`, with its edges in that order. */
function systemOf(pairs: readonly Pair[]): string {
  const ids = [...new Set(pairs.flat())].sort();
  return [
    "system S {",
    ...ids.map((id) => `  service ${id} {}`),
    ...pairs.map(([from, to]) => `  ${from} -> ${to}`),
    "}",
    "",
  ].join("\n");
}

function cyclesOf(src: string) {
  return everyCycle(Parser.parse(src).value);
}

/** The marked edges of every block of the first system, and the warnings. */
function everyCycle(file: KrsFile) {
  const edgesIn = (node: KrsNode): KrsEdge[] => [...node.edges, ...node.children.flatMap(edgesIn)];
  const marked = edgesIn(file.systems[0]).filter((e) => e.cyclic);
  const cycles = findCyclicDependencies(file).warnings.flatMap((w) =>
    w.kind === "cyclic-dependency" ? [{ ...w.params, line: w.loc?.start.line }] : [],
  );
  return { marked: marked.map((e) => `${e.from}->${e.to}`).sort(), cycles };
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

/** A small deterministic generator (mulberry32), so a failure can be repeated. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("every edge on a cycle is found, whatever the order of the lines (#4389)", () => {
  // Two cycles through C -> A: A -> C -> A and A -> B -> C -> A.
  const DETOUR: Pair[] = [
    ["A", "B"],
    ["B", "C"],
    ["C", "A"],
    ["A", "C"],
  ];

  it.each(permutations(DETOUR).map((pairs) => [pairs.map((p) => p.join("->")).join(" "), pairs]))(
    "marks all four edges with one warning: %s",
    (_name, pairs) => {
      const { marked, cycles } = cyclesOf(systemOf(pairs as Pair[]));
      expect(marked.sort()).toEqual(["A->B", "A->C", "B->C", "C->A"]);
      expect(cycles).toHaveLength(1);
      expect([...new Set([...cycles[0].cyclePath, ...cycles[0].alsoInCycle])].sort()).toEqual([
        "A",
        "B",
        "C",
      ]);
    },
  );

  it("marks an edge exactly when its target can reach its source, with one warning a group", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const next = random(seed);
      const nodes = 3 + Math.floor(next() * 10);
      const pick = () => `n${Math.floor(next() * nodes)}`;
      const pairs = Array.from({ length: nodes * 2 }, (): Pair => [pick(), pick()]);
      const reach = (from: string): Set<string> => {
        const seen = new Set([from]);
        for (const at of seen) for (const [a, b] of pairs) if (a === at) seen.add(b);
        return seen;
      };
      const reachable = new Map(pairs.flat().map((id) => [id, reach(id)]));
      const onCycle = pairs.filter(([a, b]) => reachable.get(b)!.has(a));
      const groupOf = (id: string) =>
        [...reachable.get(id)!]
          .filter((other) => reachable.get(other)!.has(id))
          .sort()
          .join();
      const selfEdges = onCycle.filter(([a, b]) => a === b).length;
      const groups = new Set(onCycle.filter(([a, b]) => a !== b).map(([a]) => groupOf(a)));

      const { marked, cycles } = cyclesOf(systemOf(pairs));
      expect(marked, `seed ${seed}`).toEqual(onCycle.map((p) => p.join("->")).sort());
      const grouped = cycles.filter((c) => c.cyclePath.length > 2);
      expect(cycles.length - grouped.length, `seed ${seed}`).toBe(selfEdges);
      // The path and the rest name each node of the group once.
      expect(
        grouped.map((c) => [...c.cyclePath.slice(1), ...c.alsoInCycle].sort().join()).sort(),
        `seed ${seed}`,
      ).toEqual([...groups].sort());
      // The path starts with the first edge written between two nodes of the
      // group, and no way back is shorter.
      const stepsBack = (from: string, to: string): number => {
        let steps = 0;
        for (let at = new Set([from]); !at.has(to); steps++) {
          at = new Set(pairs.filter(([a]) => at.has(a)).map(([, b]) => b));
        }
        return steps;
      };
      for (const { cyclePath } of grouped) {
        const [from, to] = cyclePath;
        const first = onCycle.find(([a, b]) => a !== b && groupOf(a) === groupOf(from));
        expect([from, to], `seed ${seed}`).toEqual(first);
        expect(cyclePath.length - 2, `seed ${seed}`).toBe(stepsBack(to, from));
      }
      // Each step of the path is an edge.
      const written = new Set(pairs.map((p) => p.join("->")));
      for (const { cyclePath } of cycles) {
        expect(cyclePath[0]).toBe(cyclePath[cyclePath.length - 1]);
        for (let i = 1; i < cyclePath.length; i++) {
          expect(written).toContain(`${cyclePath[i - 1]}->${cyclePath[i]}`);
        }
      }
    }
  });
});

describe("the warning of a group of cycles (#4389)", () => {
  // `systemOf` writes the system line, then a line for each service, then the edges.
  it("shows a shortest cycle through the first edge, at the edge that closes it", () => {
    expect(
      cyclesOf(
        systemOf([
          ["A", "B"],
          ["B", "C"],
          ["C", "D"],
          ["D", "A"],
          ["B", "A"],
        ]),
      ).cycles,
    ).toEqual([{ cyclePath: ["A", "B", "A"], alsoInCycle: ["C", "D"], line: 10 }]);
  });

  it("two services that call each other are reported as before", () => {
    expect(cyclesOf(MUTUAL).cycles).toEqual([
      { cyclePath: ["A", "B", "A"], alsoInCycle: [], line: 6 },
    ]);
  });

  it("two groups in one system get a warning each, joined by an edge that is on neither", () => {
    const { marked, cycles } = cyclesOf(
      systemOf([
        ["A", "B"],
        ["B", "A"],
        ["B", "C"],
        ["C", "D"],
        ["D", "C"],
      ]),
    );
    expect(marked).toEqual(["A->B", "B->A", "C->D", "D->C"]);
    expect(cycles.map((c) => c.cyclePath)).toEqual([
      ["A", "B", "A"],
      ["C", "D", "C"],
    ]);
  });

  it("an edge from a node to itself is reported on its own, next to the group", () => {
    const { cycles } = cyclesOf(
      systemOf([
        ["A", "B"],
        ["A", "A"],
        ["B", "A"],
      ]),
    );
    expect(cycles.map((c) => c.cyclePath)).toEqual([
      ["A", "B", "A"],
      ["A", "A"],
    ]);

    // Written first, it still does not become the cycle that the group shows.
    const selfFirst = cyclesOf(
      systemOf([
        ["A", "A"],
        ["A", "B"],
        ["B", "A"],
      ]),
    );
    expect(selfFirst.cycles.map((c) => c.cyclePath)).toEqual([
      ["A", "A"],
      ["A", "B", "A"],
    ]);
  });

  it("edges written twice give one warning, and both copies are marked", () => {
    const { marked, cycles } = cyclesOf(
      systemOf([
        ["A", "B"],
        ["A", "B"],
        ["B", "A"],
        ["B", "A"],
      ]),
    );
    expect(marked).toHaveLength(4);
    expect(cycles).toHaveLength(1);
  });
});

describe("a cycle is found wherever its edges are written (#4404, TPL-2184)", () => {
  const CYCLE: readonly Pair[] = [
    ["A", "B"],
    ["B", "C"],
    ["C", "A"],
    ["A", "D"],
  ];

  /** `A -> B` beside the nodes, or `-> B` inside `A` for the sources in `inside`. */
  function services(inside: readonly string[]): string {
    const node = (id: string) => {
      const own = CYCLE.filter(([from]) => from === id && inside.includes(id));
      return `  service ${id} { ${own.map(([, to]) => `-> ${to}`).join(" ")} }`;
    };
    const beside = CYCLE.filter(([from]) => !inside.includes(from));
    return [
      "system S {",
      ...["A", "B", "C", "D"].map(node),
      ...beside.map(([from, to]) => `  ${from} -> ${to}`),
      "}",
      "",
    ].join("\n");
  }

  const everyMix = [[], ["A"], ["B"], ["C"], ["A", "B"], ["A", "C"], ["B", "C"], ["A", "B", "C"]];
  it.each(everyMix.map((inside) => [inside]))(
    "services: the edges of %j inside, the others beside",
    (inside) => {
      const file = Parser.parse(services(inside)).value;
      const { marked, cycles } = everyCycle(file);
      expect(marked).toEqual(["A->B", "B->C", "C->A"]);
      expect(cycles).toHaveLength(1);
      expect([...cycles[0].cyclePath.slice(1)].sort()).toEqual(["A", "B", "C"]);
      expect(cycles[0].alsoInCycle).toEqual([]);
    },
  );

  it("a random model gives the same marks and groups with any edges moved inside", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const next = random(seed);
      const nodes = 3 + Math.floor(next() * 8);
      const pick = () => `n${Math.floor(next() * nodes)}`;
      const pairs = Array.from({ length: nodes * 2 }, (): Pair => [pick(), pick()]);
      const ids = [...new Set(pairs.flat())];
      const inside = pairs.map(() => next() < 0.5);
      const mixed = [
        "system S {",
        ...ids.map((id) => {
          const own = pairs.filter(([from], i) => inside[i] && from === id);
          return `  service ${id} { ${own.map(([, to]) => `-> ${to}`).join(" ")} }`;
        }),
        ...pairs.filter((_, i) => !inside[i]).map(([from, to]) => `  ${from} -> ${to}`),
        "}",
      ].join("\n");
      const groupsOf = ({ marked, cycles }: ReturnType<typeof cyclesOf>) => [
        marked,
        cycles.map((c) => [...new Set([...c.cyclePath, ...c.alsoInCycle])].sort().join()).sort(),
      ];
      expect(groupsOf(cyclesOf(mixed)), `seed ${seed}`).toEqual(
        groupsOf(cyclesOf(systemOf(pairs))),
      );
    }
  });

  it("shows the cycle from the edge on the first line, inside or beside", () => {
    const file = Parser.parse(`system S {
  service B { -> A }
  A -> B
  service A {}
}`).value;
    expect(everyCycle(file).cycles).toEqual([
      { cyclePath: ["B", "A", "B"], alsoInCycle: [], line: 3 },
    ]);
  });

  it("a whole path to a sibling closes a cycle like its id", () => {
    const file = Parser.parse(`system S {
  service A { -> S.B }
  service B { -> A }
}`).value;
    expect(everyCycle(file).marked).toEqual(["A->S.B", "B->A"]);
  });

  it("domains are warned about and not marked, an edge to itself too", () => {
    const file = Parser.parse(`system S {
  service V {
    domain A { -> B }
    domain B {
      -> A
      -> B
    }
  }
}`).value;
    const { marked, cycles } = everyCycle(file);
    expect(marked).toEqual([]);
    expect(findCyclicDependencies(file).cyclicEdges.size).toBe(0);
    expect(cycles).toEqual([
      { cyclePath: ["A", "B", "A"], alsoInCycle: [], line: 5 },
      { cyclePath: ["B", "B"], alsoInCycle: [], line: 6 },
    ]);
  });

  it("domains whose edges the service holds, an error, are not marked either", () => {
    const file = Parser.parse(`system S {
  service V {
    domain A {}
    domain B {}
    A -> B
    B -> A
  }
}`).value;
    const { marked, cycles } = everyCycle(file);
    expect(marked).toEqual([]);
    expect(cycles.map((c) => c.cyclePath)).toEqual([["A", "B", "A"]]);
  });

  it("a cycle that runs through domains of two services is not looked for (#4417)", () => {
    const file = Parser.parse(`system S {
  service V { domain A { -> W.B } }
  service W { domain B { -> V.A } }
}`).value;
    expect(everyCycle(file)).toEqual({ marked: [], cycles: [] });
  });

  it("nodes of two blocks that share an id are not taken for one another", () => {
    // Shop -> Pay, and the domain Pay of Shop -> its sibling Shop: no way back.
    const file = Parser.parse(`system S {
  service Shop {
    -> Pay
    domain Pay { -> Shop.Shop }
    domain Shop {}
  }
  service Pay {}
}`).value;
    expect(everyCycle(file)).toEqual({ marked: [], cycles: [] });
  });

  it.each([
    [
      "a service and its own domain",
      `service A {
    A -> B
    domain A {}
    domain B { -> A }
  }`,
    ],
    [
      "a service and a domain of another one",
      `service X {}
  service Y { -> X }
  service V {
    domain X {}
    X -> Y
  }`,
    ],
    [
      "a domain of another service and a source nobody declares",
      `service V {
    domain A { -> x }
    x -> A
  }
  service W { domain x {} }`,
    ],
  ])("%s with one id are not one node", (_name, body) => {
    expect(cyclesOf(`system S {\n  ${body}\n}`)).toEqual({ marked: [], cycles: [] });
  });

  it.each(["service", "domain", "database", "client"])(
    "undeclared ids in a %s are one cycle, not one there and one beside it",
    (kind) => {
      const inner = `${kind} N {\n X -> Y\n Y -> X\n X -> X\n }`;
      const body = kind === "domain" ? `service V { ${inner} }` : inner;
      const { marked, cycles } = cyclesOf(`system S {\n ${body}\n}`);
      expect(marked).toEqual([]);
      expect(cycles.map((c) => c.cyclePath)).toEqual([
        ["X", "Y", "X"],
        ["X", "X"],
      ]);
    },
  );

  it("a table named like its database is a source of its own", () => {
    const { marked, cycles } = cyclesOf(`system S {
  database D {
    table D {}
    table B {}
    D -> B
    B -> D
  }
}`);
    expect(marked).toEqual([]);
    expect(cycles.map((c) => c.cyclePath)).toEqual([["D", "B", "D"]]);
  });

  it("tables are warned about in either spelling, as domains are", () => {
    for (const body of [
      "table A { A -> B } table B { B -> A }",
      "table A {} table B {} A -> B\n B -> A",
    ]) {
      const { marked, cycles } = cyclesOf(`system S {\n database D { ${body} }\n}`);
      expect(marked).toEqual([]);
      expect(cycles.map((c) => c.cyclePath)).toEqual([["A", "B", "A"]]);
    }
  });

  it("the dense canvas of ADR-3027 gets one warning and no red edge", () => {
    const src = readFileSync(
      new URL("../renderer/fixtures/dense-domain-canvas.krs", import.meta.url),
      "utf8",
    );
    const { marked, cycles } = cyclesOf(src);
    expect(marked).toEqual([]);
    expect(cycles).toHaveLength(1);
    // Its merged pairs and lines are counted in mutual-pair.test.ts.
    const { svg } = compile(src, { diagramType: "system", viewPath: ["Umami", "UmamiApp"] });
    expect(svg).toContain("TrackedEntities");
    expect(svg).not.toContain("krs-edge--cyclic");
    expect(svg).not.toContain("#EF4444");
  });

  it("an edge rejected for its source closes no cycle outside its block (#4142)", () => {
    const body = (holder: string) =>
      `system S {\n service A { -> B }\n service B {}\n ${holder} C { B -> A }\n}`;
    expect(cyclesOf(body("service"))).toEqual({ marked: [], cycles: [] });
    // A client has no such rule, and the edge is drawn.
    expect(cyclesOf(body("client")).marked).toEqual(["A->B", "B->A"]);
  });

  it("an edge that no view can place closes no cycle between two parents", () => {
    const src = `system S {
  queue Q {}
  database D {
    table T { T -> Q }
    Q -> T
  }
}`;
    expect(cyclesOf(src)).toEqual({ marked: [], cycles: [] });
  });

  it("ids that no node declares are still reported", () => {
    expect(cyclesOf("system S {\n  A -> B\n  B -> A\n}").cycles).toHaveLength(1);
  });

  it("relations between entities stay out, and async edges too", () => {
    const file = Parser.parse(`system S {
  service V {
    --> W
    domain D {
      entity E { -> F }
      entity F { -> E }
    }
  }
  service W { --> V }
}`).value;
    expect(everyCycle(file)).toEqual({ marked: [], cycles: [] });
  });

  it("a cycle split between two files, each edge inside its node, is marked once merged", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(
      "/i/index.krs",
      `import "./b.krs"\nsystem S {\n  service A { -> B }\n  service B {}\n}\n`,
    );
    await fs.writeFile("/i/b.krs", `system S {\n  service B { -> A }\n}\n`);
    const merged = (await new ImportResolver(fs).resolve("/i/index.krs")).krsFile;
    const { marked, cycles } = everyCycle(merged);
    expect(marked).toEqual(["A->B", "B->A"]);
    expect(cycles).toHaveLength(1);
  });
});

describe("findCyclicDependencies (#2791)", () => {
  it("reports the cycle without writing to the model", () => {
    const file = Parser.parse(MUTUAL).value;
    for (const edge of file.systems[0].edges) delete edge.cyclic;
    const { cyclicEdges, warnings } = findCyclicDependencies(file);
    expect(cyclicEdges.size).toBe(2);
    expect(warnings.filter((w) => w.kind === "cyclic-dependency")).toHaveLength(1);
    expect(file.systems[0].edges.map((e) => e.cyclic)).toEqual([undefined, undefined]);
  });

  it("parse survives a sync chain deeper than the call stack", () => {
    // The walk runs inside Parser.parse, so a recursive one threw RangeError
    // here and turned a well-formed document into a parse failure.
    const n = 20000;
    let src = "system S {\n";
    for (let i = 0; i < n; i++) src += `  service s${i} {}\n`;
    for (let i = 0; i < n - 1; i++) src += `  s${i} -> s${i + 1}\n`;
    src += `  s${n - 1} -> s0\n}\n`;
    const file = Parser.parse(src).value;
    expect(file.systems[0].edges.every((e) => e.cyclic === true)).toBe(true);
  });

  it("a chain whose every service also calls the first is marked in one pass", () => {
    // Every edge closes a cycle. A walk that went over the chain once for each
    // of them took time that grew with the square of the length.
    const n = 20000;
    let src = "system S {\n";
    for (let i = 0; i < n; i++) src += `  service s${i} {}\n`;
    for (let i = 1; i < n; i++) src += `  s${i - 1} -> s${i}\n  s${i} -> s0\n`;
    const file = Parser.parse(`${src}}\n`).value;
    expect(file.systems[0].edges.every((e) => e.cyclic === true)).toBe(true);
    expect(findCyclicDependencies(file).warnings).toHaveLength(1);
  });

  it("a model where every service calls every other is one group", () => {
    const n = 120;
    const ids = Array.from({ length: n }, (_, i) => `s${i}`);
    const { marked, cycles } = cyclesOf(
      systemOf(ids.flatMap((a) => ids.filter((b) => b !== a).map((b): Pair => [a, b]))),
    );
    expect(marked).toHaveLength(n * (n - 1));
    expect(cycles).toHaveLength(1);
    expect(cycles[0].cyclePath).toEqual(["s0", "s1", "s0"]);
    expect(cycles[0].alsoInCycle).toHaveLength(n - 2);
  });

  it("the search stays quick for a database of thousands of tables that refer to each other", () => {
    const n = 20000;
    const tables = Array.from({ length: n }, (_, i) => `table t${i} {}\n t${i} -> t${(i + 1) % n}`);
    const file = Parser.parse(`system S {\n database D {\n ${tables.join("\n ")}\n }\n}`).value;
    const start = performance.now();
    markCyclicEdges(file);
    // About 15 ms; a scan of the tables for each edge took over a second.
    expect(performance.now() - start).toBeLessThan(500);
  });

  it("parse stays quick for a service with thousands of domains that call each other (#3655)", () => {
    // The ends of the edges are settled during the parse. With a set of siblings
    // built for every domain, this model ran out of time or memory.
    const n = 10000;
    let src = "system S {\n  service W {\n";
    for (let i = 0; i < n; i++) src += `    domain d${i} { -> d${(i + 1) % n} }\n`;
    src += "  }\n}\n";
    const [service] = Parser.parse(src).value.systems[0].children;
    const ends = service.children.map((d) => d.edges[0].target?.join("."));
    expect(ends).toEqual(service.children.map((_, i) => `S.W.d${(i + 1) % n}`));
  });
});

describe("a cycle split across files is marked on the merged model (#2791, TPL-2221)", () => {
  async function project(): Promise<InMemoryFileSystemProvider> {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(
      "/p/index.krs",
      `import "./back.krs"
system S {
  service A {}
  service B {}
  A -> B
}
`,
    );
    await fs.writeFile(
      "/p/back.krs",
      `system S {
  B -> A
}
`,
    );
    return fs;
  }

  it("marks both edges and reports the cycle once", async () => {
    const fs = await project();
    const result = await compileProject("/p/index.krs", fs, { diagramType: "system" });
    expect(result.warnings.filter((w) => w.kind === "cyclic-dependency")).toHaveLength(1);
    expect(result.svg).toContain('class="krs-edge--cyclic"');
  });

  it("an edge that is on a cycle only in the merged model is marked with the others", async () => {
    // back.krs has the cycle A -> C -> A on its own. The edges of index.krs
    // are a second way around it, and come first in the merged model (#4389).
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(
      "/m/index.krs",
      `import "./back.krs"
system S {
  service A {}
  service B {}
  service C {}
  A -> B
  B -> C
}
`,
    );
    await fs.writeFile("/m/back.krs", `system S {\n  A -> C\n  C -> A\n}\n`);
    const merged = (await new ImportResolver(fs).resolve("/m/index.krs")).krsFile;
    expect(merged.systems[0].edges.map((e) => [`${e.from}->${e.to}`, e.cyclic])).toEqual([
      ["A->B", true],
      ["B->C", true],
      ["A->C", true],
      ["C->A", true],
    ]);
  });

  it("deriving the flags again clears one that no longer holds", () => {
    const file = Parser.parse(MUTUAL).value;
    file.systems[0].edges.pop();
    markCyclicEdges(file);
    expect(file.systems[0].edges.map((e) => e.cyclic)).toEqual([undefined]);
  });

  it("neither file is cyclic on its own", () => {
    for (const src of [
      `system S {\n  service A {}\n  service B {}\n  A -> B\n}\n`,
      `system S {\n  B -> A\n}\n`,
    ]) {
      const file = Parser.parse(src).value;
      expect(file.systems[0].edges.every((e) => e.cyclic === undefined)).toBe(true);
    }
  });

  it("the same model in one file reports the cycle once too", () => {
    const result = compile(MUTUAL, { diagramType: "system" });
    expect(result.warnings.filter((w) => w.kind === "cyclic-dependency")).toHaveLength(1);
  });
});

describe("diff does not draw cycles (#2791)", () => {
  it("the diffed slice carries no cyclic flag, so routing and the class see a plain edge", () => {
    const before = extractView(Parser.parse(MUTUAL).value.systems, ["S"]);
    const after = extractView(Parser.parse(MUTUAL).value.systems, ["S"]);
    // The inputs are cyclic: parse marked them.
    expect(after.childEdges.every((e) => e.cyclic === true)).toBe(true);
    const diffed = diffSystemViewSlices(before, after);
    expect(diffed.slice.childEdges.every((e) => e.cyclic === undefined)).toBe(true);
  });

  it("the diff SVG has neither the cyclic class nor the cyclic stroke", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before/index.krs", MUTUAL);
    await fs.writeFile(
      "/after/index.krs",
      `${MUTUAL.trimEnd().slice(0, -1)}  service C {}\n  A -> C\n}\n`,
    );
    const result = await compileSystemDiff({
      beforeEntryPath: "/before/index.krs",
      afterEntryPath: "/after/index.krs",
      fs,
      viewPath: ["S"],
    });
    expect(result.svg).not.toContain("krs-edge--cyclic");
    // Builtin `edge[cyclic]`: #EF4444 at width 2.5. The diff's own removed
    // stroke is the lowercase `#ef4444` in its inline stylesheet.
    expect(result.svg).not.toContain("#EF4444");
    expect(result.svg).not.toContain('stroke-width="2.5"');
  });

  it("the deploy diff draws the unit-to-unit edges of a cycle plainly too", async () => {
    // Deploy edges take the style of the service edge they stand for, looked
    // up by from / to / kind, so the opt-out must reach this resolution too.
    const deployed = `${MUTUAL}
deploy Production {
  oci a {
    realizes A
  }
  oci b {
    realizes B
  }
}
`;
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before/index.krs", deployed);
    await fs.writeFile("/after/index.krs", deployed);
    const result = await compileDeployDiff({
      beforeEntryPath: "/before/index.krs",
      afterEntryPath: "/after/index.krs",
      fs,
    });
    // Both unit-to-unit edges are drawn (`<line>` on the deploy canvas).
    expect(result.svg.match(/marker-end=/g)).toHaveLength(2);
    expect(result.svg).not.toContain("#EF4444");
    expect(result.svg).not.toContain('stroke-width="2.5"');
  });
});
