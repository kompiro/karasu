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
  const codes = diagnostics.map((x) => x.code);
  return { d, says, codes, diagnostics, cache: resolver["resolvedCache"] };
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
    expect(own).toMatchObject({ tags: ["x"], annotations: [] });
    expect(own?.label).toBeUndefined();
    expect(own?.properties.links.map((l) => l.url)).toEqual(["https://x"]);
  });
});

/**
 * `mid.krs` keeps a client over `x.krs`'s database, and the entry a database
 * from elsewhere over that client. Whether `x.krs`'s is reported as left out:
 * not where the model has all it says. `model.krs` is as deep as `mid.krs`.
 */
async function reportsLeftOut(files: Files): Promise<boolean> {
  const { diagnostics } = await resolve({
    "index.krs": imports("model", "mid"),
    "mid.krs": imports("client", "x"),
    "client.krs": "system S {\n  client D {}\n}\n",
    ...files,
  });
  const errors = diagnostics.filter((d) => d.code === "duplicate-node-in-system");
  const at = errors.map((d) => d.loc?.file);
  expect(at).toContain("/p/client.krs");
  return at.includes("/p/x.krs");
}

// `x.krs` is two levels down. What the model has comes from `y.krs`, as deep, or
// from `z.krs` one level deeper.
describe("a database left out for another kind (#4183, #4234)", () => {
  const block = (head: string, body = "") => `system S {\n  database D ${head} {\n${body}  }\n}\n`;
  const label = (v: string) => `    label "${v}"\n`;
  const description = (v: string) => `    description "${v}"\n`;
  const link = `    link "https://x"\n`;
  const until = (v: string) => `@deprecated(until: "${v}")`;

  it.each<{ name: string; x: string; y?: string; z?: string; reported: boolean }>([
    { name: "a missing tag", x: block("[t]"), y: block(""), reported: true },
    { name: "a missing annotation", x: block("@deprecated"), y: block(""), reported: true },
    { name: "a missing link", x: block("", link), y: block(""), reported: true },
    { name: "a link that is there", x: block("", link), y: block("", link), reported: false },
    { name: "a missing label", x: block("", label("X")), y: block(""), reported: true },
    {
      name: "a label as close",
      x: block("", label("X")),
      y: block("", label("Y")),
      reported: false,
    },
    { name: "a closer label", x: block("", label("X")), z: block("", label("Z")), reported: true },
    { name: "the same label", x: block("", label("X")), z: block("", label("X")), reported: false },
    { name: "a missing description", x: block("", description("X")), y: block(""), reported: true },
    {
      name: "a closer description",
      x: block("", description("X")),
      z: block("", description("Z")),
      reported: true,
    },
    { name: "missing parameters", x: block(until("X")), y: block("@deprecated"), reported: true },
    { name: "parameters as close", x: block(until("X")), y: block(until("Y")), reported: false },
    { name: "closer parameters", x: block(until("X")), z: block(until("Z")), reported: true },
    { name: "the same parameters", x: block(until("X")), z: block(until("X")), reported: false },
    {
      name: "parameters closer than the ones a close block was filled in with",
      x: block(until("X")),
      y: block("@deprecated"),
      z: block(until("Z")),
      reported: true,
    },
  ])("$name: reported $reported", async ({ x, y = "", z, reported }) => {
    const leftOut = await reportsLeftOut({
      "model.krs": imports("y"),
      "x.krs": x,
      "y.krs": (z ? imports("z") : "") + y,
      ...(z ? { "z.krs": z } : {}),
    });
    expect(leftOut).toBe(reported);
  });

  // Only the parameters the declaration ends up with count, not the ones it has
  // from a deeper file: `x.krs` says X over `w.krs`'s W, and the model has X.
  it("whose own deeper parameters differ from the model's is not reported", async () => {
    const leftOut = await reportsLeftOut({
      "x.krs": imports("w") + block(until("X")),
      "w.krs": block(until("W")),
      "model.krs": imports("y"),
      "y.krs": imports("z"),
      "z.krs": imports("far"),
      "far.krs": block(until("X")),
    });
    expect(leftOut).toBe(false);
  });
});

