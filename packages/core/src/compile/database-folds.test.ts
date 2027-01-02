import { describe, it, expect } from "vitest";
import {
  buildAllViewsSvg,
  buildDrillDownSvg,
  compile,
  compileSystemDiff,
  InMemoryFileSystemProvider,
  type CategoryId,
  type DatabaseFoldOptions,
  type SystemCompileResult,
} from "../index.js";

// How a `database` canvas opens (#4540).

interface ModelShape {
  lines: number;
  boundaries?: number;
  domains?: number;
  /** More of the database block. */
  extra?: string;
  /** More of the system block. */
  system?: string;
}

const TABLES = Array.from({ length: 12 }, (_, i) => `t${i}`);

/** Twelve tables dealt out to the groups of each axis, and `lines` lines between them. */
function model({ lines, boundaries = 0, domains = 0, extra = "", system = "" }: ModelShape) {
  const pairs = TABLES.flatMap((from) =>
    TABLES.filter((to) => to !== from).map((to) => [from, to]),
  );
  const dealtTo = (count: number, i: number) => TABLES.filter((_, t) => t % count === i);
  const block = (count: number, name: string, body: (tables: string[]) => string) =>
    Array.from({ length: count }, (_, i) => `${name}${i} {\n${body(dealtTo(count, i))}\n}`).join(
      "\n",
    );
  return `
system Shop {
  database Db {
    ${TABLES.map((t) => `table ${t} {}`).join("\n")}
    ${pairs
      .slice(0, lines)
      .map(([from, to]) => `${from} -> ${to}`)
      .join("\n")}
    ${block(boundaries, "boundary b", (ts) => ts.map((t) => `contains ${t}`).join("\n"))}
    ${extra}
  }
  service App {
    ${block(domains, "domain D", (ts) => ts.map((t) => `entity E${t} { table Db.${t} }`).join("\n"))}
  }
  App -> Db
  ${system}
}
`;
}

function open(
  src: string,
  databaseFolds: DatabaseFoldOptions | undefined = {},
  groupBy?: "team" | "boundary",
  collapsedCategories: readonly CategoryId[] = [],
): SystemCompileResult {
  const result = compile(src, {
    diagramType: "system",
    viewPath: ["Shop", "Db"],
    groupBy,
    databaseFolds,
    collapsedCategories: new Set(collapsedCategories),
    interactive: true,
  });
  if (result.diagramType !== "system") throw new Error("expected the system view");
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return result;
}

const viewOf = (result: SystemCompileResult) => result.databaseView!;
const cardsIn = (svg: string) =>
  new Set([...svg.matchAll(/data-node-id="(t\d+)"/g)].map((match) => match[1]));
const short = (ids: readonly string[]) => ids.map((id) => id.match(/[bD]\d+/)![0]).sort();

describe("how a database canvas opens (#4540)", () => {
  it("opens with every table at 60 lines, and folded at 61", () => {
    const at60 = open(model({ lines: 60, boundaries: 4 }));
    expect(viewOf(at60)).toMatchObject({ foldedGroups: [] });
    expect(viewOf(at60).groupBy).toBeUndefined();
    expect(cardsIn(at60.svg).size).toBe(12);

    const at61 = open(model({ lines: 61, boundaries: 4 }));
    expect(viewOf(at61).groupBy).toBe("boundary");
    expect(short(viewOf(at61).foldedGroups)).toEqual(["b0", "b1", "b2", "b3"]);
    expect(cardsIn(at61.svg).size).toBe(0);
  });

  it.each([
    { boundaries: 4, domains: 3, axis: "boundary" },
    { boundaries: 3, domains: 3, axis: "domain" },
    { boundaries: 0, domains: 2, axis: "domain" },
    { boundaries: 3, domains: 1, axis: "boundary" },
    { boundaries: 2, domains: 0, axis: "boundary" },
    { boundaries: 1, domains: 1, axis: undefined },
    { boundaries: 0, domains: 0, axis: undefined },
  ])("folds by $axis with $boundaries boundaries and $domains domains", ({ axis, ...shape }) => {
    const result = open(model({ lines: 80, ...shape }));
    expect(viewOf(result).groupBy).toBe(axis);
    expect(cardsIn(result.svg).size).toBe(axis ? 0 : 12);
  });

  it("draws every table when it is not asked to fold, as the CLI does", () => {
    const src = model({ lines: 80, boundaries: 4 });
    const result = compile(src, { diagramType: "system", viewPath: ["Shop", "Db"] });
    expect(cardsIn(result.svg).size).toBe(12);
    expect(result).not.toHaveProperty("databaseView");
  });

  it("says nothing of a canvas that is not a database", () => {
    const result = compile(model({ lines: 80, boundaries: 4 }), {
      diagramType: "system",
      viewPath: ["Shop"],
      databaseFolds: {},
    });
    expect(result).not.toHaveProperty("databaseView");
  });

  it("keeps a table of two domains as a card, and names a folded domain by its label", () => {
    const src = model({
      lines: 80,
      domains: 2,
      system: `service Web { domain Bill { label "Billing" entity X { table Db.t0 } } }`,
    });
    const result = open(src);
    expect([...cardsIn(result.svg)]).toEqual(["t0"]);
    expect(viewOf(result).groupsOf.has("t0")).toBe(false);

    const labelled = open(src.replace("domain D1 {", 'domain D1 {\nlabel "Orders"'));
    expect(labelled.svg).toContain("Orders (6)");
  });
});

