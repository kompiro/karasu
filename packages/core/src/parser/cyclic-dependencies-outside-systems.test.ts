import { describe, it, expect } from "vitest";
import { compile } from "../compile/compile.js";
import { compileDeployDiff, compileSystemDiff } from "../compile/compile-diff.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { buildDrawio } from "../exporter/drawio/build-drawio-project.js";
import { ImportResolver } from "../fs/import-resolver.js";
import { buildAllViewsSvg } from "../renderer/drill-down-svg.js";
import type { KrsEdge, KrsFile, KrsNode } from "../types/ast.js";
import { withUnassignedSystem } from "../view/unassigned-system.js";
import { findCyclicDependencies, markCyclicEdges } from "./cyclic-dependencies.js";
import { Parser } from "./parser.js";

// The nodes outside every system stand in the "Unassigned" frame, and a cycle
// between them is found, reported and drawn like one in a system (#4446).

const RED = "#EF4444";
const MUTUAL = `service Cart { -> Payment "charge" }
service Payment { -> Cart "confirm" }
`;
const DEPLOYED = `deploy Production {
  oci cart { realizes Cart }
  oci payment { realizes Payment }
}
`;

function markedOf(roots: readonly KrsNode[]): string[] {
  const edgesIn = (node: KrsNode): KrsEdge[] => [...node.edges, ...node.children.flatMap(edgesIn)];
  return roots
    .flatMap(edgesIn)
    .filter((e) => e.cyclic)
    .map((e) => `${e.from}->${e.to}`)
    .sort();
}

/** The marked edges in and outside the systems, and the nodes each warning names. */
function cyclesOf(file: KrsFile) {
  const frames = withUnassignedSystem(file);
  const groups = findCyclicDependencies(file).flatMap((w) =>
    w.kind === "cyclic-dependency"
      ? [[...w.params.cyclePath.slice(1), ...w.params.alsoInCycle].sort().join()]
      : [],
  );
  return {
    inside: markedOf(file.systems),
    outside: markedOf(frames.slice(file.systems.length)),
    groups: groups.sort(),
  };
}

const parsed = (src: string) => cyclesOf(Parser.parse(src).value);

/** The stroke of each edge line, by the ids of its ends. The invisible hit line is left out. */
function lines(svg: string): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  const groups = svg.matchAll(
    /<g data-edge-from="([^"]*)" data-edge-to="([^"]*)"[^>]*>(.*?)<\/g>/gs,
  );
  for (const [, from, to, body] of groups) {
    for (const [tag] of body.matchAll(/<(?:line|path)[^>]*marker-end[^>]*>/g)) {
      const color = /stroke="([^"]*)"/.exec(tag)![1];
      const dashed = tag.includes("stroke-dasharray") ? " dashed" : "";
      (found[`${from}->${to}`] ??= []).push(color + dashed);
    }
  }
  return found;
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

