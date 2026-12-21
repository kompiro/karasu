import { describe, expect, it } from "vitest";
import { compileSystemDiff } from "../compile/compile-diff.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { Parser } from "../parser/parser.js";
import { edgeDiffKey, edgeKey } from "../view/edge-key.js";
import { extractView } from "../view/view-extract.js";
import { diffSystemViewSlices } from "./view-diff.js";

// #4102: compare mode paired edges by their two ids alone, so every edge between
// the same two nodes got one state. A second edge that was added showed as
// unchanged, one that was removed was not drawn, and a change of label or kind
// showed as unchanged. An edge is now paired by its ids, kind and authored
// label; a changed one reads as removed and added (kompiro's decision on #4102).
// The writer (`diffEdgeArray`) and the readers (edge layer, collapse stubs, the
// root view's frames) change together, so the rendered SVG is checked too
// (TPL-1352).

const shop = (edges: string) => `
system Shop {
  service Api {}
  service Web {}
${edges}
}
`;

const ONE = shop(`  Api -> Web "asks"`);
const TWO = shop(`  Api -> Web "asks"\n  Api --> Web "pays"`);
const RELABELLED = shop(`  Api -> Web "pays"`);
const REKINDED = shop(`  Api --> Web "asks"`);

const viewOf = (krs: string, viewPath: string[] = []) =>
  extractView(Parser.parse(krs).value.systems, viewPath);

/** State of each union edge, as `<kind>:<label>`, read through its own key. */
const edgeStates = (before: string, after: string, viewPath: string[] = []) => {
  const diff = diffSystemViewSlices(viewOf(before, viewPath), viewOf(after, viewPath));
  return {
    diff,
    states: Object.fromEntries(
      diff.slice.childEdges.map((e) => [
        `${e.kind}:${e.label}`,
        diff.edges.get(edgeDiffKey(e))?.state,
      ]),
    ),
  };
};

describe("compare mode tells apart edges between the same two nodes (#4102)", () => {
  it("shows a second edge that was added as added, and the first as unchanged", () => {
    const { diff, states } = edgeStates(ONE, TWO);
    expect(states).toEqual({ "sync:asks": "unchanged", "async:pays": "added" });
    // The pair as a whole holds edges in two states.
    expect(diff.edges.get(edgeKey({ from: "Api", to: "Web" }))?.state).toBe("changed");
  });

  it("keeps a second edge that was removed in the union, as removed", () => {
    const { states } = edgeStates(TWO, ONE);
    expect(states).toEqual({ "sync:asks": "unchanged", "async:pays": "removed" });
  });

  it("shows an edge whose label changed as removed and added", () => {
    const { states } = edgeStates(ONE, RELABELLED);
    expect(states).toEqual({ "sync:pays": "added", "sync:asks": "removed" });
  });

  it("shows an edge whose kind changed as removed and added", () => {
    const { states } = edgeStates(ONE, REKINDED);
    expect(states).toEqual({ "async:asks": "added", "sync:asks": "removed" });
  });

  it("keeps the pair entry of a lone edge as that edge's state", () => {
    const { diff } = edgeStates(ONE, ONE);
    expect(diff.edges.get(edgeKey({ from: "Api", to: "Web" }))?.state).toBe("unchanged");
    const { diff: added } = edgeStates(shop(""), ONE);
    expect(added.edges.get(edgeKey({ from: "Api", to: "Web" }))?.state).toBe("added");
  });

  it("pairs a second copy of an identical edge with a second copy", () => {
    const twice = shop(`  Api -> Web "asks"\n  Api -> Web "asks"`);
    const { diff } = edgeStates(twice, ONE);
    // One copy is still there, so the edge stays unchanged; the union keeps both.
    expect(diff.slice.childEdges).toHaveLength(2);
    expect(diff.edges.get(edgeDiffKey(diff.slice.childEdges[0]))?.state).toBe("unchanged");
  });

  it("keeps an aggregated edge one edge while its count moves", () => {
    // The `N domain edges` label is made by the machine, not written: a count
    // that moves is a change of the edge's constituents, not a new edge.
    const agg = (extra: string) => `
system Shop {
  service Catalog {
    domain CatalogA { CatalogA -> OrdersA "reads" }
    domain CatalogB { CatalogB -> OrdersA "reads" }
${extra}
  }
  service Orders {
    domain OrdersA
  }
}
`;
    const { diff } = edgeStates(
      agg(""),
      agg(`    domain CatalogC { CatalogC -> OrdersA "reads" }`),
    );
    expect(diff.slice.childEdges).toHaveLength(1);
    const [edge] = diff.slice.childEdges;
    expect(diff.edges.get(edgeDiffKey(edge))?.state).toBe("changed");
  });
});