describe("what counts as a group (#4540)", () => {
  it("leaves out a boundary that has no frame, so that folding the other hides its table", () => {
    const src = `system Shop { database Db {
      table t0 {} table t1 {}
      boundary Core { contains t0 }
      boundary Pii { contains t0 }
    } }`;
    const byBoundary = open(src, { reader: { groupBy: "boundary" } });
    const [core, ...others] = viewOf(byBoundary).groupsOf.get("t0")!;
    expect(others).toEqual([]);
    const folded = open(src, {
      reader: { groupBy: "boundary", groups: new Map([[core, true]]) },
    });
    expect([...cardsIn(folded.svg)]).toEqual(["t1"]);
  });

  const sharing = (domains: number) =>
    model({
      lines: 80,
      domains,
      extra: [
        "boundary a { contains t0 contains t1 }",
        "boundary b { contains t2 }",
        "boundary c { contains t0 }",
        "boundary d { contains t0 }",
      ].join("\n"),
    });

  it("counts a boundary that holds a table, with a frame or without one", () => {
    const view = viewOf(open(sharing(3)));
    expect(view.groupBy).toBe("boundary");
    expect(view.foldedGroups.length).toBeLessThan(4);
  });

  it("folds by domain where four boundaries make one frame", () => {
    const src = sharing(3).replace("contains t2", "contains t0").replace("contains t1", "");
    expect(viewOf(open(src)).groupBy).toBe("domain");
  });

  it("keeps both boundaries of a table where each has a frame", () => {
    const src = `system Shop { database Db {
      table t0 {} table t1 {} table t2 {}
      boundary Core { contains t0 contains t1 }
      boundary Pii { contains t0 contains t2 }
    } }`;
    const { groupsOf } = viewOf(open(src, { reader: { groupBy: "boundary" } }));
    expect(groupsOf.get("t0")).toHaveLength(2);
  });

  it("takes a domain written in two blocks of its system for one", () => {
    const part = (entities: string) => `service App { domain D { ${entities} } }`;
    const src = `
      system Shop { database Db { table t0 {} table t1 {} } ${part("entity A { table Db.t0 }")} }
      system Shop { ${part("entity B { table Db.t0 } entity C { table Db.t1 }")} }`;
    const { svg } = open(src, { reader: { groupBy: "domain", foldsAll: true } });
    expect([...cardsIn(svg)]).toEqual([]);
    expect(svg).toContain("D (2)");
  });
});

