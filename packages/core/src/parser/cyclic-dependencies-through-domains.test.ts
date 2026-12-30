import { describe, it, expect } from "vitest";
import { compile } from "../compile/compile.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { ImportResolver } from "../fs/import-resolver.js";
import { buildAllViewsSvg } from "../renderer/drill-down-svg.js";
import type { KrsEdge, KrsFile, KrsNode } from "../types/ast.js";
import { withUnassignedSystem } from "../view/unassigned-system.js";
import { extractView } from "../view/view-extract.js";
import { systemFrameKey } from "../view/view-slice.js";
import { findCyclicDependencies } from "./cyclic-dependencies.js";
import { Parser } from "./parser.js";

// A service depends on another when one of its domains calls a domain in there,
// or when it calls into the other itself. A cycle that needs such an edge is
// warned about, and nothing turns red for it (#4417).

const RED = "#EF4444";
const AMBER = "#F59E0B";
const GREY = "#94A3B8";

/** Two services that call each other only through their domains. */
const GATHERED = `service Cart {
  domain Basket { -> Billing }
  domain Coupon {}
}
service Payment {
  domain Billing {}
  domain Refund { -> Coupon }
}
`;
const GATHERED_VIA = [
  { from: "Cart.Basket", to: "Payment.Billing" },
  { from: "Payment.Refund", to: "Cart.Coupon" },
];
const inShop = (body: string) => `system Shop {\n${body}\n}\n`;

/** Every model here is meant as written, so none may lose a line to a parse error. */
function parse(src: string): KrsFile {
  const { value, diagnostics } = Parser.parse(src);
  expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return value;
}

function edgesIn(nodes: readonly KrsNode[]): KrsEdge[] {
  return nodes.flatMap((node) => [...node.edges, ...edgesIn(node.children)]);
}

/** The marked edges, and the warnings with the line each stands on. */
function cyclesOf(file: KrsFile) {
  return {
    marked: edgesIn(withUnassignedSystem(file))
      .filter((e) => e.cyclic)
      .map((e) => `${e.from}->${e.to}`)
      .sort(),
    cycles: findCyclicDependencies(file).flatMap((w) =>
      w.kind === "cyclic-dependency" ? [{ ...w.params, line: w.loc?.start.line }] : [],
    ),
  };
}

const members = (c: { cyclePath: string[]; alsoInCycle: string[] }) =>
  [...c.cyclePath.slice(1), ...c.alsoInCycle].sort().join();

/** Every drawing a cycle between the nodes of a frame could show red in. */
function drawings(body: string, realized: readonly string[], prefix: string): string[] {
  const units = realized.map((id) => `oci unit${id} { realizes ${prefix}${id} }`);
  const src = `${prefix ? inShop(body) : body}\ndeploy P {\n${units.join("\n")}\n}\n`;
  return [
    compile(src, { diagramType: "system" }).svg,
    compile(src, { diagramType: "deploy" }).svg,
    buildAllViewsSvg(parse(src)).svg,
  ];
}

