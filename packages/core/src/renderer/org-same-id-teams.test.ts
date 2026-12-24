import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { Parser } from "../parser/parser.js";
import { compile } from "../compile/compile.js";
import { compileOrgDiff } from "../compile/compile-diff.js";
import { buildOrgPathIndex, resolveTeamChain } from "../view/org-view-extract.js";
import { buildAllLayersSvgOrg, type SvgResult } from "./all-layers-svg.js";
import { buildAllViewsSvg, buildDrillDownSvgOrg } from "./drill-down-svg.js";
import { resetRegistryToBuiltins } from "./shapes.js";

// #4149: team ids are unique within one organization, so two organizations can
// each have a team `T`. A team's path starts with its organization: the second
// `T` is drawn from its own contents, and a static bundle links a card only to
// its own level (the org counterpart of static-bundle-same-id.test.ts). AT-4149.

beforeEach(() => {
  resetRegistryToBuiltins();
});

const TWO_ORGS = `
organization A { team T { member x {} } }
organization B { label "Beta" team T { member y {} team U { member z {} } } }
`;

const orgsOf = (src: string) => Parser.parse(src).value.organizations;

/** The org levels of a bundle, by anchor id. */
const levelsOf = (svg: string): [string, string][] => {
  const starts = [...svg.matchAll(/<g id="(krs-org-[^"]+)" class="krs-view[^"]*">/g)];
  return starts.map((m, i) => [m[1], svg.slice(m.index, starts[i + 1]?.index ?? svg.length)]);
};

const drawnIds = (svg: string): string[] =>
  [...svg.matchAll(/data-node-id="([^"]+)"/g)].map((m) => m[1]);

/** Card path → the anchor it links to. */
const cardLinks = (svg: string): Record<string, string> =>
  Object.fromEntries(
    [...svg.matchAll(/<a href="#([^"]+)"><g (?:[^>]*? )?data-node-path="([^"]+)"/g)].map((m) => [
      m[2],
      m[1],
    ]),
  );

const BUNDLES: [string, (mode: "shape" | "icon") => SvgResult][] = [
  ["buildDrillDownSvgOrg", (m) => buildDrillDownSvgOrg(Parser.parse(TWO_ORGS).value, undefined, m)],
  ["buildAllViewsSvg", (m) => buildAllViewsSvg(Parser.parse(TWO_ORGS).value, undefined, m)],
];

describe.each(BUNDLES)("%s: two organizations with a team of one id", (_name, build) => {
  it.each(["shape", "icon"] as const)("links each card to its own level only (%s)", (mode) => {
    const { svg, diagnostics } = build(mode);
    const levels = new Map(levelsOf(svg));

    expect(levelsOf(svg).map(([id]) => id)).toEqual(["krs-org-root", "krs-org-T", "krs-org-U"]);
    expect(cardLinks(levels.get("krs-org-root")!)).toEqual({ "A.T": "krs-org-T" });
    expect(levels.get("krs-org-root")).toContain('data-node-path="B.T"');
    expect(drawnIds(levels.get("krs-org-T")!)).toEqual(["x"]);
    // A uniquely named team below the second `T` keeps its level, and its back
    // button does not open the first `T`.
    expect(drawnIds(levels.get("krs-org-U")!)).toEqual(["z"]);
    expect(levels.get("krs-org-U")).toContain('<a href="#krs-org-root" tabindex="0">');
    expect(diagnostics).toEqual([]);
  });
});

it("stacks each team's own contents, in a band that names its organization", () => {
  const { svg } = buildAllLayersSvgOrg(Parser.parse(TWO_ORGS).value);
  expect(drawnIds(svg)).toEqual(["T", "T", "x", "y", "U", "z"]);
  for (const band of ["A › T", "Beta › T", "Beta › T › U"])
    expect(svg).toContain(`>${band}</text>`);
});

it("draws the team each card's path names", () => {
  const cards = (viewPath: string[]) =>
    drawnIds(compile(TWO_ORGS, { diagramType: "org", viewPath }).svg);
  expect(cards(["A", "T"])).toEqual(["x"]);
  expect(cards(["B", "T"])).toEqual(["y", "U"]);
  expect(cards(["B", "T", "U"])).toEqual(["z"]);
  // A path without its organization still reads, as the first team of the id.
  expect(cards(["T"])).toEqual(["x"]);
});

