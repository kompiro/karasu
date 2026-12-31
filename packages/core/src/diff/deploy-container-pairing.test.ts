import { describe, expect, it } from "vitest";
import { compileDeployDiff } from "../compile/compile-diff.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";

// #4370: the extractor spells a container `Api` while one container holds the
// bare id and `S.Api` once two do, so an unchanged container has another id on
// each side when a same-named one comes or goes beside it.

const S = `system S { service Api {} service Web {} Web -> Api }`;
const T = `system T { service Api {} }`;

const model = (realizes: string, systems = `${S}\n${T}`) => `
${systems}
deploy P {
  oci "w" { realizes ${realizes} }
  oci "x" { realizes Web }
}
`;

async function compare(before: string, after: string) {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/b/index.krs", before);
  await fs.writeFile("/a/index.krs", after);
  const { svg, edgeDiff } = await compileDeployDiff({
    beforeEntryPath: "/b/index.krs",
    afterEntryPath: "/a/index.krs",
    fs,
  });
  const states = (attribute: string) =>
    [...svg.matchAll(new RegExp(`<g [^>]*${attribute}="([^"]*)"[^>]*>`, "g"))]
      .map((m) => `${m[1]} ${/data-diff-state="([^"]*)"/.exec(m[0])?.[1]}`)
      .filter((line) => !/^(Web|Web::x) /.test(line))
      .sort();
  return {
    containers: states("data-container-id"),
    cards: states("data-node-id"),
    edges: [...svg.matchAll(/<g [^>]*data-edge-from="([^"]*)"[^>]*>/g)].map((m) => [
      m[1],
      /data-edge-to="([^"]*)"/.exec(m[0])?.[1],
      /data-diff-state="([^"]*)"/.exec(m[0])?.[1],
    ]),
    edgeStates: [...edgeDiff.values()].map((meta) => meta.state),
  };
}