describe("a cycle through the domains of two services is reported (#4417)", () => {
  it.each([
    ["in a system", inShop(GATHERED), 8],
    ["outside every system", GATHERED, 7],
  ])("%s: one warning that names the domains, and no mark", (_name, src, line) => {
    const file = parse(src);
    expect(cyclesOf(file)).toEqual({
      marked: [],
      cycles: [
        { cyclePath: ["Cart", "Payment", "Cart"], alsoInCycle: [], via: GATHERED_VIA, line },
      ],
    });
  });

  it("the lines it goes along stay amber", () => {
    const strokes = (body: string) =>
      [
        ...compile(inShop(body), { diagramType: "system" }).svg.matchAll(
          /<(?:line|path)[^>]*stroke="([^"]*)"[^>]*marker-end/g,
        ),
      ]
        .map(([, color]) => color)
        .sort();
    expect(strokes(GATHERED)).toEqual([AMBER, AMBER]);
    const mixed = "service A { -> B\n domain a {} }\nservice B { domain b { -> a } }";
    expect(strokes(mixed)).toEqual([GREY, AMBER]);
    const into = "service A { -> Shop.B.b }\nservice B { -> A\n domain b {} }";
    expect(strokes(into)).toEqual([GREY, GREY]);
  });

  it.each([
    [
      "an edge between the services one way and a domain call back",
      "service A { -> B\n domain a {} }\nservice B { domain b { -> a } }",
      [{ from: "B.b", to: "A.a" }],
    ],
    [
      "domains that call each other",
      "service A { domain a { -> b } }\nservice B { domain b { -> a } }",
      [
        { from: "A.a", to: "B.b" },
        { from: "B.b", to: "A.a" },
      ],
    ],
  ])("%s, in both frames", (_name, body, via) => {
    for (const prefix of ["Shop.", ""]) {
      const { marked, cycles } = cyclesOf(parse(prefix ? inShop(body) : body));
      expect(marked).toEqual([]);
      expect(cycles).toMatchObject([{ cyclePath: ["A", "B", "A"], via }]);
      for (const svg of drawings(body, ["A", "B"], prefix)) expect(svg).not.toContain(RED);
    }
  });

  it.each([
    [
      "a usecase of another service",
      "service A { -> Shop.B.b.u }\nservice B { -> A\n domain b { usecase u {} } }",
      { from: "A", to: "B.b.u" },
    ],
    [
      "a domain, written beside the services",
      "A -> Shop.B.b\nservice A {}\nservice B { -> A\n domain b {} }",
      { from: "A", to: "B.b" },
    ],
    [
      "a domain, from a client",
      "client A { A -> Shop.B.b }\nservice B { -> A\n domain b {} }",
      { from: "A", to: "B.b" },
    ],
    [
      "a domain, from a queue",
      "queue A {}\nA -> Shop.B.b\nservice B { -> A\n domain b {} }",
      { from: "A", to: "B.b" },
    ],
  ])("an edge into another node: %s", (_name, body, step) => {
    const { marked, cycles } = cyclesOf(parse(inShop(body)));
    expect(marked).toEqual([]);
    expect(cycles.map(members)).toEqual(["A,B"]);
    expect(cycles[0].via).toEqual([step]);
    // The deploy view places only what a unit realizes, so it draws no line to a client
    // or a queue. The other two drawings do.
    const services = /^client|^queue/.test(body) ? ["B"] : ["A", "B"];
    for (const svg of drawings(body, services, "Shop.")) expect(svg).not.toContain(RED);
  });

  it("an edge into a node whose block reopens the system in the same file, as it is drawn", () => {
    const src = `system S { service A { -> S.B.b }  service B { -> A } }
system S { service B { domain b {} } }`;
    expect(cyclesOf(parse(src)).cycles.map(members)).toEqual(["A,B"]);
    const { svg } = compile(src, { diagramType: "system" });
    expect(svg).toContain('data-edge-from="A" data-edge-to="B"');
    expect(svg).toContain('data-edge-from="B" data-edge-to="A"');
  });

  it("an async edge between the two nodes does not hide it, as the view draws both", () => {
    const { cycles } = cyclesOf(
      parse(inShop("service A { --> B\n -> Shop.B.b }\nservice B { -> A\n domain b {} }")),
    );
    expect(cycles.map((c) => c.via)).toEqual([[{ from: "A", to: "B.b" }]]);
  });

  it("a step that is also written between its two nodes names nothing, whichever comes first", () => {
    const { marked, cycles } = cyclesOf(
      parse(inShop("service A { -> Shop.B.b\n -> B }\nservice B { -> A\n domain b {} }")),
    );
    expect(marked).toEqual(["A->B", "B->A"]);
    expect(cycles).toMatchObject([{ cyclePath: ["A", "B", "A"], via: [] }]);
  });

  it("a step several edges make names the one written first", () => {
    const { cycles } = cyclesOf(
      parse(`service A { domain a1 { -> b2 }  domain a2 { -> b1 } }
service B { -> A\n domain b1 {}  domain b2 {} }`),
    );
    expect(cycles[0].via).toEqual([{ from: "A.a1", to: "B.b2" }]);
  });

  it("an id that needs quotes is quoted", () => {
    const { cycles } = cyclesOf(
      parse(`service A { domain "a.x" { -> b } }\nservice B { -> A\n domain b {} }`),
    );
    expect(cycles[0].via).toEqual([{ from: 'A."a.x"', to: "B.b" }]);
  });
});