describe("what the reader and the first draw add up to (#4540)", () => {
  const dense = model({ lines: 80, boundaries: 4, domains: 3 });

  it("opens one group and leaves the others folded", () => {
    const first = viewOf(open(dense));
    const [group] = first.foldedGroups;
    const result = open(dense, {
      opening: first.opening,
      reader: { groups: new Map([[group, false]]) },
    });
    expect(viewOf(result).foldedGroups).toHaveLength(3);
    expect(cardsIn(result.svg).size).toBe(3);
  });

  it("folds the groups of the axis the reader takes instead", () => {
    const { opening } = viewOf(open(dense));
    const byDomain = open(dense, { opening, reader: { groupBy: "domain" } });
    expect(short(viewOf(byDomain).foldedGroups)).toEqual(["D0", "D1", "D2"]);
    const none = open(dense, { opening, reader: { groupBy: "none" } });
    expect(cardsIn(none.svg).size).toBe(12);
    expect(viewOf(none).groupBy).toBeUndefined();
  });

  it("frames the domains in the order the model has them, not that of the tables", () => {
    const src = `system Shop {
      database Db { table t0 {} table t1 {} }
      service App {
        domain D1 { entity E1 { table Db.t1 } }
        domain D0 { entity E0 { table Db.t0 } }
      }
    }`;
    const { svg } = open(src, { reader: { groupBy: "domain" } });
    const frames = [...svg.matchAll(/data-collapse-group="([^"]+)"/g)].map((match) => match[1]);
    expect(short([...new Set(frames)])).toHaveLength(2);
    const top = (id: string) =>
      Number(svg.match(new RegExp(`data-node-id="${id}"[^>]*>\\s*<rect[^>]* y="([\\d.]+)"`))![1]);
    expect(top("t1")).toBeLessThan(top("t0"));
  });

  it("folds the tables of a team, where the reader takes that axis", () => {
    const owned = `${model({ lines: 20 })}organization Org { team Ops { owns Shop.Db.t1 } }`;
    const result = open(owned, { reader: { groupBy: "team", foldsAll: true } });
    expect(cardsIn(result.svg)).not.toContain("t1");
    expect(cardsIn(result.svg).size).toBe(11);
  });

  it("keeps the first decision while an edit goes across the limit", () => {
    const few = model({ lines: 60, boundaries: 4 });
    const many = model({ lines: 61, boundaries: 4 });
    const openedFew = viewOf(open(few)).opening;
    const openedMany = viewOf(open(many)).opening;
    expect(viewOf(open(many, { opening: openedFew })).foldedGroups).toEqual([]);
    expect(viewOf(open(few, { opening: openedMany })).foldedGroups).toHaveLength(4);
  });

  it("folds a group that an edit adds to a canvas that opened folded", () => {
    const { opening } = viewOf(open(dense));
    const added = model({
      lines: 80,
      boundaries: 4,
      extra: "table late {}\nboundary b9 {\ncontains late\n}",
    });
    expect(short(viewOf(open(added, { opening })).foldedGroups)).toContain("b9");
  });

  it("does not take the axis of the other levels when it opens folded", () => {
    expect(viewOf(open(dense, {}, "team")).groupBy).toBe("boundary");
  });

  it("frames the axis of the other levels, folding nothing, at 60 lines", () => {
    const few = model({ lines: 60, boundaries: 4 });
    const result = open(few, {}, "boundary");
    expect(viewOf(result)).toMatchObject({ groupBy: "boundary", foldedGroups: [] });
    expect(result.svg).toBe(drawnWithout(few));
  });

  /** As the canvas is drawn without the option. */
  function drawnWithout(src: string): string {
    return compile(src, {
      diagramType: "system",
      viewPath: ["Shop", "Db"],
      groupBy: "boundary",
      interactive: true,
    }).svg;
  }
});

describe("the picture with nothing folded (#4540)", () => {
  const src = model({
    lines: 80,
    boundaries: 4,
    extra: `table outside [external] {}
      t0 -> outside
      boundary far { ${TABLES.filter((_, t) => t % 3 === 0)
        .map((t) => `contains ${t}`)
        .join("\n")} }`,
  });

  it("is what “Expand all” draws, and adds no finding to the screen", () => {
    const first = open(src, {}, undefined, ["external"]);
    expect(first.svg).not.toContain('data-node-id="outside"');
    const before = [...first.diagnostics];
    const unfolded = viewOf(first).renderUnfolded();
    expect(unfolded).toContain('data-node-id="outside"');
    expect(cardsIn(unfolded).size).toBe(12);
    expect(first.diagnostics).toEqual(before);
    const expanded = open(src, { opening: viewOf(first).opening, reader: { foldsAll: false } });
    expect(unfolded).toBe(expanded.svg);
    // The model has a finding that only a picture with the groups open can make.
    expect(expanded.diagnostics.length).toBeGreaterThan(before.length);
  });
});

