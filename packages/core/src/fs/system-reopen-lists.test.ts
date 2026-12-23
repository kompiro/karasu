import { describe, it, expect } from "vitest";
import type { SystemNode } from "../types/ast";
import { ImportResolver } from "./import-resolver";
import { InMemoryFileSystemProvider } from "./in-memory-provider";

// S3 (#3809): a reopened `system`'s tags, annotations, facets and links are the
// union of every declaration's, closer file's first, with no diagnostic.

async function resolveB(files: Record<string, string>, entry = "index.krs") {
  const fs = new InMemoryFileSystemProvider();
  for (const [name, src] of Object.entries(files)) await fs.writeFile(`/p/${name}`, src);
  const result = await new ImportResolver(fs).resolve(`/p/${entry}`);
  const systems = result.krsFile.systems.filter((s) => s.id === "B");
  expect(systems).toHaveLength(1);
  return { b: systems[0] as SystemNode, diagnostics: result.diagnostics };
}

const block = (head: string, body = "", child = "A") =>
  `system B ${head} {\n${body}  service ${child} {}\n}\n`;

describe("a reopened system unions its tags (#3809)", () => {
  it.each<{ name: string; files: Record<string, string>; tags: string[] }>([
    {
      name: "the entry has none: the imported file's tags arrive",
      files: { "index.krs": `import "./x.krs"\n${block("")}`, "x.krs": block("[fromX]", "", "C") },
      tags: ["fromX"],
    },
    {
      name: "a file two levels down and one a single level down: both, closer first",
      files: {
        "index.krs": `import "./y.krs"\nimport "./x.krs"\n`,
        "y.krs": `import "./z.krs"\n${block("")}`,
        "z.krs": block("[fromZ]", "", "D"),
        "x.krs": block("[fromX]", "", "C"),
      },
      tags: ["fromX", "fromZ"],
    },
    {
      name: "both have tags: both, the entry's first",
      files: {
        "index.krs": `import "./x.krs"\n${block("[fromIndex]")}`,
        "x.krs": block("[fromX]", "", "C"),
      },
      tags: ["fromIndex", "fromX"],
    },
    {
      name: "a tag both have is kept once",
      files: {
        "index.krs": `import "./x.krs"\n${block("[a]")}`,
        "x.krs": block("[a, b]", "", "C"),
      },
      tags: ["a", "b"],
    },
    {
      name: "a named import of the whole system",
      files: {
        "index.krs": `import { B } from "./x.krs"\n${block("")}`,
        "x.krs": block("[fromX]", "", "C"),
      },
      tags: ["fromX"],
    },
  ])("$name", async ({ files, tags }) => {
    const { b, diagnostics } = await resolveB(files);
    expect(b.tags).toEqual(tags);
    expect(diagnostics).toEqual([]);
  });

  it("the order does not depend on the order of the imports", async () => {
    const files = (imports: string[]) => ({
      "index.krs": imports.map((f) => `import "./${f}"\n`).join(""),
      "y.krs": `import "./z.krs"\n${block("")}`,
      "z.krs": block("[fromZ]", "", "D"),
      "x.krs": block("[fromX]", "", "C"),
    });
    const yFirst = await resolveB(files(["y.krs", "x.krs"]));
    const xFirst = await resolveB(files(["x.krs", "y.krs"]));
    expect(yFirst.b.tags).toEqual(["fromX", "fromZ"]);
    expect(xFirst.b.tags).toEqual(["fromX", "fromZ"]);
  });

  it("a closer file that repeats a deeper file's entry keeps its own order, in either import order", async () => {
    const files = (imports: string[]) => ({
      "index.krs": imports.map((f) => `import "./${f}"\n`).join(""),
      "y.krs": `import "./z.krs"\n`,
      "z.krs": block(`[t1] @deprecated`, `  link "https://t"\n`, "D"),
      "x.krs": block(
        `[s1, t1] @experimental @deprecated`,
        `  link "https://s"\n  link "https://t"\n`,
        "C",
      ),
    });
    for (const imports of [
      ["y.krs", "x.krs"],
      ["x.krs", "y.krs"],
    ]) {
      const { b } = await resolveB(files(imports));
      expect(b.tags).toEqual(["s1", "t1"]);
      expect(b.annotations).toEqual(["experimental", "deprecated"]);
      expect(b.properties.links.map((l) => l.url)).toEqual(["https://s", "https://t"]);
    }
  });

  it("a file reached through two others puts its entry once, after both", async () => {
    const files = (imports: string[]) => ({
      "index.krs": imports.map((f) => `import "./${f}"\n`).join(""),
      "a.krs": `import "./c.krs"\n${block("[a]", "", "AC")}`,
      "b.krs": `import "./c.krs"\n${block("[b]", "", "BC")}`,
      "c.krs": block("[c]", "", "CC"),
    });
    const aFirst = await resolveB(files(["a.krs", "b.krs"]));
    expect(aFirst.b.tags).toEqual(["a", "b", "c"]);
    expect(aFirst.diagnostics).toEqual([]);
    expect((await resolveB(files(["b.krs", "a.krs"]))).b.tags).toEqual(["b", "a", "c"]);
  });

  it("at equal distance, the file merged first keeps an entry and its parameters", async () => {
    const { b } = await resolveB({
      "index.krs": `import "./a.krs"\nimport "./b.krs"\n`,
      "a.krs": block(`[x, y] @deprecated(until: "A")`, "", "AC"),
      "b.krs": block(`[x] @deprecated(until: "B")`, "", "BC"),
    });
    expect(b.tags).toEqual(["x", "y"]);
    expect(b.annotationParams).toEqual({ deprecated: { until: "A" } });
  });

  it("swapping the entry and its import swaps the order", async () => {
    const tags = async (entry: "a" | "b") => {
      const other = entry === "a" ? "b" : "a";
      const { b } = await resolveB(
        {
          [`${entry}.krs`]: `import "./${other}.krs"\n${block(`[${entry}]`, "", `${entry}C`)}`,
          [`${other}.krs`]: block(`[${other}]`, "", `${other}C`),
        },
        `${entry}.krs`,
      );
      return b.tags;
    };
    expect(await tags("a")).toEqual(["a", "b"]);
    expect(await tags("b")).toEqual(["b", "a"]);
  });
});