describe("written cycles that domain calls join (#4417)", () => {
  const joined = `service A { -> B\n domain a { -> c } }
service B { -> A }
service C { -> D\n domain c {} }
service D { -> C\n domain d { -> a } }`;

  it("make one warning, and only the written edges are marked", () => {
    const { marked, cycles } = cyclesOf(parse(inShop(joined)));
    expect(marked).toEqual(["A->B", "B->A", "C->D", "D->C"]);
    expect(cycles.map(members)).toEqual(["A,B,C,D"]);
  });

  it("only the written edges are red", () => {
    const { svg } = compile(inShop(joined), { diagramType: "system" });
    const red = [
      ...svg.matchAll(/<g data-edge-from="([^"]*)" data-edge-to="([^"]*)"[^>]*>(.*?)<\/g>/gs),
    ]
      .filter(([, , , body]) => body.includes(RED))
      .map(([, from, to]) => `${from}->${to}`);
    expect(red.sort()).toEqual(["A->B", "B->A", "C->D", "D->C"]);
  });

  it("two warnings where the domain calls lead one way only", () => {
    const { cycles } = cyclesOf(parse(inShop(joined.replace("domain d { -> a }", ""))));
    expect(cycles.map(members).sort()).toEqual(["A,B", "C,D"]);
  });
});

describe("what makes no cycle between services (#4417)", () => {
  it.each([
    [
      "an async edge written between the services, which the view draws instead",
      "service A { --> B\n domain a { -> b } }\nservice B { -> A\n domain b {} }",
    ],
    ["an async domain call", "service A { domain a { --> b } }\nservice B { -> A\n domain b {} }"],
    ["a client the service delivers", "service A { delivers W }\nclient W { W -> A }"],
    [
      "an edge into the node that holds it",
      "service A { -> Shop.A.a.u\n domain a { usecase u {} } }",
    ],
  ])("%s", (_name, body) => {
    expect(cyclesOf(parse(inShop(body)))).toEqual({ marked: [], cycles: [] });
  });

  it("a line derived from a resource, to a store that calls back", () => {
    const src = `system S {
  service A { domain a { usecase u { resource D.t { operations read } } } }
  database D { table t {} }
  D -> A
}`;
    expect(
      extractView(parse(src).systems, []).childEdges.map((e) => [e.from, e.to]),
    ).toContainEqual(["A", "D"]);
    expect(cyclesOf(parse(src))).toEqual({ marked: [], cycles: [] });
  });

  it.each([
    [
      "in another system, where a node has the id of one here",
      `system S { service A { -> T.B.b }  service B { -> A } }
system T { service B { domain b {} } }`,
    ],
    [
      "in a second block of the system, whose card is not in this frame",
      `system S { service A { -> S.B.b }  B -> A }
system S { service B { domain b {} } }`,
    ],
  ])("an edge into a node %s", (_name, src) => {
    expect(cyclesOf(parse(src))).toEqual({ marked: [], cycles: [] });
  });

  it("calls through a node of another system", () => {
    const src = `system S { service A { domain a { -> T.B.b } } }
system T { service B { domain b { -> S.A.a } } }`;
    expect(cyclesOf(parse(src))).toEqual({ marked: [], cycles: [] });
  });
});

describe("the result does not depend on how the model is written (#4417)", () => {
  it("the order of the services changes neither the group nor the marks (TPL-4389)", () => {
    const blocks = [
      "service A { -> B\n domain a { -> c } }",
      "service B { -> A }",
      "service C { domain c { -> d } }",
      "service D { domain d { -> a } }",
    ];
    for (let shift = 0; shift < blocks.length; shift++) {
      const turned = [...blocks.slice(shift), ...blocks.slice(0, shift)];
      for (const order of [turned, [...turned].reverse()]) {
        const { marked, cycles } = cyclesOf(parse(inShop(order.join("\n"))));
        expect(marked).toEqual(["A->B", "B->A"]);
        expect(cycles.map(members)).toEqual(["A,B,C,D"]);
      }
    }
  });

  it("a cycle split between two files is found once they are merged (TPL-2221)", async () => {
    const [cart, payment] = GATHERED.split(/(?=service Payment)/);
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/index.krs", `import "./b.krs"\n${inShop(cart)}`);
    await fs.writeFile("/p/b.krs", inShop(payment));
    const merged = (await new ImportResolver(fs).resolve("/p/index.krs")).krsFile;
    const { marked, cycles } = cyclesOf(merged);
    expect(marked).toEqual([]);
    expect(cycles.map(members)).toEqual(["Cart,Payment"]);
    expect(new Set(cycles[0].via)).toEqual(new Set(GATHERED_VIA));
  });
});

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