/** `<kind>:<label>` → `data-diff-state` of every drawn edge between `from` and `to`. */
const drawnStates = (svg: string, from: string, to: string): Record<string, string | null> => {
  const out: Record<string, string | null> = {};
  for (const m of svg.matchAll(/<g [^>]*data-edge-from="[^"]*"[^>]*>/g)) {
    const attr = (name: string) => new RegExp(`${name}="([^"]*)"`).exec(m[0])?.[1] ?? null;
    if (attr("data-edge-from") !== from || attr("data-edge-to") !== to) continue;
    out[`${attr("data-edge-kind")}:${attr("data-edge-label")}`] = attr("data-diff-state");
  }
  return out;
};

const compileDiff = async (before: string, after: string, viewPath: string[] = []) => {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/before.krs", before);
  await fs.writeFile("/after.krs", after);
  const result = await compileSystemDiff({
    beforeEntryPath: "/before.krs",
    afterEntryPath: "/after.krs",
    fs,
    viewPath,
  });
  return result.svg;
};

describe("the rendered compare view draws each edge in its own state (#4102)", () => {
  it("on a system's page", async () => {
    const svg = await compileDiff(ONE, TWO, ["Shop"]);
    expect(drawnStates(svg, "Api", "Web")).toEqual({
      "sync:asks": "unchanged",
      "async:pays": "added",
    });
  });

  it("draws an edge whose label changed twice, removed and added", async () => {
    const svg = await compileDiff(ONE, RELABELLED, ["Shop"]);
    expect(drawnStates(svg, "Api", "Web")).toEqual({
      "sync:asks": "removed",
      "sync:pays": "added",
    });
  });

  it("in one frame of the multi-system root", async () => {
    // Each frame reads its own map (#2756); the edge's own key must reach it.
    const other = `\nsystem Admin {\n  service Console {}\n}\n`;
    const svg = await compileDiff(ONE + other, TWO + other);
    expect(drawnStates(svg, "Api", "Web")).toEqual({
      "sync:asks": "unchanged",
      "async:pays": "added",
    });
  });

  it("on a cross-system edge of the root", async () => {
    const two = (edges: string) => `
system Portal {
  service Web {
${edges}
  }
}
system Shop {
  service Checkout {}
}
`;
    const svg = await compileDiff(
      two(`    -> Shop.Checkout "pays now"`),
      two(`    -> Shop.Checkout "pays now"\n    --> Shop.Checkout "sends the receipt"`),
    );
    const drawn = Object.entries(
      Object.fromEntries(
        [...svg.matchAll(/<g [^>]*data-edge-label="([^"]*)"[^>]*>/g)].map((m) => [
          m[1],
          /data-diff-state="([^"]*)"/.exec(m[0])?.[1] ?? null,
        ]),
      ),
    );
    expect(Object.fromEntries(drawn)).toMatchObject({
      "pays now": "unchanged",
      "sends the receipt": "added",
    });
  });
});