describe("resolveTeamChain", () => {
  it("reads the organization before a team of the same id", () => {
    const orgs = orgsOf(`
organization X { team X { team T { member inner {} } } team T { member outer {} } }`);
    expect(resolveTeamChain(orgs, ["X", "T"])?.teams.map((t) => t.id)).toEqual(["T"]);
    expect(resolveTeamChain(orgs, ["X", "X", "T"])?.teams.map((t) => t.id)).toEqual(["X", "T"]);
  });

  it("finds a team in either of two blocks with one organization id", () => {
    const orgs = orgsOf(`organization A { team T {} } organization A { team V {} }`);
    expect(resolveTeamChain(orgs, ["A", "V"])?.organization).toBe(orgs[1]);
  });

  it("gives the full path of a team named without its organization", () => {
    expect(resolveTeamChain(orgsOf(TWO_ORGS), ["U"])?.path).toEqual(["B", "T", "U"]);
  });

  it.each([
    ["the organization is gone", "organization A { team V {} }"],
    ["the organization lost the team", "organization A { team V {} } organization B { team W {} }"],
    [
      "another team has the organization's id",
      "organization A { team B { team V {} } } organization B {}",
    ],
    ["its own team has the organization's id", "organization B { team B { team V {} } }"],
  ])("lets no other team stand in when %s", (_, source) => {
    expect(resolveTeamChain(orgsOf(source), ["B", "V"])).toBeNull();
  });

  it("names nothing for an organization alone or an unknown team", () => {
    expect(resolveTeamChain(orgsOf(TWO_ORGS), ["B"])).toBeNull();
    expect(resolveTeamChain(orgsOf(TWO_ORGS), ["A", "U"])).toBeNull();
  });
});

describe("buildOrgPathIndex", () => {
  it.each([
    ["two top-level teams", TWO_ORGS],
    [
      "a nested team second",
      `organization A { team T { member x {} } } organization B { team P { team T { member y {} } } }`,
    ],
    [
      "a team with nothing in it first",
      `organization A { team T {} } organization B { team T { member y {} } }`,
    ],
  ])("names the level the static bundle opens: %s", (_case, src) => {
    const file = Parser.parse(src).value;
    const index = buildOrgPathIndex(file.organizations);
    const levels = levelsOf(buildDrillDownSvgOrg(file).svg).slice(1);
    expect(levels.length).toBeGreaterThan(0);
    for (const [anchor, body] of levels) {
      const viewPath = index.get(anchor.slice("krs-org-".length));
      expect(drawnIds(body)).toEqual(drawnIds(compile(src, { diagramType: "org", viewPath }).svg));
    }
  });
});

describe("compileOrgDiff", () => {
  const diff = async (before: string, after: string, viewPath: string[] = []) => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before.krs", before);
    await fs.writeFile("/after.krs", after);
    const { svg } = await compileOrgDiff({
      beforeEntryPath: "/before.krs",
      afterEntryPath: "/after.krs",
      fs,
      viewPath,
    });
    return [
      ...svg.matchAll(
        /data-node-id="([^"]+)"(?: data-node-path="([^"]+)")?(?: data-has-children="true")? data-diff-state="([^"]+)"/g,
      ),
    ].map((m) => `${m[2] ?? m[1]} ${m[3]}`);
  };
  const A = "organization A { team T { member x {} } }";
  const B = "organization B { team T { member y {} } }";

  it("compares each team with itself, not with the other organization's", async () => {
    expect(await diff(`${A} ${B}`, `${A} ${B.replace("member", 'label "New" member')}`)).toEqual([
      "A.T unchanged",
      "B.T changed",
    ]);
    expect(await diff(`${A} ${B}`, A)).toEqual(["A.T unchanged", "B.T removed"]);
    expect(await diff(A, `${A} ${B}`)).toEqual(["A.T unchanged", "B.T added"]);
  });

  it("drills into the compared pair", async () => {
    const twoY = B.replace("member y {}", "member y {} member w {}");
    expect(await diff(`${A} ${B}`, `${A} ${twoY}`, ["B", "T"])).toEqual([
      "B.T.y unchanged",
      "B.T.w added",
    ]);
    expect(await diff(`${A} ${B}`, A, ["B", "T"])).toEqual(["B.T.y removed"]);
    expect(await diff(A, `${A} ${B}`, ["B", "T"])).toEqual(["B.T.y added"]);
  });

  it("still compares a team whose organization was renamed or that moved", async () => {
    const renamed = A.replace("organization A", "organization C");
    expect(await diff(A, renamed)).toEqual(["C.T unchanged"]);
    expect(await diff(A, renamed, ["C", "T"])).toEqual(["C.T.x unchanged"]);
    // A path of the before side reaches the same pair.
    expect(await diff(A, renamed, ["A", "T"])).toEqual(["C.T.x unchanged"]);

    const moved = "organization A { team V {} } organization B { team T { member x {} } }";
    const from = "organization A { team V {} team T { member x {} } } organization B { team W {} }";
    expect(await diff(from, moved)).toEqual(["A.V unchanged", "B.T unchanged", "B.W removed"]);
    expect(await diff(from, moved, ["B", "T"])).toEqual(["B.T.x unchanged"]);
  });

  it("does not compare a removed team with one nested under the organization's id", async () => {
    const nested = "team P { team Web { member y {} } }";
    const before = `organization P { ${nested} team Web { member x {} } }`;
    expect(await diff(before, `organization P { ${nested} }`, ["P", "Web"])).toEqual([
      "P.Web.x removed",
    ]);
  });
});
