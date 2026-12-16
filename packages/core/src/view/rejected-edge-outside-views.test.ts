import { describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import { extractTeamDependencies } from "./team-dependency-extract.js";
import { withUnassignedSystem } from "./unassigned-system.js";
import { extractView } from "./view-extract.js";

/**
 * A `service` or `domain` whose edge names another block as its source is an
 * error (`edge-source-mismatch`), and no view outside the block uses the edge
 * (ADR-2501). What a view *derives* from a domain's edges counts too (#4142):
 * an arrow between two services, a ghost domain, a team dependency.
 */

/** `Box` of the service `X` declares `edge`; `Z` is a domain of the service `Y`. */
const inSystem = (edge: string) => `
system S {
  service X { domain Box { ${edge} } domain P {} }
  service Y { domain Z {} }
  service W { domain Q {} }
}
${TEAMS}`;

const withoutSystem = (edge: string) => `
service X { domain Box { ${edge} } domain P {} }
service Y { domain Z {} }
service W { domain Q {} }
${TEAMS}`;

const TEAMS = `
organization O {
  team tx { owns X }
  team ty { owns Y }
  team tw { owns W }
}
`;

function outsideBox(krs: string) {
  const { value, diagnostics } = Parser.parse(krs);
  const systems = withUnassignedSystem(value);
  const prefix = [systems[0].id];
  const views = [
    extractView(systems, []),
    extractView(systems, [], [], [], new Set(["X"])),
    extractView(systems, [], [], [], new Set(["X", "Y"])),
    extractView(systems, prefix),
    extractView(systems, [...prefix, "X"]),
    extractView(systems, [...prefix, "Y"]),
    extractView(value.systems, [], value.domains, value.services),
  ];
  return {
    errors: diagnostics.filter((d) => d.severity === "error").map((d) => d.code),
    edges: views.map((view) =>
      [...view.childEdges, ...view.ghostDomainEdges].map((e) => `${e.from}->${e.to}`),
    ),
    labels: views.flatMap((view) => view.childEdges.map((e) => e.label)),
    ghosts: views.flatMap((view) => view.ghostDomains.map((g) => g.node.id)),
    teams: extractTeamDependencies(value).dependencies.map((d) => `${d.fromTeam}->${d.toTeam}`),
  };
}

const REJECTED = {
  "a domain beside it": "P -> Z",
  "a domain of a third service": "Q -> Z",
  "its service": "X -> Z",
  "the service of the target": "Y -> Z",
  "itself as a quoted path": '"S.X.Box" -> Z',
  "no block of the model": "Ghost -> Z",
};

describe.each([
  ["in a system", inSystem, ["tx->ty"]],
  // A team dependency reads a bare id that far only inside a system.
  ["outside every system", withoutSystem, []],
])("a domain's edge to another service, %s", (_place, model, dependencies) => {
  it.each(Object.entries(REJECTED))(
    "is used by no view outside when its source is %s",
    (_, edge) => {
      const { errors, edges, ghosts, teams } = outsideBox(model(edge));
      expect(errors).toEqual(["edge-source-mismatch"]);
      expect(edges.flat()).toEqual([]);
      expect(ghosts).toEqual([]);
      expect(teams).toEqual([]);
    },
  );

  it("is used by them when it starts at the domain", () => {
    const { errors, edges, ghosts, teams } = outsideBox(model("Box -> Z"));
    expect(errors).toEqual([]);
    expect(edges).toEqual([
      ["X->Y"],
      ["Box->Y"],
      ["Box->Z"],
      ["X->Y"],
      ["Box->Z"],
      ["Box->Z"],
      ["X->Y"],
    ]);
    expect(ghosts).toEqual(["Z", "Box"]);
    expect(teams).toEqual(dependencies);
  });

  it("is not counted into the arrow of a valid one beside it", () => {
    const { labels } = outsideBox(model('Box -> Z "valid"\nP -> Z "rejected"'));
    expect(new Set(labels)).toEqual(new Set(["valid"]));
  });
});

describe("a rejected edge between two children of its block", () => {
  const model = Parser.parse(`
system S { service Box { domain a {} domain b {} a -> b } }
organization O { team ta { owns a } team tb { owns b } }
`);

  it("is drawn on the block's own view alone", () => {
    expect(model.diagnostics.map((d) => d.code)).toEqual(["edge-source-mismatch"]);
    const edgesAt = (path: string[]) =>
      extractView(model.value.systems, path).childEdges.map((e) => `${e.from}->${e.to}`);
    expect(edgesAt(["S", "Box"])).toEqual(["a->b"]);
    expect(edgesAt([])).toEqual([]);
    expect(extractTeamDependencies(model.value).dependencies).toEqual([]);
  });
});

it("a team dependency still comes from a block with no rule for the source", () => {
  const { value } = Parser.parse(`
system S { client W [web] { A -> B } service A {} service B {} }
organization O { team ta { owns A } team tb { owns B } }
`);
  expect(extractTeamDependencies(value).dependencies).toHaveLength(1);
});