describe("a cycle between nodes outside every system is found (#4446)", () => {
  it("is marked and gives one warning, at the edge that closes it", () => {
    const file = Parser.parse(MUTUAL).value;
    expect(cyclesOf(file)).toEqual({
      inside: [],
      outside: ["Cart->Payment", "Payment->Cart"],
      groups: ["Cart,Payment"],
    });
    expect(findCyclicDependencies(file)).toMatchObject([
      {
        params: { cyclePath: ["Cart", "Payment", "Cart"], alsoInCycle: [], via: [] },
        loc: { start: { line: 2 } },
      },
    ]);
  });

  it("between top-level domains, and from a node to itself", () => {
    expect(parsed("domain A { -> B }\ndomain B { -> A }\nservice C { -> C }").outside).toEqual([
      "A->B",
      "B->A",
      "C->C",
    ]);
  });

  it.each([
    ["domains of a service", "service Cart { domain A { -> B } domain B { -> A } }"],
    ["tables of a database", "database D { table A {} table B {} A -> B\n B -> A }"],
  ])("%s are warned about and not marked, as in a system", (_name, src) => {
    expect(parsed(src)).toEqual({ inside: [], outside: [], groups: ["A,B"] });
  });

  it("a random model gives the same marks and groups as it does inside a system", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const next = random(seed);
      const count = 3 + Math.floor(next() * 6);
      const pick = () => Math.floor(next() * count);
      const body = Array.from({ length: count }, (_, i) => {
        const targets = Array.from({ length: 1 + Math.floor(next() * 2) }, pick);
        const inner = [0, 1, 2].map((d) => `domain d${i}x${d} { -> d${i}x${(d + pick()) % 3} }`);
        const arrow = next() < 0.8 ? "->" : "-->";
        return `service n${i} { ${targets.map((t) => `${arrow} n${t}`).join(" ")} ${inner.join(" ")} }`;
      }).join("\n");
      const outside = parsed(body);
      const inside = parsed(`system S {\n${body}\n}`);
      expect(outside.outside, `seed ${seed}`).toEqual(inside.inside);
      expect(outside.groups, `seed ${seed}`).toEqual(inside.groups);
    }
  });

  it("a node with the id of a system is a node of its own (#4357)", () => {
    const { inside, outside, groups } = parsed(`system Web {
  service Api { -> Store }
  service Store {}
}
service Web {
  -> Api
  domain A { -> B }
  domain B { -> A }
}
service Api { -> Web }
`);
    expect(inside).toEqual([]);
    expect(outside).toEqual(["Api->Web", "Web->Api"]);
    expect(groups).toEqual(["A,B", "Api,Web"]);
  });

  it("nodes of two kinds with one id are one node, as they are one card", () => {
    const src = "service Orders { -> Billing }\ndatabase Billing {}\ndomain Billing { -> Orders }";
    expect(parsed(src).groups).toEqual(["Billing,Orders"]);
    const { svg } = compile(src, { diagramType: "system" });
    expect(svg.match(/data-node-path="Billing"/g)).toHaveLength(1);
    expect(lines(svg)).toEqual({ "Orders->Billing": [RED], "Billing->Orders": [RED] });
  });

  it("a cycle through a node of a system and one outside is not looked for", () => {
    expect(parsed("system S { service A { -> B } }\nservice B { -> A }")).toEqual({
      inside: [],
      outside: [],
      groups: [],
    });
  });

  it("async edges close no cycle", () => {
    expect(parsed("service A { -> B }\nservice B { --> A }").groups).toEqual([]);
  });

  it("a cycle split between two files is marked once they are merged (TPL-2221)", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/index.krs", `import "./b.krs"\nservice A { -> B }\n`);
    await fs.writeFile("/p/b.krs", `service B { -> A }\n`);
    const merged = (await new ImportResolver(fs).resolve("/p/index.krs")).krsFile;
    expect(cyclesOf(merged)).toEqual({
      inside: [],
      outside: ["A->B", "B->A"],
      groups: ["A,B"],
    });
  });

  it("deriving the flags again clears one that no longer holds (TPL-2791)", () => {
    const file = Parser.parse(MUTUAL).value;
    file.services[1].edges.pop();
    markCyclicEdges(file);
    expect(cyclesOf(file).outside).toEqual([]);
  });
});

