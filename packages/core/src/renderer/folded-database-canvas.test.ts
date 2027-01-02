import { describe, it, expect } from "vitest";
import { Parser } from "../parser/parser.js";
import { compile, compileSystemDiff, InMemoryFileSystemProvider } from "../index.js";
import { extractView } from "../view/view-extract.js";
import { countPolylinePenetrations } from "./edge-geometry.js";
import { layout } from "./layout.js";
import type { LayoutResult } from "./layout-types.js";
import type { FoldedRelation } from "./card-edge.js";

// A `database` canvas with folded groups (#4539): the folded cards share rows, and no
// relation is lost in the fold. Each is on a line that lists it, inside one card that
// counts it, or still drawn by itself (TPL-3022).

const TABLES = {
  sales: ["orders", "order_items", "refunds"],
  people: ["customers", "addresses"],
  stock: ["products", "warehouses"],
  money: ["invoices", "payments"],
};
const ALONE = ["audit_log", "settings"];

/** One line of the model for each relation. The marks are those of ADR-2585. */
const RELATIONS = [
  'orders -> customers "placed by"',
  "orders -> addresses [inferred]",
  "refunds -> customers [projected]",
  "refunds -> addresses [inferred]",
  "invoices -> customers",
  'invoices -> addresses "billed to"',
  'orders -> products "contains"',
  "products -> invoices [inferred]",
  "orders --> invoices",
  "order_items -> orders",
  "refunds -> orders",
  "addresses -> customers",
  "audit_log -> orders",
  'settings -> audit_log "configures"',
];

const model = (relations = RELATIONS, tables = TABLES) => `
system Shop {
  database Db {
    ${[...Object.values(tables).flat(), ...ALONE].map((t) => `table ${t} {}`).join("\n    ")}
    ${relations.join("\n    ")}
    ${Object.entries(tables)
      .map(
        ([id, members]) => `boundary ${id} {\n${members.map((t) => `contains ${t}`).join("\n")}\n}`,
      )
      .join("\n    ")}
  }
  service App {}
  App -> Db
}
`;

const PATH = ["Shop", "Db"];

function svgOf(src: string, collapsedGroups?: ReadonlySet<string>, interactive = true): string {
  const result = compile(src, {
    diagramType: "system",
    viewPath: PATH,
    groupBy: "boundary",
    collapsedGroups,
    interactive,
  });
  if (result.diagramType !== "system") throw new Error("expected the system view");
  return result.svg;
}

const unescape = (text: string) =>
  text.replaceAll("&quot;", '"').replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/** The groups as the app reads them, from the canvas itself (ADR-2120). */
