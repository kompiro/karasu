import { describe, expect, it } from "vitest";
import { buildDrawio } from "../exporter/drawio/build-drawio-project.js";
import { Parser } from "../parser/parser.js";
import { extractModelDeployView } from "./deploy-view-extract.js";

// #4499: the label of a deploy container and the badges the draw.io export gives it
// were looked up apart, each by the last segment of the ref, and came from two nodes.

const TWO = `
system S { service Foo @migration_target { label "Foo of S" -> Bar } service Bar {} }
system T { service Foo @deprecated { label "Foo of T" } }
`;
const NESTED = `system S { service A { domain Foo @deprecated { label "The domain" } } }`;

/** Each container as `<id> | <label> | <annotations in draw.io> | <nodeId>`. */
function containers(source: string): string[] {
  const file = Parser.parse(source).value;
  const xml = buildDrawio(file, { view: "deploy" });
  return extractModelDeployView(file).containers.map((c) => {
    const cell = [...xml.matchAll(/<(?:UserObject|object|mxCell)\b[^>]*>/g)]
      .map((m) => m[0])
      .find(
        (tag) =>
          tag.includes(`data-karasu-id="${c.serviceId.replaceAll('"', "&quot;")}"`) &&
          tag.includes('data-karasu-kind="container"'),
      );
    expect(cell).toBeDefined();
    const badges = /data-karasu-annotations="([^"]*)"/.exec(cell!)?.[1] ?? "-";
    return [c.serviceId, c.serviceLabel, badges, c.nodeId ?? "-"].join(" | ");
  });
}

const lines = (source: string) =>
  extractModelDeployView(Parser.parse(source).value).ghostEdges.map((e) => `${e.from} -> ${e.to}`);

describe("a deploy container is described by one node (#4499)", () => {
  it.each([
    [
      "a ref that names no node takes nothing from the nodes of its last segment",
      `${TWO} deploy P { oci d { realizes Nope.Foo } }`,
      ["Nope.Foo | Nope.Foo | - | -"],
    ],
    [
      "nor from the only node of it",
      `system S { service Foo @deprecated { label "Foo of S" } } deploy P { oci d { realizes Nope.Foo } }`,
      ["Nope.Foo | Nope.Foo | - | -"],
    ],
    [
      "nor from a node of a kind no unit realizes",
      `system S { service A { domain D { usecase Buy @deprecated { label "Buying" } } } } deploy P { oci d { realizes Buy } }`,
      ["Buy | Buy | - | -"],
    ],
    [
      "a broadcast ref takes both from the ranked node",
      `${TWO} deploy P { oci d { realizes Foo } }`,
      ["Foo | Foo of S | migration_target | Foo"],
    ],
    [
      "a ref that names no node does not join the container of a broadcast",
      `${TWO} deploy P { oci d { realizes Foo } oci e { realizes Nope.Foo } }`,
      ["Foo | Foo of S | migration_target | Foo", "Nope.Foo | Nope.Foo | - | -"],
    ],
    [
      "nor makes a container beside it spell its id in full",
      `${TWO} deploy P { oci d { realizes T.Foo } oci e { realizes Nope.Foo } }`,
      ["Foo | Foo of T | deprecated | -", "Nope.Foo | Nope.Foo | - | -"],
    ],
    [
      "a ref to a domain takes both from the domain",
      `${NESTED} deploy P { oci d { realizes Foo } }`,
      ["Foo | The domain | deprecated | Foo"],
    ],
    [
      "also beside a service of its id",
      `${NESTED} system T { service Foo @migration_target { label "The service" } } deploy P { oci d { realizes A.Foo } }`,
      ["Foo | The domain | deprecated | -"],
    ],
    [
      "domains of one id share a container that takes neither's label",
      `system S { service A { domain Foo { label "One" } } service B { domain Foo @deprecated { label "Two" } } } deploy P { oci a { realizes A.Foo } oci b { realizes B.Foo } }`,
      ["Foo | Foo | - | Foo"],
    ],
    [
      "a broadcast ref to domains takes both from the ranked one",
      `system S { service A { domain Foo { label "One" } } service B { domain Foo @migration_target { label "Two" } } } deploy P { oci a { realizes Foo } }`,
      ["Foo | Two | migration_target | Foo"],
    ],
    [
      "a broadcast ref takes them from the ranked node, not from the first written",
      `system S { service Foo @deprecated { label "Foo of S" } } system T { service Foo @migration_target { label "Foo of T" } } deploy P { oci d { realizes Foo } }`,
      ["Foo | Foo of T | migration_target | Foo"],
    ],
    [
      "a quoted id that names no node is labelled without the quotes",
      `${TWO} deploy P { oci d { realizes "Nope.Foo" } }`,
      ['"Nope.Foo" | Nope.Foo | - | -'],
    ],
    [
      "a user is no node a unit realizes",
      `system S { user Foo { label "Customer" } service A {} } deploy P { oci d { realizes S.Foo } }`,
      ["S.Foo | S.Foo | - | -"],
    ],
    [
      "nor does it make a ref to a service of its id one of several",
      `system S { user Foo {} } system T { service Foo { label "Foo of T" } } deploy P { oci d { realizes Foo } }`,
      ["Foo | Foo of T | - | Foo"],
    ],
    [
      "nor does it hide a domain of its id",
      `system S { user Foo { label "Customer" } service A { domain Foo { label "The domain" } } } deploy P { oci d { realizes Foo } }`,
      ["Foo | The domain | - | Foo"],
    ],
  ])("%s", (_name, source, expected) => {
    expect(containers(source)).toEqual(expected);
  });

  it("draws a node's line to no container that realizes another node, or none", () => {
    const unit = (ref: string) =>
      `${TWO} deploy P { oci d { realizes ${ref} } oci b { realizes Bar } }`;
    expect(lines(unit("S.Foo"))).toEqual(["Foo -> Bar"]);
    expect(lines(unit("Nope.Foo"))).toEqual([]);
    expect(
      lines(`
system S { service A { domain Foo {} } }
system T { service Foo { -> Bar } service Bar {} }
deploy P { oci d { realizes A.Foo } oci b { realizes Bar } }`),
    ).toEqual([]);
  });

  it("draws a line to the one container of an id beside a ref that names no node", () => {
    expect(
      lines(`
system S { service A { -> Db } }
system T { database Db {} }
deploy P { oci a { realizes A } store c { realizes X.Db } store b { realizes T.Db } }`),
    ).toEqual(["A -> Db"]);
  });

  it("does not take the line of a user for one of a service with its id", () => {
    expect(
      lines(`
system S { user Foo { -> A } service A {} }
system T { service Foo {} }
deploy P { oci a { realizes A } oci f { realizes Foo } }`),
    ).toEqual([]);
  });

  it("puts one unit in one container once when it repeats a ref that names no node", () => {
    const file = Parser.parse(`${TWO} deploy P { oci d { realizes Nope.Foo, Nope.Foo } }`).value;
    expect(extractModelDeployView(file).containers.map((c) => c.units.map((u) => u.id))).toEqual([
      ["d"],
    ]);
  });
});