// It is merged after the file's other imports (S7), so at equal distance it gives
// way to theirs, and what it says is there whichever line is first.
describe.each([
  ["first", (bare: string, other: string) => bare + other],
  ["last", (bare: string, other: string) => other + bare],
])("a bare-id import of a database, its line %s (#4047)", (_n, lines) => {
  const says = (v: string) =>
    `system S {\n  database D [${v}] {\n    label "${v}"\n    description "${v}"\n  }\n}\n`;
  const bare = `import { D } from "./x.krs"\n`;

  it.each([
    ["the whole file", `import "./y.krs"\n`],
    ["{ S }", `import { S } from "./y.krs"\n`],
    ["{ S.D }", `import { S.D } from "./y.krs"\n`],
  ])("gives way to %s at equal distance", async (_form, other) => {
    const { says: has, codes } = await resolve({
      "index.krs": lines(bare, other),
      "x.krs": says("x"),
      "y.krs": says("y"),
    });
    expect(has).toMatchObject({ label: "y", description: "y", tags: ["y", "x"] });
    expect(codes).toEqual(["infra-redeclared-across-files"]);
  });

  it("wins over a deeper file", async () => {
    const { says: has } = await resolve({
      "index.krs": lines(bare, imports("y")),
      "x.krs": says("x"),
      "y.krs": imports("z"),
      "z.krs": says("z"),
    });
    expect(has).toMatchObject({ label: "x", description: "x", tags: ["x", "z"] });
  });
});

// A path through a child tagged `[external]` names a node of that system, so the
// edge comes with the child it can also name (#3655). The tag is `far.krs`'s, two
// levels down, and the lists are put together for the entry only.
it.each([
  ["", 1],
  ["[external]", 0],
])("a bare-id import reads the tags of every declaration, %j", async (tag, edges) => {
  const { d, cache } = await resolve({
    "index.krs": `import { D } from "./x.krs"\nsystem S {\n  service Own {}\n}\n`,
    "x.krs": `${imports("far")}system S {\n  service A {}\n  database D {}\n  A -> D.none\n}\n`,
    "far.krs": `system S {\n  database D ${tag} {}\n}\n`,
  });
  expect(d.tags).toEqual(tag ? ["external"] : []);
  expect(cache.get("/p/index.krs")?.systems[0].edges).toHaveLength(edges);
});

// The lists are put together for the entry's model, in blocks of its own: `x.krs`
// had reopened them too, and the entry took them over as they are (TPL-3847).
it("putting the lists together leaves an imported file's own reopened blocks alone", async () => {
  const file = (v: string) =>
    `system S [${v}] {\n  database D [${v}] {}\n}\nqueue Q [${v}] {}\n` +
    `organization O {\n  link "https://${v}"\n  team ${v} {}\n}\n`;
  const { d, cache } = await resolve({
    "index.krs": imports("x"),
    "x.krs": imports("y") + file("x"),
    "y.krs": file("y"),
  });
  const lists = (path: string) => {
    const { systems, queues, organizations } = cache.get(path)!;
    const links = organizations[0].properties.links.map((l) => l.url);
    return [systems[0].tags, systems[0].children[0].tags, queues[0].tags, links];
  };
  expect(d.tags).toEqual(["x", "y"]);
  const [both, links] = [
    ["x", "y"],
    ["https://x", "https://y"],
  ];
  expect(lists("/p/index.krs")).toEqual([both, both, both, links]);
  expect(lists("/p/x.krs")).toEqual([["x"], ["x"], ["x"], ["https://x"]]);
});

// Here the system itself has nothing to put together, so only its child calls for a copy of it.
it("a reopened child in a system without lists of its own leaves the imported file's child alone", async () => {
  const { d, cache } = await resolve({
    "index.krs": imports("x"),
    "x.krs": imports("y") + "system S {\n  database D [x] {}\n}\n",
    "y.krs": "system S {\n  database D [y] {}\n}\n",
  });
  expect(d.tags).toEqual(["x", "y"]);
  expect(cache.get("/p/x.krs")!.systems[0].children[0].tags).toEqual(["x"]);
});

// S3: "one declared twice is kept once", also when both are in one declaration.
it("an entry repeated within one declaration of a reopened block is kept once", async () => {
  const { d } = await resolve({
    "index.krs":
      imports("x") +
      'system S {\n  database D {\n    link "https://a"\n    link "https://a"\n  }\n}\n',
    "x.krs": "system S {\n  database D {}\n}\n",
  });
  expect(d.properties.links.map((l) => l.url)).toEqual(["https://a"]);
});
