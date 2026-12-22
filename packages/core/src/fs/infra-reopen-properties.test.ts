import { describe, it, expect } from "vitest";
import type { KrsNode } from "../types/ast";
import { ImportResolver } from "./import-resolver";
import { InMemoryFileSystemProvider } from "./in-memory-provider";

// S4.5 (#4234): what the declarations of a reopened `database` / `queue` /
// `storage` say of it is put together by their distance from the entry, as S3
// does for a `system`, and a conflict is not reported.

type Files = Record<string, string>;

async function resolve(files: Files) {
  const fs = new InMemoryFileSystemProvider();
  for (const [name, source] of Object.entries(files)) await fs.writeFile(`/p/${name}`, source);
  const resolver = new ImportResolver(fs);
  const { krsFile, diagnostics } = await resolver.resolve("/p/index.krs");
  const all: KrsNode[] = [...krsFile.databases, ...krsFile.systems.flatMap((s) => s.children)];
  const found = all.filter((n) => n.id === "D");
  expect(found).toHaveLength(1);
  const [d] = found;
  const says = {
    label: d.label,
    description: d.properties.description,
    tags: d.tags,
    annotations: d.annotations,
    links: d.properties.links.map((l) => l.url),
  };
  return { d, says, codes: diagnostics.map((x) => x.code), cache: resolver["resolvedCache"] };
}

const PLACES = [
  ["top-level", (body: string) => body],
  ["in a system", (body: string) => `system S {\n${body}}\n`],
] as const;

const imports = (...names: string[]) => names.map((n) => `import "./${n}.krs"\n`).join("");
const labeled = (label: string, head = "") => `database D ${head} {\n  label "${label}"\n}\n`;

describe.each(PLACES)("a reopened database, %s (#4234)", (_n, wrap) => {
  it("an entry that declares it empty takes everything the imported file says", async () => {
    const { says, codes } = await resolve({
      "index.krs": `${imports("x")}${wrap("database D {}\n")}`,
      "x.krs": wrap(
        `database D [external] @deprecated {\n  label "X"\n  description "X desc"\n  link "https://x"\n}\n`,
      ),
    });
    expect(says).toEqual({
      label: "X",
      description: "X desc",
      tags: ["external"],
      annotations: ["deprecated"],
      links: ["https://x"],
    });
    expect(codes).toEqual(["infra-redeclared-across-files"]);
  });

  it.each([[["y", "x"]], [["x", "y"]]])(
    "a file one level down beats one two levels down, imports %j",
    async (order) => {
      const { says, codes } = await resolve({
        "index.krs": imports(...order),
        "y.krs": imports("z"),
        "z.krs": wrap(labeled("Z", "[external]")),
        "x.krs": wrap(labeled("X", "[index]")),
      });
      expect(says).toMatchObject({ label: "X", tags: ["index", "external"] });
      expect(codes).toEqual(["infra-redeclared-across-files"]);
    },
  );

  it("at equal distance the earlier import wins, and both files' tags stay", async () => {
    const files = {
      "a.krs": wrap(labeled("A", "[a]")),
      "b.krs": wrap(labeled("B", "[b]")),
    };
    const aFirst = await resolve({ "index.krs": imports("a", "b"), ...files });
    expect(aFirst.says).toMatchObject({ label: "A", tags: ["a", "b"] });
    const bFirst = await resolve({ "index.krs": imports("b", "a"), ...files });
    expect(bFirst.says).toMatchObject({ label: "B", tags: ["b", "a"] });
  });

  it("facets are ordered by distance too", async () => {
    const block = (facet: string) =>
      wrap(`database D {\n  facets ${facet}\n}\n`) + `facet ${facet} {}\n`;
    const { d } = await resolve({
      "index.krs": imports("y", "x"),
      "y.krs": imports("z"),
      "z.krs": block("far"),
      "x.krs": block("near"),
    });
    expect(d.facets).toEqual(["near", "far"]);
  });

  it("an annotation's parameters come from the closest declaration that gives them", async () => {
    const { d } = await resolve({
      "index.krs": `${imports("y", "x")}${wrap("database D @deprecated {}\n")}`,
      "y.krs": imports("z"),
      "z.krs": wrap(`database D @deprecated(until: "Z") {}\n`),
      "x.krs": wrap(`database D @deprecated(until: "X") {}\n`),
    });
    expect(d.annotations).toEqual(["deprecated"]);
    expect(d.annotationParams).toEqual({ deprecated: { until: "X" } });
  });

  it("a path import into it brings what its declaration says, in either order", async () => {
    const path = wrap("") === "" ? "D.t" : "S.D.t";
    const lines = [imports("y"), `import { ${path} } from "./x.krs"\n`];
    for (const order of [lines, [...lines].reverse()]) {
      const { d, says, codes } = await resolve({
        "index.krs": order.join(""),
        "y.krs": imports("z"),
        "z.krs": wrap(labeled("Z", "[external]")),
        "x.krs": wrap(`database D [index] {\n  label "X"\n  table t\n}\n`),
      });
      expect(says).toMatchObject({ label: "X", tags: ["index", "external"] });
      expect(d.children.map((c) => c.id)).toEqual(["t"]);
      expect(codes).toEqual(["infra-redeclared-across-files"]);
    }
  });

  it("leaves the imported files' own blocks as they were (TPL-3847)", async () => {
    const path = wrap("") === "" ? "D.t" : "S.D.t";
    const { says, cache } = await resolve({
      "index.krs": `import { ${path} } from "./x.krs"\n${imports("y", "x")}`,
      "x.krs": wrap(`database D [x] {\n  link "https://x"\n  table t\n}\n`),
      "y.krs": wrap(`database D [y] @deprecated {\n  label "Y"\n  link "https://y"\n}\n`),
    });
    expect(says).toMatchObject({ label: "Y", tags: ["x", "y"], links: ["https://x", "https://y"] });
    const x = cache.get("/p/x.krs");
    const own = x?.databases[0] ?? x?.systems[0].children[0];
    expect(own).toMatchObject({ label: undefined, tags: ["x"], annotations: [] });
    expect(own?.properties.links.map((l) => l.url)).toEqual(["https://x"]);
  });
});

// A bare-id import that found no `system` to go to is reported unless what it
// names arrived otherwise, all of it (#4047).
it.each([
  ["a tag", "[t]", "", true],
  ["a label", "", `label "X"`, true],
  ["a label a closer file has too", "", `label "Entry"`, false],
])("a bare-id import whose %s is not in the model", async (_n, head, body, reported) => {
  const { codes } = await resolve({
    "index.krs": `import { D } from "./x.krs"\n${imports("y")}`,
    "x.krs": `system S {\n  database D ${head} {\n    ${body}\n  }\n}\n`,
    "y.krs": `system S {\n  database D {\n    ${reported ? "" : `label "Entry"`}\n  }\n}\n`,
  });
  expect(codes.includes("import-target-not-placed")).toBe(reported);
});

it.each([
  ["closer", "", `import "./z.krs"\n`, true],
  ["as close", `system S {\n  database D @deprecated(until: "Y") {}\n}\n`, "", false],
])("a bare-id import whose annotation parameters are %s", async (_n, own, below, reported) => {
  const { codes } = await resolve({
    "index.krs": `import { D } from "./x.krs"\n${imports("y")}`,
    "x.krs": `system S {\n  database D @deprecated(until: "X") {}\n}\n`,
    "y.krs": below + own,
    "z.krs": `system S {\n  database D @deprecated(until: "Z") {}\n}\n`,
  });
  expect(codes.includes("import-target-not-placed")).toBe(reported);
});
