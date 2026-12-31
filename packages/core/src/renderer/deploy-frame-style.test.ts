import { describe, expect, it } from "vitest";
import { compileDeployDiff } from "../compile/compile-diff.js";
import { buildAllViewsSvg, compile } from "../compile/compile.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";

// #4505: a deploy frame looked its style up by the bare id, which another node can have.

const RED = "#ff0000";

/** The border colour of each frame, by the container's id. */
function borders(source: string): Record<string, string> {
  const { svg } = compile(source, {
    diagramType: "deploy",
    styleSource: `service[external] { border-color: ${RED}; } domain[external] { border-color: ${RED}; } database[external] { border-color: ${RED}; } oci { border-color: #00ff00; }`,
  });
  const frames = [
    ...svg.matchAll(/data-container-id="([^"]*)"[^>]*>\s*<rect[^>]*stroke="([^"]*)"/g),
  ];
  return Object.fromEntries(frames.map((m) => [m[1], m[2] === RED ? "red" : m[2]]));
}

const model = (s: string, t: string) =>
  `system S { service Foo ${s} {} service Bar {} } system T { service Foo ${t} {} }`;
const plain = borders(`${model("", "")} deploy P { oci d { realizes Bar } }`).Bar;
const none = borders(`${model("", "")} deploy P { oci d { realizes Nope } }`).Nope;
const domain = borders(
  "system S { service A { domain Foo {} } } deploy P { oci d { realizes Foo } }",
).Foo;

describe("a deploy frame has the style of the node it realizes (#4505)", () => {
  it("tells the style of a service from the default one", () => {
    expect(new Set([plain, none, "red"]).size).toBe(3);
  });

  it.each([
    ["the other one is styled", model("[external]", ""), "realizes T.Foo", { Foo: plain }],
    ["it is styled", model("", "[external]"), "realizes T.Foo", { Foo: "red" }],
    [
      "both are deployed",
      model("[external]", ""),
      "realizes S.Foo } oci e { realizes T.Foo",
      { "S.Foo": "red", "T.Foo": plain },
    ],
    [
      "it is a top-level node",
      "system S { service A { domain Foo {} } } service Foo [external] {}",
      "realizes Foo",
      { Foo: "red" },
    ],
    [
      "it is a domain",
      "system S { service A { domain Foo {} } } system T { service Foo [external] {} }",
      "realizes A.Foo",
      { Foo: domain },
    ],
    [
      "it is shared by styled domains",
      "system S { service A { domain Foo [external] {} } service B { domain Foo [external] {} } }",
      "realizes A.Foo } oci e { realizes B.Foo",
      { Foo: "red" },
    ],
    [
      "the styled one of three domains is not among those that share it",
      "system S { service C { domain Foo [external] {} } service A { domain Foo {} } service B { domain Foo {} } }",
      "realizes A.Foo } oci e { realizes B.Foo",
      { Foo: domain },
    ],
    [
      "it is shared by domains, beside a unit of their id",
      "system S { service A { domain Foo {} } service B { domain Foo {} } }",
      "realizes A.Foo } oci Foo { realizes B.Foo",
      { Foo: domain },
    ],
    [
      "it is a top-level database",
      "system S {} database Foo [external] {}",
      "realizes Foo",
      { Foo: "red" },
    ],
    ["the ref names no node", model("[external]", ""), "realizes Nope.Foo", { "Nope.Foo": none }],
    [
      "the ref names a user",
      "system S { user Foo {} service Bar {} }",
      "realizes Foo",
      { Foo: none },
    ],
  ])("when %s", (_name, source, realizes, expected) => {
    expect(borders(`${source} deploy P { oci d { ${realizes} } }`)).toEqual(expected);
  });

  it("does not take the style of a deploy unit with the id of the service", () => {
    expect(borders(`${model("", "")} deploy P { oci Bar { realizes Bar } }`)).toEqual({
      Bar: plain,
    });
  });

  it("has the style of a top-level node in the all-views bundle too", () => {
    const { svg } = buildAllViewsSvg(
      "system S { service W {} } service Api [external] {} deploy P { oci d { realizes Api } }",
      `service[external] { border-color: ${RED}; }`,
    );
    expect(svg).toMatch(new RegExp(`data-container-id="Api"[^>]*>\\s*<rect[^>]*stroke="${RED}"`));
  });

  it.each([
    ["domain Foo [external] {}", "domain Foo {}", true],
    ["domain Foo {}", "domain Foo [external] {}", false],
  ])("keeps a removed frame of two domains in their style, `%s`", async (own, other, isRed) => {
    const fs = new InMemoryFileSystemProvider();
    const file = (services: string, units: string) =>
      `@import "./s.krs.style"\nsystem S { ${services} service W {} } deploy P { oci x { realizes W } ${units} }`;
    for (const side of ["b", "a"]) {
      await fs.writeFile(`/${side}/s.krs.style`, `domain[external] { border-color: ${RED}; }`);
    }
    await fs.writeFile(
      "/b/index.krs",
      file(
        `service A { ${own} } service B { ${own} }`,
        "oci d { realizes A.Foo } oci e { realizes B.Foo }",
      ),
    );
    await fs.writeFile("/a/index.krs", file(`service C { ${other} }`, ""));
    const paths = { beforeEntryPath: "/b/index.krs", afterEntryPath: "/a/index.krs", fs };
    const { svg } = await compileDeployDiff(paths);
    const frame = /data-container-id="Foo"[^>]*>\s*<rect[^>]*stroke="([^"]*)"/.exec(svg)?.[1];
    expect(frame).toBeDefined();
    expect(frame === RED).toBe(isRed);
  });

  it("keeps the style of a removed container whose system is renamed", async () => {
    const fs = new InMemoryFileSystemProvider();
    const units = (extra: string) => `deploy P { oci x { realizes Web } ${extra} }`;
    const style = `@import "./s.krs.style"\n`;
    await fs.writeFile("/b/s.krs.style", `service[external] { border-color: ${RED}; }`);
    await fs.writeFile("/a/s.krs.style", `service[external] { border-color: ${RED}; }`);
    const services = "service Api [external] {} service Web {}";
    await fs.writeFile(
      "/b/index.krs",
      `${style}system S { ${services} } ${units("oci d { realizes Api }")}`,
    );
    await fs.writeFile("/a/index.krs", `${style}system R { ${services} } ${units("")}`);
    const { svg } = await compileDeployDiff({
      beforeEntryPath: "/b/index.krs",
      afterEntryPath: "/a/index.krs",
      fs,
    });
    expect(svg).toMatch(new RegExp(`data-container-id="Api"[^>]*>\\s*<rect[^>]*stroke="${RED}"`));
  });
});