describe("a service edge derived from domain edges stays one edge, changed by its domain edges (#4102, #4179)", () => {
  // While it stands for one domain edge the derived service edge carries that
  // edge's label; from two it reads `N domain edges`. Its identity leaves the
  // label out, so it stays one line; whether it changed is read from the domain
  // edges behind it, a single one included (#4179).
  const model = (domains: string) => `
system Shop {
  service Catalog {
${domains}
  }
  service Orders {
    domain OrdersA
  }
}
`;
  const READS = '    domain CatalogA { CatalogA -> OrdersA "reads" }';
  const WRITES = '    domain CatalogB { CatalogB -> OrdersA "writes" }';
  const LISTS = '    domain CatalogC { CatalogC -> OrdersA "lists" }';

  /** The `Catalog` → `Orders` lines: their state and the detail rows they list. */
  const drawn = async (before: string, after: string) => {
    const svg = await compileDiff(model(before), model(after), ["Shop"]);
    return [
      ...svg.matchAll(
        /<g [^>]*data-edge-from="Catalog"[^>]*>[\s\S]*?<\/g>\s*<\/g>|<g [^>]*data-edge-from="Catalog"[^>]*>[\s\S]*?<\/g>/g,
      ),
    ]
      .filter(([g]) => /^<g [^>]*data-edge-to="Orders"/.test(g))
      .map(([g]) => {
        const rows = /data-domain-edges="([^"]*)"/.exec(g)?.[1];
        const listed = rows
          ? (
              JSON.parse(rows.replaceAll("&quot;", '"')) as Array<{
                label: string;
                diffState: string;
              }>
            )
              .map((r) => `${r.label}:${r.diffState}`)
              .sort()
          : [];
        return { state: /data-diff-state="([^"]*)"/.exec(g)?.[1], listed };
      });
  };

  it.each([
    [
      "gains a second domain edge",
      READS,
      `${READS}\n${WRITES}`,
      ["reads:unchanged", "writes:added"],
    ],
    [
      "loses its second domain edge",
      `${READS}\n${WRITES}`,
      READS,
      ["reads:unchanged", "writes:removed"],
    ],
    [
      "has its one domain edge renamed",
      READS,
      READS.replace("reads", "writes"),
      ["reads:removed", "writes:added"],
    ],
    ["has its one domain edge replaced", READS, WRITES, ["reads:removed", "writes:added"]],
    [
      "gains a third domain edge",
      `${READS}\n${WRITES}`,
      `${READS}\n${WRITES}\n${LISTS}`,
      ["lists:added", "reads:unchanged", "writes:unchanged"],
    ],
  ])(
    "draws one line, changed, that %s, listing each domain edge's state",
    async (_, b, a, rows) => {
      expect(await drawn(b, a)).toEqual([{ state: "changed", listed: rows }]);
    },
  );

  it("reads each frame's own domain edges in the multi-system root", async () => {
    // Each frame keeps its own details (#2756); a single passthrough's too.
    const other = `\nsystem Admin {\n  service Console {}\n}\n`;
    const svg = await compileDiff(model(READS) + other, model(`${READS}\n${WRITES}`) + other);
    const line = /<g [^>]*data-edge-from="Catalog"[^>]*data-edge-to="Orders"[^>]*>/.exec(svg)?.[0];
    expect(line).toContain('data-diff-state="changed"');
  });

  /** Lines from `CatalogA` with both services expanded: `<state>:<listed rows>`. */
  const expandedLines = async (before: string, after: string) => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before.krs", model(before));
    await fs.writeFile("/after.krs", model(after));
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/before.krs",
      afterEntryPath: "/after.krs",
      fs,
      // Services expand in place on the root view (#1921).
      expandedContainers: new Set(["Catalog", "Orders"]),
    });
    const groups = svg.split(/(?=<g [^>]*data-edge-from=)/).slice(1);
    return groups
      .filter((g) => g.startsWith('<g data-edge-from="CatalogA"'))
      .map((g) => {
        const state = /data-diff-state="([^"]*)"/.exec(g)?.[1];
        const rows = /data-domain-edges="([^"]*)"/.exec(g)?.[1];
        const listed = rows
          ? (
              JSON.parse(rows.replaceAll("&quot;", '"')) as Array<{
                label: string;
                diffState: string;
              }>
            )
              .map((r) => `${r.label}:${r.diffState}`)
              .sort()
              .join(",")
          : "-";
        return `${state}:${listed}`;
      })
      .sort();
  };
  const ONE_EDGE = '    domain CatalogA { CatalogA -> OrdersA "reads" }';
  const TWO_EDGES =
    '    domain CatalogA {\n      CatalogA -> OrdersA "reads"\n      CatalogA -> OrdersA "writes"\n    }';

  it("lists nothing on a relabelled domain edge between two expanded services", async () => {
    // Between two expanded services the line is the authored domain edge, so
    // its relabel reads as two lines, removed and added, each with no list.
    expect(await expandedLines(ONE_EDGE, ONE_EDGE.replace("reads", "writes"))).toEqual([
      "added:-",
      "removed:-",
    ]);
  });

  it.each([
    ["one to two", ONE_EDGE, TWO_EDGES, ["added:reads:unchanged,writes:added", "removed:-"]],
    ["two to one", TWO_EDGES, ONE_EDGE, ["added:-", "removed:reads:unchanged,writes:removed"]],
  ])(
    "between two expanded services, from %s domain edges, lists rows on the aggregate only",
    async (_, b, a, lines) => {
      expect(await expandedLines(b, a)).toEqual(lines);
    },
  );

  it("draws an untouched single passthrough unchanged, with nothing to list", async () => {
    expect(await drawn(READS, READS)).toEqual([{ state: "unchanged", listed: [] }]);
  });
});

describe("a collapsed stub folds the states of each edge it stands for (#4102)", () => {
  it("decorates the stub edge when one of two edges to the folded card was added", async () => {
    // Before #4102 both edges read the pair's one state, `unchanged`, so the
    // stub standing for them stayed undecorated though an edge was added.
    const model = (edges: string) => `
system Shop {
  service Api {}
  database Db {}
${edges}
}
`;
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before.krs", model(`  Api -> Db "reads"`));
    await fs.writeFile("/after.krs", model(`  Api -> Db "reads"\n  Api --> Db "writes"`));
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/before.krs",
      afterEntryPath: "/after.krs",
      fs,
      viewPath: ["Shop"],
      collapsedCategories: new Set(["infra"]),
    });
    const stubStates = [...svg.matchAll(/<g [^>]*data-edge-to="__collapsed[^"]*"[^>]*>/g)].map(
      ([tag]) => /data-diff-state="([^"]*)"/.exec(tag)?.[1] ?? null,
    );
    // Drawn, and decorated: a missing stub must not pass.
    expect(stubStates.length).toBeGreaterThan(0);
    expect(stubStates).toContain("changed");
  });
});