describe("the deploy compare view pairs containers by the node they realize (#4370)", () => {
  it.each([
    ["a same-named container is added", "S.Api", "S.Api, T.Api", "added"],
    ["a same-named container is removed", "S.Api, T.Api", "S.Api", "removed"],
  ])("draws the untouched container once when %s", async (_name, before, after, state) => {
    const drawn = await compare(model(before), model(after));
    expect(drawn.containers).toEqual(["S.Api unchanged", `T.Api ${state}`]);
    expect(drawn.cards).toEqual(["S.Api::w unchanged", `T.Api::w ${state}`]);
    expect(drawn.edges).toEqual([["Web", "S.Api", "unchanged"]]);
    expect(new Set(drawn.edgeStates)).toEqual(new Set(["unchanged"]));
  });

  it("tells two nodes apart that are both spelled by the bare id", async () => {
    const drawn = await compare(model("S.Api"), model("T.Api"));
    expect(drawn.containers).toEqual(["S.Api removed", "T.Api added"]);
    expect(drawn.cards).toEqual(["S.Api::w removed", "T.Api::w added"]);
    expect(drawn.edges).toEqual([["Web", "S.Api", "removed"]]);
  });

  it.each([
    ["its system is renamed", model("Api", S), model("Api", S.replace("system S", "system R"))],
    [
      "it moves from the top level into a system",
      model("Api", "service Api {}\nsystem S { service Web {} }"),
      model("Api", "system S { service Api {} service Web {} }"),
    ],
    ["its bare ref starts to name two nodes", model("Api", S), model("Api")],
    ["its bare ref stops naming two nodes", model("Api"), model("Api", S)],
  ])("keeps one container when %s", async (_name, before, after) => {
    const drawn = await compare(before, after);
    expect(drawn.containers).toEqual(["Api unchanged"]);
    expect(drawn.cards).toEqual(["Api::w unchanged"]);
  });

  it("keeps a broadcast container apart from the one node it shares an id with", async () => {
    const units = (extra: string) => `
${S}
${T}
deploy P {
  oci "w" { realizes S.Api }
  oci "x" { realizes Web }
  ${extra}
}
`;
    const drawn = await compare(units(`oci "all" { realizes Api }`), units(""));
    expect(drawn.containers).toEqual(["Api removed", "S.Api unchanged"]);
    expect(drawn.cards).toEqual(["Api::all removed", "S.Api::w unchanged"]);
  });

  // A ref to a domain inside a service names no container-level node, so its
  // container has no path and is spelled by the bare id a top-level node has.
  it.each([
    ["nothing changes", "both", "both", "unchanged"],
    ["the domain's unit is removed", "both", "one", "removed"],
    ["the domain's unit is added", "one", "both", "added"],
  ])("keeps a top-level node apart from a same-named domain when %s", async (_n, b, a, state) => {
    const units = (which: string) => `
service Orders {}
system S { service Shop { domain Orders {} } }
deploy P {
  oci "a" { realizes Orders }
  ${which === "both" ? `oci "b" { realizes Shop.Orders }` : ""}
}
`;
    const drawn = await compare(units(b), units(a));
    expect(drawn.containers).toEqual([`Orders ${state}`, "__unassigned__.Orders unchanged"]);
    expect(drawn.cards).toEqual([`Orders::b ${state}`, "__unassigned__.Orders::a unchanged"]);
  });

  // #4499: on the side where the ref names no node, the container is spelled by the ref.
  it.each([
    ["a node", "S.Api", S, "system S { service Web {} }", "Api"],
    ["a domain", "Web.Pay", "system S { service Web { domain Pay {} } }", S, "Pay"],
  ])("keeps one container when its ref starts or stops naming %s", async (_n, ref, has, no, id) => {
    const drawn = [
      await compare(model(ref, no), model(ref, has)),
      await compare(model(ref, has), model(ref, no)),
    ];
    expect(drawn.map((d) => d.containers)).toEqual([[`${id} unchanged`], [`${ref} unchanged`]]);
  });

  it("does not pair a container with another node when its own ref stops naming one", async () => {
    const drawn = await compare(
      model("S.Api", S),
      `system S { service Web {} } ${T} deploy P { oci "w" { realizes S.Api } oci "x" { realizes Web } oci "v" { realizes T.Api } }`,
    );
    expect(drawn.containers).toEqual(["Api added", "S.Api unchanged"]);
    expect(drawn.cards).toEqual(["Api::v added", "S.Api::w unchanged"]);
  });

  it("keeps the units of two containers that become one when a ref starts naming its node", async () => {
    const units = `deploy P { oci "a" { realizes Api } oci "b" { realizes S.Api } oci "x" { realizes Web } }`;
    const drawn = await compare(`system S { service Web {} } ${units}`, `${S} ${units}`);
    expect(drawn.containers).toEqual(["Api unchanged"]);
    expect(drawn.cards).toEqual(["Api::a unchanged", "Api::b unchanged"]);
  });

  it("pairs a ref that names no node with no unrelated container", async () => {
    const drawn = await compare(model("Nope.Api"), model("S.Api"));
    expect(drawn.containers).toEqual(["Api added", "Nope.Api removed"]);
  });

  it("does not pair two containers with one whose ref stops naming their node", async () => {
    const T2 = "system T { service Api {} }";
    const units = (extra: string) =>
      `deploy P { oci "w" { realizes S.Api } ${extra} oci "x" { realizes Web } }`;
    const drawn = await compare(
      `${S} ${T2} ${units(`oci "all" { realizes Api }`)}`,
      `system S { service Web {} } ${T2} ${units("")}`,
    );
    expect(drawn.containers).toEqual(["Api removed", "S.Api unchanged"]);
  });

  it.each([
    ["first", `oci "all" { realizes Api } oci "w" { realizes S.Api }`],
    ["last", `oci "w" { realizes S.Api } oci "all" { realizes Api }`],
  ])("follows each ref when one of two nodes goes, a broadcast written %s", async (_n, refs) => {
    const units = `deploy P { ${refs} oci "x" { realizes Web } }`;
    const both = `${S} ${T} ${units}`;
    const one = `system S { service Web {} } ${T} ${units}`;
    for (const drawn of [await compare(both, one), await compare(one, both)]) {
      expect(drawn.containers).toEqual(["Api unchanged", "S.Api unchanged"]);
      expect(drawn.cards).toEqual(["Api::all unchanged", "S.Api::w unchanged"]);
    }
  });

  it("joins a ref to the domains it starts to share a container with", async () => {
    const shop = (a: string) => `
system S { service Web {} service A { ${a} } service B { domain Pay {} } }
deploy P { oci "a" { realizes A.Pay } oci "b" { realizes B.Pay } oci "x" { realizes Web } }`;
    const drawn = await compare(shop(""), shop("domain Pay {}"));
    expect(drawn.containers).toEqual(["Pay unchanged"]);
    expect(drawn.cards).toEqual(["Pay::a unchanged", "Pay::b unchanged"]);
  });

  it("keeps a container whose system is renamed beside a user of its id", async () => {
    const units = `deploy P { oci "f" { realizes Api } oci "x" { realizes Web } }`;
    const user = "system S { user Api {} service Web {} }";
    const drawn = await compare(
      `${user} ${T} ${units}`,
      `${user} system R { service Api {} } ${units}`,
    );
    expect(drawn.containers).toEqual(["Api unchanged"]);
  });

  it("continues a container that splits as the part that still has a node", async () => {
    const shop = (a: string) => `
system S { service Web {} service A { ${a} } service B { domain Pay {} } }
deploy P { oci "b" { realizes B.Pay } oci "c" { realizes B.Pay } oci "a" { realizes A.Pay } oci "x" { realizes Web } }`;
    const drawn = await compare(shop("domain Pay {}"), shop(""));
    expect(drawn.cards).toEqual([
      "A.Pay::a added",
      "Pay::a removed",
      "Pay::b unchanged",
      "Pay::c unchanged",
    ]);
  });

  it("keeps a container whose ref is written another way when its node is added or removed", async () => {
    const one = model("S.Api", "system S { service Web {} }");
    const two = model("Api", S);
    expect((await compare(one, two)).cards).toEqual(["Api::w unchanged"]);
    expect((await compare(two, one)).cards).toEqual(["S.Api::w unchanged"]);
  });

  it("pairs such a ref with neither of two nodes it would name, in any order of the units", async () => {
    const web = `system S { service Web {} }`;
    const units = [`oci "v" { realizes S.Api }`, `oci "w" { realizes T.Api }`];
    const both = (order: string[]) => `${S}\n${T}\ndeploy P { ${order.join("\n")} }`;
    const one = `${web}\ndeploy P { oci "w" { realizes Api } }`;
    const expected = ["Api::w removed", "S.Api::v added", "T.Api::w added"];
    expect((await compare(one, both(units))).cards).toEqual(expected);
    expect((await compare(one, both([...units].reverse()))).cards).toEqual(expected);
  });

  it.each([
    ["A.Pay", "Pay"],
    ["Pay", "S.A.Pay"],
    ["A.Pay", "S.A.Pay"],
  ])("keeps the container of a domain that comes or goes, `%s` then `%s`", async (none, some) => {
    const side = (domain: string, ref: string) =>
      `system S { service A { ${domain} } }\ndeploy P { oci u { realizes ${ref} } }`;
    const [one, two] = [side("", none), side("domain Pay {}", some)];
    expect((await compare(one, two)).cards).toEqual([expect.stringMatching(/ unchanged$/)]);
    expect((await compare(two, one)).cards).toEqual([expect.stringMatching(/ unchanged$/)]);
  });
});