describe("a reopened system unions its annotations, facets and links (#3809)", () => {
  it("annotations: both, the entry's first, and no diagnostic", async () => {
    const { b, diagnostics } = await resolveB({
      "index.krs": `import "./x.krs"\n${block("@experimental")}`,
      "x.krs": block("@deprecated", "", "C"),
    });
    expect(b.annotations).toEqual(["experimental", "deprecated"]);
    expect(diagnostics).toEqual([]);
  });

  it("an annotation's parameters come from the closest declaration that gives them", async () => {
    const far = { "x.krs": block(`@deprecated(until: "2027-Q1")`, "", "C") };
    const unset = await resolveB({
      "index.krs": `import "./x.krs"\n${block("@deprecated")}`,
      ...far,
    });
    expect(unset.b.annotations).toEqual(["deprecated"]);
    expect(unset.b.annotationParams).toEqual({ deprecated: { until: "2027-Q1" } });

    const set = await resolveB({
      "index.krs": `import "./x.krs"\n${block(`@deprecated(until: "2026-Q4")`)}`,
      ...far,
    });
    expect(set.b.annotationParams).toEqual({ deprecated: { until: "2026-Q4" } });
  });

  it("an annotation's parameters from a closer file win over ones merged before it", async () => {
    const { b } = await resolveB({
      "index.krs": `import "./m.krs"\nimport "./n.krs"\n`,
      "m.krs": `import "./z.krs"\n${block("@deprecated", "", "M")}`,
      "z.krs": block(`@deprecated(until: "Z")`, "", "Z"),
      "n.krs": block(`@deprecated(until: "N")`, "", "N"),
    });
    expect(b.annotationParams).toEqual({ deprecated: { until: "N" } });
  });

  it("facets: both, the entry's first", async () => {
    const { b, diagnostics } = await resolveB({
      "index.krs": `import "./x.krs"\nfacet F2 {}\n${block("", "  facets F2\n")}`,
      "x.krs": `facet F1 {}\n${block("", "  facets F1, F2\n", "C")}`,
    });
    expect(b.facets).toEqual(["F2", "F1"]);
    expect(diagnostics).toEqual([]);
  });

  it("links: both, the entry's first, and one with the same URL and label is kept once", async () => {
    const { b, diagnostics } = await resolveB({
      "index.krs": `import "./x.krs"\n${block("", `  link "https://a.example" "A"\n`)}`,
      "x.krs": block(
        "",
        `  link "https://x.example" "X"\n  link "https://a.example" "A"\n  link "https://a.example" "Other"\n`,
        "C",
      ),
    });
    expect(b.properties.links.map((l) => [l.url, l.label, l.loc.file])).toEqual([
      ["https://a.example", "A", "/p/index.krs"],
      ["https://x.example", "X", "/p/x.krs"],
      ["https://a.example", "Other", "/p/x.krs"],
    ]);
    expect(diagnostics).toEqual([]);
  });
});