const groupsIn = (svg: string) =>
  new Set([...svg.matchAll(/data-collapse-group="([^"]+)"/g)].map((m) => unescape(m[1])));

const GROUPS = [...groupsIn(svgOf(model()))];
const groupNamed = (id: string) => GROUPS.find((key) => key.includes(id))!;

function laidOut(collapsed: string[], src = model()): LayoutResult {
  const file = Parser.parse(src).value;
  return layout(extractView(file.systems, PATH), {
    groupBy: "boundary",
    boundaryMembership: file.boundaryMembership,
    scopedBoundaryMembership: file.scopedBoundaryMembership,
    collapsedGroups: new Set(collapsed),
  });
}

/** The markup of each line, the first tag of its group included. */
const edgesIn = (svg: string) =>
  svg.split(/(?=<g[^>]* class="krs-edge)/).filter((part) => /^<g[^>]* class="krs-edge/.test(part));

/** What each line that ends on a folded card stands for, by its two cards and its kind. */
function listsIn(svg: string): Map<string, FoldedRelation[]> {
  return new Map(
    edgesIn(svg).flatMap((edge): [string, FoldedRelation[]][] => {
      const list = edge.match(/data-folded-relations="([^"]*)"/);
      if (!list) return [];
      const at = (name: string) => unescape(edge.match(new RegExp(`${name}="([^"]*)"`))![1]);
      const short = (id: string) => Object.keys(TABLES).find((g) => id.includes(g)) ?? id;
      const key = `${short(at("data-edge-from"))} ${at("data-edge-kind")} ${short(at("data-edge-to"))}`;
      return [[key, JSON.parse(unescape(list[1])) as FoldedRelation[]]];
    }),
  );
}

describe("a database canvas with folded groups (#4539)", () => {
  it("finds the four groups of the fixture", () => {
    expect(GROUPS).toHaveLength(4);
  });

  // Three groups point at a fourth, so nothing asks for a row of their own.
  const SIDE_BY_SIDE = model([
    "orders -> customers",
    "products -> customers",
    "invoices -> customers",
  ]);

  it("puts folded cards side by side, and tells each table once (AC-1)", () => {
    const { nodes } = laidOut(GROUPS, SIDE_BY_SIDE);
    const folded = [...nodes.values()].filter((n) => n.folded);
    expect(folded).toHaveLength(4);
    const rows = new Set(folded.map((n) => n.y));
    expect(rows.size).toBeLessThan(folded.length);

    const members = folded.map((n) => n.label.match(/^(\w+) \((\d+)\)$/)!.slice(1));
    expect(Object.fromEntries(members.map(([id, count]) => [id, Number(count)]))).toEqual({
      sales: 3,
      people: 2,
      stock: 2,
      money: 2,
    });
    const shown = [...nodes.values()].filter((n) => !n.folded).map((n) => n.id);
    expect(shown.sort()).toEqual([...ALONE].sort());
  });

  it("stands the folded cards below an open group, among the tables of no group (AC-1)", () => {
    const { nodes } = laidOut(
      GROUPS.filter((g) => g !== groupNamed("people")),
      SIDE_BY_SIDE,
    );
    const bottom = Math.max(...TABLES.people.map((t) => nodes.get(t)!.y + nodes.get(t)!.height));
    const others = [...nodes.values()].filter((n) => !TABLES.people.includes(n.id));
    expect(others).toHaveLength(5);
    for (const other of others) expect(other.y).toBeGreaterThan(bottom);
    expect(new Set(others.map((n) => n.y)).size).toBeLessThan(others.length);
  });

  // Every subset of the groups.
  it.each(Array.from({ length: 16 }, (_, bits) => bits))(
    "accounts for every relation with the groups %i folded (AC-2)",
    (bits) => {
      const { nodes, edges } = laidOut(GROUPS.filter((_, i) => bits & (1 << i)));
      const inside = [...nodes.values()].reduce((sum, n) => sum + (n.folded?.inside ?? 0), 0);
      const listed = edges.reduce((sum, e) => sum + (e.foldedRelations?.length ?? 0), 0);
      const single = edges.filter((e) => !e.foldedRelations).length;
      expect(inside + listed + single).toBe(RELATIONS.length);
    },
  );

  it("lists the relations of a line with their labels and marks (AC-3)", () => {
    const lists = listsIn(svgOf(model(), new Set(GROUPS)));
    expect([...lists.keys()].sort()).toEqual([
      "audit_log sync sales",
      "money sync people",
      "sales async money",
      "sales sync people",
      "sales sync stock",
      "stock sync money",
    ]);
    const list = lists.get("sales sync people")!;
    expect(list.map(({ from, to, label, marks }) => [from, to, label, marks])).toEqual([
      ["orders", "customers", "placed by", []],
      ["orders", "addresses", undefined, ["inferred"]],
      ["refunds", "customers", undefined, ["projected"]],
      ["refunds", "addresses", undefined, ["inferred"]],
    ]);
  });

  it("labels a line with its count, or with the label of the only relation (AC-3)", () => {
    const { edges } = laidOut(GROUPS);
    const labelOf = (from: string, to: string, kind = "sync") =>
      edges.find((e) => e.from.includes(from) && e.to.includes(to) && e.kind === kind)?.label;
    expect(labelOf("sales", "people")).toBe("4");
    expect(labelOf("money", "people")).toBe("2");
    expect(labelOf("sales", "stock")).toBe("contains");
    expect(labelOf("audit_log", "sales")).toBe("1");
    expect(labelOf("settings", "audit_log")).toBe("configures");
  });

  it("draws a line as its least confirmed relation, and as confirmed only when all are (AC-4)", () => {
    /** The stroke of the line from `orders` to `customers`, whose two groups are folded. */
    const strokeOf = (...marks: string[]) => {
      const tables = { sales: TABLES.sales, people: TABLES.people } as typeof TABLES;
      const pairs = ["orders -> customers", "refunds -> customers", "orders -> addresses"];
      const src = model(
        marks.map((mark, i) => `${pairs[i]} ${mark}`),
        tables,
      );
      const svg = svgOf(src, groupsIn(svgOf(src)));
      const [edge] = edgesIn(svg);
      return edge.match(/<(?:line|path|polyline)[^>]* stroke="(#[0-9A-Fa-f]{6})"/)![1];
    };
    const [confirmed, projected, inferred] = ["", "[projected]", "[inferred]"].map((m) =>
      strokeOf(m),
    );
    expect(new Set([confirmed, projected, inferred]).size).toBe(3);
    expect(strokeOf("", "")).toBe(confirmed);
    expect(strokeOf("", "[projected]")).toBe(projected);
    expect(strokeOf("[inferred]", "[projected]")).toBe(projected);
    expect(strokeOf("", "[inferred]")).toBe(inferred);
    expect(strokeOf("", "[inferred]", "[projected]")).toBe(projected);
  });

  it("does not give a line the identity of one of its relations", () => {
    const edges = edgesIn(svgOf(model(), new Set(GROUPS)));
    const named = edges.filter((edge) => edge.includes("data-edge-canonical-id"));
    expect(edges).toHaveLength(7);
    expect(named).toHaveLength(1);
    expect(named[0]).toContain("configures");
  });

  it("takes no rule about one relation, whatever their order", () => {
    const sheet = `edge#orders->customers { color: #00FF00; stroke-style: dashed; }
edge[inferred] { stroke-style: dotted; }
edge[projected] { color: #123456; }`;
    const lineOf = (...relations: string[]) => {
      const result = compile(model(relations), {
        diagramType: "system",
        viewPath: PATH,
        groupBy: "boundary",
        collapsedGroups: new Set(GROUPS),
        styleSource: sheet,
      });
      const [edge] = edgesIn(result.svg);
      const [line] = edge.match(/<(?:line|path|polyline)[^>]* stroke="#[^>]*>/)!;
      const color = line.match(/ stroke="([^"]+)"/)![1];
      const arrow = line.match(/url\(#([^)]+)\)/)![1];
      expect(result.svg).toContain(`<marker id="${arrow}"`);
      return [color, line.match(/stroke-dasharray="([^"]+)"/)?.[1]];
    };
    const plain = lineOf("refunds -> addresses");
    expect(lineOf("orders -> customers", "refunds -> addresses")).toEqual(plain);
    expect(lineOf("refunds -> addresses", "orders -> customers")).toEqual(plain);
    expect(lineOf("orders -> customers [projected]")).toEqual(["#123456", undefined]);
    const inferred = lineOf("refunds -> addresses [inferred]", "orders -> customers");
    expect(inferred[1]).toBeDefined();
    expect(lineOf("orders -> customers", "refunds -> addresses [inferred]")).toEqual(inferred);
  });

  it("is a button that names its group, and tells how many relations are inside (AC-5)", () => {
    const svg = svgOf(model(), new Set(GROUPS));
    expect(groupsIn(svg)).toEqual(new Set(GROUPS));
    const sales = svg
      .split('<g class="krs-group-stub"')
      .slice(1) // before the first card, the labels of the lines name it too
      .find((part) => part.includes("sales (3)"))!;
    expect(sales).toMatch(
      /role="button"[^>]*aria-label="Expand sales \(3\)"|aria-label="Expand sales \(3\)"[^>]*role="button"/,
    );
    expect(sales).toContain("<title>Relations inside: 2</title>");
  });

  it("has the count but no button in a static drawing", () => {
    const svg = svgOf(model(), new Set(GROUPS), false);
    expect(svg).toContain("<title>Relations inside: 2</title>");
    expect(svg).not.toContain("data-collapse-group");
    expect(svg).not.toContain('role="button"');
    expect(svg).not.toContain("krs-group-controls");
  });

  describe("in compare mode", () => {
    /** The folded canvas of a comparison, as each line's own state and those it lists. */
    async function statesOf(before: string[], after: string[]) {
      const fs = new InMemoryFileSystemProvider();
      await fs.writeFile("before.krs", model(before));
      await fs.writeFile("after.krs", model(after));
      const { svg } = await compileSystemDiff({
        beforeEntryPath: "before.krs",
        afterEntryPath: "after.krs",
        fs,
        viewPath: PATH,
        groupBy: "boundary",
        collapsedGroups: new Set(GROUPS),
        interactive: true,
      });
      return [...listsIn(svg)].map(([line, list], i) => ({
        line,
        state: edgesIn(svg)[i].match(/data-diff-state="(\w+)"/)?.[1],
        listed: list.map((r) => r.diffState),
      }));
    }

    it("keeps the change of each relation", async () => {
      const after = ["orders -> customers", "refunds -> customers", "orders -> addresses"];
      expect(await statesOf(after.slice(0, 2), after)).toEqual([
        {
          line: "sales sync people",
          state: "changed",
          listed: ["unchanged", "unchanged", "added"],
        },
      ]);
    });

    it("does not give a `->` line the change of the `-->` line beside it", async () => {
      const before = ["orders -> customers"];
      expect(await statesOf(before, [...before, "orders --> addresses"])).toEqual([
        { line: "sales sync people", state: "unchanged", listed: ["unchanged"] },
        { line: "sales async people", state: "added", listed: ["added"] },
      ]);
    });
  });

  it("keeps a `-->` line dashed, confirmed or not", () => {
    const dashes = (relation: string) =>
      /stroke-dasharray/.test(edgesIn(svgOf(model([relation]), new Set(GROUPS)))[0]);
    expect(dashes("orders --> customers")).toBe(true);
    expect(dashes("orders --> customers [inferred]")).toBe(true);
    expect(dashes("orders -> customers")).toBe(false);
    expect(dashes("orders -> customers [inferred]")).toBe(false);
  });

  describe("with its external tables folded too, as Collapse all does", () => {
    const EXTERNAL = `system Shop {
  database Db {
    table a {} table b {} table log {}
    table ext [external] {} table ext2 [external] {}
    ext -> a
    ext2 -> b [projected]
    ext -> ext2
    ext2 -> log
    log -> a
    boundary s { contains a contains b }
  }
}`;
    const foldedBoth = (groups: string[]) => {
      const file = Parser.parse(EXTERNAL).value;
      return layout(extractView(file.systems, PATH), {
        groupBy: "boundary",
        scopedBoundaryMembership: file.scopedBoundaryMembership,
        collapsedGroups: new Set(groups),
        collapsedCategories: new Set(["external"]),
      });
    };

    it("accounts for every relation (AC-2)", () => {
      for (const groups of [[], [...groupsIn(svgOf(EXTERNAL))]]) {
        const { nodes, edges } = foldedBoth(groups);
        const inside = [...nodes.values()].reduce((sum, n) => sum + (n.folded?.inside ?? 0), 0);
        const drawn = edges.reduce((sum, e) => sum + (e.foldedRelations?.length ?? 1), 0);
        expect(inside).toBe(1);
        expect(inside + drawn).toBe(5);
      }
    });

    it("lists what the model wrote, in the colour of the least confirmed (AC-3, AC-4)", () => {
      const result = compile(EXTERNAL, {
        diagramType: "system",
        viewPath: PATH,
        groupBy: "boundary",
        interactive: true,
        collapsedGroups: groupsIn(svgOf(EXTERNAL)),
        collapsedCategories: new Set(["external"]),
      });
      const edge = edgesIn(result.svg).find((part) => part.includes("ext2&quot;,&quot;fromLabel"))!;
      const list = JSON.parse(
        unescape(edge.match(/data-folded-relations="([^"]*)"/)![1]),
      ) as FoldedRelation[];
      expect(list.map((r) => [r.from, r.to, r.marks])).toEqual([
        ["ext", "a", []],
        ["ext2", "b", ["projected"]],
      ]);
      expect(edge).toMatch(/<text[^>]*fill="#38BDF8"[^>]*>2</);
    });
  });

  it("keeps the external tier of a canvas with nothing folded", () => {
    const src = `system Shop {
  database Db {
    table a {} table b {} table c {} table log {}
    table ext [external] {} table ext2 [external] {}
    log -> a
    ext -> a
    ext2 -> b
    log -> ext
    boundary s { contains a contains b }
    boundary t { contains c }
  }
}`;
    const { nodes } = laidOut([], src);
    expect(nodes.get("ext")!.y).toBe(nodes.get("ext2")!.y);
    expect(nodes.get("log")!.y).toBeLessThan(nodes.get("ext")!.y);
  });

  it("takes a line of a row round the card between its ends, with one group open", () => {
    // `x | y | money (2)` is one row, and `money -> x` runs past `y`.
    const src = `system Shop {
  database Db {
    ${[0, 1, 2, 3].flatMap((g) => [0, 1, 2].map((t) => `table t${g}_${t} {}`)).join(" ")}
    table x {} table y {}
    x -> t3_1
    t3_1 -> x
    t1_1 -> x
    t3_0 -> y
    t3_2 -> t1_2
    ${[0, 1, 2, 3].map((g) => `boundary g${g} { ${[0, 1, 2].map((t) => `contains t${g}_${t}`).join(" ")} }`).join("\n    ")}
  }
}`;
    const folded = [...groupsIn(svgOf(src))].filter((g) => !g.includes("g0"));
    const { nodes, edges } = laidOut(folded, src);
    const inRow = edges.filter((e) => nodes.get(e.from)!.y === nodes.get(e.to)!.y);
    expect(inRow.length).toBeGreaterThan(0);
    for (const edge of edges) {
      const path = [edge.fromPoint, ...(edge.waypoints ?? []), edge.toPoint];
      const others = [...nodes.values()].filter((n) => n.id !== edge.from && n.id !== edge.to);
      expect(countPolylinePenetrations(path, others)).toBe(0);
    }
  });
});

describe("a canvas that is no database", () => {
  it("keeps its folded cards and lines as they were", () => {
    const src = `system Shop {
  service A {} service B {} service C {}
  A -> B "calls"
  A -> C "asks"
  boundary one { contains A }
  boundary two { contains B contains C }
}`;
    const run = (collapsedGroups?: ReadonlySet<string>) => {
      const r = compile(src, {
        diagramType: "system",
        viewPath: ["Shop"],
        groupBy: "boundary",
        collapsedGroups,
        interactive: true,
      });
      if (r.diagramType !== "system") throw new Error("expected the system view");
      return r.svg;
    };
    const svg = run(groupsIn(run()));
    expect(svg).toContain("two (2)");
    expect(svg).not.toContain("data-folded-relations");
    expect(svg).not.toContain("krs-group-stub");
  });

  it("takes a line of a row round the card between its ends too, outside every frame", () => {
    const src = `system Shop {
  ${["a", "b", "c", "x", "y", "z", "w"].map((id) => `service ${id} {}`).join(" ")}
  x -> w
  z -> x
  x -> z
  x -> x
  w -> w
  boundary g { contains a contains b contains c }
}`;
    const file = Parser.parse(src).value;
    const { nodes, edges } = layout(extractView(file.systems, ["Shop"]), {
      groupBy: "boundary",
      scopedBoundaryMembership: file.scopedBoundaryMembership,
    });
    for (const edge of edges) {
      const path = [edge.fromPoint, ...(edge.waypoints ?? []), edge.toPoint];
      const others = [...nodes.values()].filter((n) => n.id !== edge.from && n.id !== edge.to);
      expect(countPolylinePenetrations(path, others)).toBe(0);
    }
  });
});