describe("a cycle outside every system is drawn in red (#4446)", () => {
  const bothRed = { "Cart->Payment": [RED], "Payment->Cart": [RED] };

  it("in the system view and in the deploy view", () => {
    const drawn = (diagramType: "system" | "deploy") =>
      lines(compile(MUTUAL + DEPLOYED, { diagramType }).svg);
    expect(drawn("system")).toEqual(bothRed);
    expect(drawn("deploy")).toEqual(bothRed);
  });

  it("in both of them in the export of every view", () => {
    const result = buildAllViewsSvg(Parser.parse(MUTUAL + DEPLOYED).value);
    expect(lines(result.svg)).toEqual({
      "Cart->Payment": [RED, RED],
      "Payment->Cart": [RED, RED],
    });
  });

  it("on the System page of the draw.io export too (#4484)", () => {
    const xml = buildDrawio(Parser.parse(MUTUAL).value, { view: "system" });
    const lineColors = [...xml.matchAll(/<mxCell [^>]*edge="1"[^>]*>/g)].map(
      ([cell]) => /strokeColor=([^;"]*)/.exec(cell)?.[1],
    );
    expect(lineColors).toEqual(["#d32f2f", "#d32f2f"]);
  });

  it("but in no diff view", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before/index.krs", MUTUAL + DEPLOYED);
    await fs.writeFile("/after/index.krs", `${MUTUAL}${DEPLOYED}service Mail {}\n`);
    const paths = { beforeEntryPath: "/before/index.krs", afterEntryPath: "/after/index.krs", fs };
    for (const { svg } of [await compileSystemDiff(paths), await compileDeployDiff(paths)]) {
      expect(svg).toContain('data-edge-from="Cart"');
      expect(svg).not.toContain(RED);
    }
  });
});

describe("the deploy view styles the edges outside every system (#4446, TPL-219)", () => {
  const ASYNC = "service Cart { --> Payment }\nservice Payment {}\n";
  const dashed = { "Cart->Payment": [expect.stringMatching(/ dashed$/)] };

  it("draws an async one dashed: alone, in the export of every view and in a diff", async () => {
    const src = ASYNC + DEPLOYED;
    expect(lines(compile(src, { diagramType: "deploy" }).svg)).toEqual(dashed);

    const all = buildAllViewsSvg(Parser.parse(src).value);
    expect(lines(all.svg)["Cart->Payment"]).toHaveLength(2);
    expect(lines(all.svg)["Cart->Payment"].every((l) => l.endsWith(" dashed"))).toBe(true);

    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before/index.krs", src);
    await fs.writeFile("/after/index.krs", src);
    const diff = await compileDeployDiff({
      beforeEntryPath: "/before/index.krs",
      afterEntryPath: "/after/index.krs",
      fs,
    });
    expect(lines(diff.svg)).toEqual(dashed);
  });

  it("marks the sync line red and leaves the async one of the same pair", () => {
    const src = `service Cart {
  -> Payment
  --> Payment
}
service Payment { -> Cart }
${DEPLOYED}`;
    expect(lines(compile(src, { diagramType: "deploy" }).svg)).toEqual({
      "Cart->Payment": [RED, expect.stringMatching(new RegExp(`^(?!${RED}).* dashed$`))],
      "Payment->Cart": [RED],
    });
  });

  it("leaves the frame of a system's node alone where a node outside has its id", () => {
    const deployed = (outside: string) =>
      `system Shop { service Api @deprecated {} }\n${outside}\ndeploy P { oci a { realizes Shop.Api } }`;
    const frames = (src: string) =>
      [
        compile(src, { diagramType: "deploy" }).svg,
        buildAllViewsSvg(Parser.parse(src).value).svg,
      ].map(
        (svg) => /<g data-container-id="Api"[^>]*>\s*<rect[^>]*stroke="([^"]*)"/.exec(svg)?.[1],
      );
    expect(frames(deployed(""))).toEqual(["#075985", "#075985"]);
    expect(frames(deployed("database Api @migration_target {}"))).toEqual(frames(deployed("")));
  });

  it("keeps the red of a system's cycle where nodes outside have the same two ids", () => {
    const src = `system Shop {
  ${MUTUAL}
}
service Cart { -> Payment }
service Payment {}
deploy Production {
  oci cart { realizes Shop.Cart }
  oci payment { realizes Shop.Payment }
}
`;
    expect(parsed(src).outside).toEqual([]);
    const single = lines(compile(src, { diagramType: "deploy" }).svg);
    expect(Object.values(single)).toEqual([[RED], [RED]]);

    const all = buildAllViewsSvg(Parser.parse(src).value);
    const deployPart = all.svg.slice(all.svg.indexOf('class="ghost-edges"'));
    expect(Object.values(lines(deployPart))).toEqual([[RED], [RED]]);
  });
});