/** Groups of two nodes or more that can all reach one another, by walking every path. */
function groupsOf(pairs: readonly (readonly [string, string])[]): string[] {
  const ids = [...new Set(pairs.flat())];
  const reach = new Map(
    ids.map((id) => {
      const seen = new Set<string>();
      const queue = [id];
      for (const at of queue) {
        for (const [from, to] of pairs) {
          if (from === at && !seen.has(to)) queue.push((seen.add(to), to));
        }
      }
      return [id, seen];
    }),
  );
  const groups = ids.map((id) =>
    ids.filter((o) => o === id || (reach.get(id)!.has(o) && reach.get(o)!.has(id))),
  );
  return [...new Set(groups.filter((g) => g.length > 1).map((g) => g.sort().join()))].sort();
}

describe("random models: warnings follow the lines of the system view (#4417)", () => {
  /** A frame of four services, a client and a queue, with ids that start with `p`. */
  function frame(p: string, next: () => number, system: string | undefined): string {
    const pick = (n: number) => Math.floor(next() * n);
    const arrow = () => (next() < 0.85 ? "->" : "-->");
    const some = (chance: number, line: () => string) => (next() < chance ? line() : "");
    const outer = [0, 1, 2, 3].map((i) => {
      const other = () => (i + 1 + pick(3)) % 4;
      const domains = [0, 1].map((d) => {
        const to = other();
        return `domain ${p}d${i}x${d} {
  ${some(0.4, () => `${arrow()} ${p}d${to}x${pick(2)}`)}
  usecase ${p}u${i}x${d} {}
}`;
      });
      const into = () => {
        const to = other();
        const domain = `${system}.${p}s${to}.${p}d${to}x0`;
        return `${arrow()} ${next() < 0.5 ? domain : `${domain}.${p}u${to}x0`}`;
      };
      return `service ${p}s${i} {
  ${some(0.3, () => `${arrow()} ${p}s${other()}`)}
  ${system ? some(0.2, into) : ""}
  ${system ? some(0.2, () => `${arrow()} ${p}q`) : ""}
  ${domains.join("\n  ")}
}`;
    });
    const at = pick(4);
    const extra = system
      ? `client ${p}c { ${p}c -> ${p}s${pick(4)} }
queue ${p}q {}
${p}q -> ${system}.${p}s${at}.${p}d${at}x1`
      : `queue ${p}q {}`;
    return `${outer.join("\n")}\n${extra}`;
  }

  it("per frame, for 300 of them", () => {
    let warned = 0;
    let marked = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const next = random(seed);
      const file = parse(
        `system S {\n${frame("a", next, "S")}\n}\nsystem T {\n${frame("b", next, "T")}\n}\n${frame("c", next, undefined)}`,
      );
      const systems = withUnassignedSystem(file);
      const slice = extractView(systems, []);
      const drawn: [string, string][] = [];
      for (const [i, system] of systems.entries()) {
        const ids = new Set(system.children.map((c) => c.id));
        for (const edge of slice.systemEdges!.get(systemFrameKey(systems, i))!.edges) {
          if (edge.kind === "sync") drawn.push([edge.from, edge.to]);
        }
        for (const edge of slice.crossSystemEdges) {
          if (edge.kind === "sync" && ids.has(edge.from)) drawn.push([edge.from, edge.target![1]]);
        }
      }
      const written = systems.flatMap((s) =>
        [...s.edges, ...s.children.flatMap((c) => c.edges)].filter(
          (e) => e.kind === "sync" && s.children.some((c) => c.id === e.to) && !e.to.includes("."),
        ),
      );
      const { marked: marks, cycles } = cyclesOf(file);
      expect(cycles.map(members).sort(), `seed ${seed}`).toEqual(groupsOf(drawn));
      const groups = groupsOf(written.map((e) => [e.from, e.to])).map((g) => g.split(","));
      expect(marks, `seed ${seed}`).toEqual(
        written
          .filter((e) => groups.some((g) => g.includes(e.from) && g.includes(e.to)))
          .map((e) => `${e.from}->${e.to}`)
          .sort(),
      );
      warned += cycles.length;
      marked += marks.length;
    }
    expect(warned).toBeGreaterThan(200);
    expect(marked).toBeGreaterThan(50);
  });
});