describe("what does not fold a dense database (#4540)", () => {
  const src = model({ lines: 61, boundaries: 4 });

  it("writes every table to the files of several views", () => {
    const files = [buildDrillDownSvg(src), buildAllViewsSvg(src)];
    for (const file of files) {
      const svg = typeof file === "string" ? file : file.svg;
      expect(cardsIn(svg).size).toBe(12);
      expect(svg).not.toContain("krs-group-stub");
    }
  });
});

describe("a database canvas in a compare (#4540)", () => {
  async function diff(before: string, after: string, databaseFolds: DatabaseFoldOptions = {}) {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("before.krs", before);
    await fs.writeFile("after.krs", after);
    const result = await compileSystemDiff({
      beforeEntryPath: "before.krs",
      afterEntryPath: "after.krs",
      fs,
      viewPath: ["Shop", "Db"],
      databaseFolds,
      interactive: true,
    });
    return { ...result, view: result.databaseView! };
  }
  const base = model({ lines: 80, boundaries: 4 });

  it("folds all the groups when nothing changed", async () => {
    const { view } = await diff(base, base);
    expect(view.foldedGroups).toHaveLength(4);
  });

  it("opens the group of a changed table", async () => {
    const after = base.replace("table t1 {}", 'table t1 { label "Renamed" }');
    const { view, svg } = await diff(base, after);
    expect(short(view.foldedGroups)).toEqual(["b0", "b2", "b3"]);
    expect(cardsIn(svg)).toContain("t1");
  });

  it("opens the group that a removed table was in", async () => {
    const after = base
      .replace("table t11 {}", "")
      .replace("contains t11", "")
      .replaceAll(/^ *t\d+ -> t11$/gm, "");
    const { view } = await diff(base, after);
    expect(short(view.foldedGroups)).toEqual(["b0", "b1", "b2"]);
  });

  it("opens the team of a changed table, where the reader takes that axis", async () => {
    const teams = "organization Org { team A { owns Shop.Db.t1 } team B { owns Shop.Db.t2 } }";
    const after = base.replace("table t1 {}", 'table t1 { label "Renamed" }');
    const reader = { groupBy: "team" } as const;
    const { view, svg } = await diff(base + teams, after + teams, { reader });
    expect(view.foldedGroups).toHaveLength(1);
    expect(cardsIn(svg)).toContain("t1");
    expect(cardsIn(svg)).not.toContain("t2");
  });

  it("opens a group with a changed relation inside it, and lets the reader fold it", async () => {
    // t0, t4 and t8 are in b0.
    const after = base.replace("t0 -> t4\n", "");
    const { view } = await diff(base, after);
    expect(short(view.foldedGroups)).toEqual(["b1", "b2", "b3"]);

    const b0 = [...view.groupsOf.get("t0")!][0];
    const closed = await diff(base, after, {
      opening: view.opening,
      reader: { groups: new Map([[b0, true]]) },
    });
    expect(closed.view.foldedGroups).toHaveLength(4);
    expect(closed.view.renderUnfolded()).toContain('data-diff-state="removed"');
  });

  it("keeps the groups folded around a changed relation between two of them", async () => {
    const { view } = await diff(base, base.replace("t0 -> t1\n", ""));
    expect(view.foldedGroups).toHaveLength(4);
  });

  it("opens the domain of a table that only the model before had in one", async () => {
    const domains = model({ lines: 80, domains: 3 });
    const after = domains
      .replace("table t11 {}", "")
      .replace("entity Et11 { table Db.t11 }", "")
      .replaceAll(/^ *t\d+ -> t11$/gm, "");
    const { view } = await diff(domains, after);
    expect(view.groupBy).toBe("domain");
    expect(short(view.foldedGroups)).toEqual(["D0", "D1"]);
  });
});