describe("a path import into a system already held unions its lists too (#3720)", () => {
  const files = (imports: string[]) => ({
    "index.krs": imports.join(""),
    "y.krs": `facet F1 {}\n${block(`[fromY] @experimental`, `  facets F1\n  link "https://y.example" "Y"\n`, "YSvc")}`,
    "x.krs": `facet F2 {}\n${block(`[fromX] @deprecated(until: "X")`, `  facets F2\n  link "https://x.example" "X"\n`, "XSvc")}`,
  });
  const lists = ({ tags, annotations, annotationParams, facets, properties }: SystemNode) => ({
    tags,
    annotations,
    annotationParams,
    facets,
    links: properties.links.map((l) => l.url),
  });
  const y = `import "./y.krs"\n`;

  it.each([
    {
      name: "after a whole-file import",
      imports: [y, `import { B.XSvc } from "./x.krs"\n`],
      whole: [y, `import "./x.krs"\n`],
    },
    {
      name: "before a whole-file import",
      imports: [`import { B.XSvc } from "./x.krs"\n`, y],
      whole: [`import "./x.krs"\n`, y],
    },
  ])("$name: the same union as two whole-file imports", async ({ imports, whole }) => {
    const expected = await resolveB(files(whole));
    const actual = await resolveB(files(imports));
    expect(lists(actual.b)).toEqual(lists(expected.b));
    expect(new Set(actual.b.tags)).toEqual(new Set(["fromY", "fromX"]));
    expect(new Set(actual.b.annotations)).toEqual(new Set(["experimental", "deprecated"]));
    expect(actual.b.annotationParams).toEqual({ deprecated: { until: "X" } });
    expect(new Set(actual.b.facets)).toEqual(new Set(["F1", "F2"]));
    expect(actual.b.children.map((c) => c.id).sort()).toEqual(["XSvc", "YSvc"]);
    expect(actual.diagnostics).toEqual([]);
  });
});

describe("a reopened organization unions its links (#3809, S4)", () => {
  it("both, the entry's first", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(
      "/p/index.krs",
      `import "./x.krs"\norganization O {\n  link "https://a.example" "A"\n  team A { label "A" }\n}\n`,
    );
    await fs.writeFile(
      "/p/x.krs",
      `organization O {\n  link "https://x.example" "X"\n  team C { label "C" }\n}\n`,
    );
    const result = await new ImportResolver(fs).resolve("/p/index.krs");
    const [org] = result.krsFile.organizations;
    expect(org.properties.links.map((l) => l.url)).toEqual([
      "https://a.example",
      "https://x.example",
    ]);
    expect(org.teams.map((t) => t.id)).toEqual(["A", "C"]);
    expect(result.diagnostics).toEqual([]);
  });

  it("a link both have is kept once, and one from two levels down comes last", async () => {
    const fs = new InMemoryFileSystemProvider();
    const org = (links: string[], team: string) =>
      `organization O {\n${links.map((l) => `  link "${l}" "L"\n`).join("")}  team ${team} { label "${team}" }\n}\n`;
    await fs.writeFile("/p/index.krs", `import "./y.krs"\n${org(["https://a"], "A")}`);
    await fs.writeFile("/p/y.krs", `import "./z.krs"\n${org(["https://y", "https://a"], "Y")}`);
    await fs.writeFile("/p/z.krs", org(["https://z", "https://y"], "Z"));
    const result = await new ImportResolver(fs).resolve("/p/index.krs");
    expect(result.krsFile.organizations[0].properties.links.map((l) => l.url)).toEqual([
      "https://a",
      "https://y",
      "https://z",
    ]);
    expect(result.diagnostics).toEqual([]);
  });

  it("a link one level down comes before one carried up from two levels down, in either import order", async () => {
    for (const imports of [
      ["y.krs", "x.krs"],
      ["x.krs", "y.krs"],
    ]) {
      const fs = new InMemoryFileSystemProvider();
      const org = (link: string, team: string) =>
        `organization O {\n  link "${link}" "L"\n  team ${team} { label "${team}" }\n}\n`;
      await fs.writeFile("/p/index.krs", imports.map((f) => `import "./${f}"\n`).join(""));
      await fs.writeFile("/p/y.krs", `import "./z.krs"\n`);
      await fs.writeFile("/p/z.krs", org("https://z", "Z"));
      await fs.writeFile("/p/x.krs", org("https://x", "X"));
      const result = await new ImportResolver(fs).resolve("/p/index.krs");
      expect(result.krsFile.organizations[0].properties.links.map((l) => l.url)).toEqual([
        "https://x",
        "https://z",
      ]);
    }
  });
});
