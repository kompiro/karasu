import { describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import { renderTeamDependencyGraph } from "../renderer/team-dependency-graph.js";
import { extractTeamDependencies } from "./team-dependency-extract.js";
import { teamDisplayNames } from "./team-dependency-names.js";
import { nodePathRefId } from "../parser/node-path.js";
import {
  formatTeamDependenciesAsCsv,
  formatTeamDependenciesAsMarkdown,
} from "./team-dependency-format.js";

// #4250: a team is told apart by its path, organization first (TPL-1352). AT-4237.

const SYSTEM = `system S {
  service P {}
  service Q { domain D {} }
  service R {}
  P -> Q "calls"
  Q -> R "calls"
}`;

const report = (organizations: string, system = SYSTEM) =>
  extractTeamDependencies(Parser.parse(`${system}\n${organizations}`).value);

const TWO = `organization A { team T { owns P } }
organization B { team T { owns Q } team U { owns R } }`;

const pairs = (organizations: string) =>
  report(organizations).dependencies.map((d) => [d.fromTeamPath, d.toTeamPath, d.relation]);

describe("team dependencies between two teams of one id", () => {
  it("derives the dependency between them, and each one's own", () => {
    expect(pairs(TWO)).toEqual([
      ["A.T", "B.T", "cross-team"],
      ["B.T", "B.U", "cross-team"],
    ]);
    const { teams, dependencies } = report(TWO);
    expect(teams.map((t) => t.path)).toEqual(["A.T", "B.T", "B.U"]);
    expect(dependencies[0]).toMatchObject({ fromTeam: "T", toTeam: "T" });
  });

  it("reads a pair as nested only inside one organization", () => {
    const nested = `team T { owns P team U { owns Q } }`;
    expect(pairs(`organization A { ${nested} }`)).toEqual([["A.T", "A.T.U", "nested"]]);
    expect(
      pairs(`organization A { team T { owns P } } organization B { team T { team U { owns Q } } }`),
    ).toEqual([["A.T", "B.T.U", "cross-team"]]);
  });

  it("reports the overlap when one owns a node inside the other's", () => {
    const { overlaps } = report(
      `organization A { team T { owns Q } } organization B { team T { owns D } }`,
    );
    expect(overlaps).toMatchObject([
      { path: "S.Q.D", teamPaths: ["B.T"], insideTeamPaths: ["A.T"], relation: "cross-team" },
    ]);
    const csv = formatTeamDependenciesAsCsv({ ...report(TWO), overlaps });
    expect(csv).toContain("structural-overlap,T,T,,S.Q.D,domain,service,,S.Q.D inside S.Q,B.T,A.T");
  });
});

describe("how the projections name two teams of one id", () => {
  const header = (organizations: string) =>
    formatTeamDependenciesAsMarkdown(report(organizations)).split("\n")[0];

  it("writes the path only for the teams that share an id and a name", () => {
    expect(header(TWO)).toBe("| from \\ to | A.T | B.T | U |");
    expect(header(TWO.replace("owns P", 'label "Pay" owns P'))).toBe(
      "| from \\ to | Pay | T | U |",
    );
    const sameLabel = TWO.replaceAll("team T {", 'team T { label "Pay"');
    expect(header(sameLabel)).toBe("| from \\ to | Pay (A.T) | Pay (B.T) | U |");
  });

  it("puts the mark in the cell of the pair, and dashes only the diagonal", () => {
    const rows = formatTeamDependenciesAsMarkdown(report(TWO)).split("\n");
    expect(rows.slice(2, 5)).toEqual([
      "| A.T | — | -> |  |",
      "| B.T |  | — | -> |",
      "| U |  |  | — |",
    ]);
  });

  it("writes the path too for a name that reads like another team's path", () => {
    expect(header(TWO.replace("team U {", 'team U { label "A.T"'))).toBe(
      "| from \\ to | A.T | B.T | A.T (B.U) |",
    );
  });

  it("writes the path too for a name that reads like another team's label and path", () => {
    const labelled = TWO.replaceAll("team T {", 'team T { label "Shared"');
    expect(header(labelled.replace("team U {", 'team U { label "Shared (A.T)"'))).toBe(
      "| from \\ to | Shared (A.T) | Shared (B.T) | Shared (A.T) (B.U) |",
    );
  });

  it("leaves a name that is the team's own path as it is", () => {
    expect(header(`organization A { team T { label "A.T" owns P } team U { owns Q } }`)).toBe(
      "| from \\ to | A.T | U |",
    );
  });

  it("checks a label that is the team's own path against the other teams too", () => {
    const model = `organization A { team "X (B" { team "T)" { label "A.X (B.T)" owns P } } }
organization B { team T { label "A.X" owns Q } }
organization C { team T { label "A.X" owns R } }`;
    expect(header(model)).toBe(
      '| from \\ to | X (B | A.X (B.T) (A."X (B"."T)") | A.X (B.T) | A.X (C.T) |',
    );
  });

  it("never gives a name that carries a path to two teams", () => {
    const paths = [
      ["A", "T"],
      ["B", "T"],
      ["B", "T)"],
      ["A", "X (B", "T"],
      ["A", "X (B", "T)"],
    ];
    const labels = [undefined, "T", "A.X", "A.X (B.T)", "A.T", 'A."X (B"."T)"', "a", "a (A.X"];
    const candidates = paths.flatMap((path) =>
      labels.map((label) => ({ id: path.at(-1)!, label, path: nodePathRefId(path) })),
    );
    // A twin shares the id and the name, so the team it belongs to is written with its path.
    const twin = (team: (typeof candidates)[number], organization: string) => ({
      ...team,
      path: nodePathRefId([organization, team.id]),
    });
    const base = report(TWO);
    const clashes: string[] = [];
    for (const a of candidates) {
      for (const b of candidates) {
        if (a.path === b.path) continue;
        for (const teams of [
          [a, b, twin(a, "Y")],
          [a, b, twin(a, "Y"), twin(b, "Z")],
        ]) {
          const names = [...teamDisplayNames({ ...base, teams }).values()];
          for (const { full, path } of names) {
            if (path === undefined) continue;
            if (names.filter((n) => n.full === full).length > 1) clashes.push(full);
          }
        }
      }
    }
    expect(clashes).toEqual([]);
  });

  it("writes the path below the name when the name does not fit", () => {
    const cards = (first: string, second: string, team: (owns: string) => string) => {
      const svg = renderTeamDependencyGraph(
        report(`organization ${first} { ${team("P")} } organization ${second} { ${team("Q")} }`),
      );
      return [...svg.matchAll(/<g data-team-node[\s\S]*?<\/g>/g)].map(([g]) => ({
        title: g.match(/<title>(.*?)<\/title>/)?.[1],
        lines: [...g.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((m) => m[1]),
      }));
    };
    const labelled = cards(
      "GlobalCommerceEastDivision",
      "GlobalCommerceWestDivision",
      (owns) => `team T { label "Payments Platform Team" owns ${owns} }`,
    );
    expect(labelled[0].title).toBe("Payments Platform Team (GlobalCommerceEastDivision.T)");
    expect(labelled.map((c) => c.lines[0])).toEqual([
      expect.stringMatching(/^Payments .*…$/),
      expect.stringMatching(/^Payments .*…$/),
    ]);
    expect(labelled.map((c) => c.lines.slice(1).join(""))).toEqual([
      "GlobalCommerceEastDivision.T",
      "GlobalCommerceWestDivision.T",
    ]);

    const joined = ({ lines: [name, ...rest] }: { lines: string[] }) => [name, rest.join("")];
    const longId = cards("Commerce", "Retail", (owns) => `team PaymentsPlatform { owns ${owns} }`);
    expect(longId.map(joined)).toEqual([
      ["PaymentsPlatform", "Commerce.PaymentsPlatform"],
      ["PaymentsPlatform", "Retail.PaymentsPlatform"],
    ]);

    const nested = cards(
      "East",
      "West",
      (owns) => `team Engineering { team Payments { owns ${owns} } }`,
    );
    expect(nested.map(joined).filter(([name]) => name === "Payments")).toEqual([
      ["Payments", "East.Engineering.Payments"],
      ["Payments", "West.Engineering.Payments"],
    ]);

    const cjk = cards(
      "東日本",
      "西日本",
      (owns) => `team 決済プラットフォームチーム { owns ${owns} }`,
    );
    expect(cjk.map((c) => joined(c)[1])).toEqual([
      "東日本.決済プラットフォームチーム",
      "西日本.決済プラットフォームチーム",
    ]);
  });

  it("tells two teams of one organization apart on a narrow card", () => {
    const team = (parent: string, owns: string) =>
      `organization A { team ${parent} { team T { label "Payments Platform Team" owns ${owns} } } }`;
    const svg = renderTeamDependencyGraph(report(`${team("X", "P")} ${team("Y", "Q")}`));
    expect(svg).toContain(">A.X.T</text>");
    expect(svg).toContain(">A.Y.T</text>");
  });

  it("tells two labels of one organization apart by the id on a narrow card", () => {
    const team = (id: string, owns: string) =>
      `team ${id} { label "Payments Platform Team" owns ${owns} }`;
    const svg = renderTeamDependencyGraph(
      report(
        `organization A { ${team("T1", "P")} ${team("T2", "Q")} } organization B { ${team("T1", "R")} }`,
      ),
    );
    expect(svg).toContain(">A.T1</text>");
    expect(svg).toContain(">B.T1</text>");
  });

  it("tells two long ids of one organization apart on a narrow card", () => {
    const teams = (one: string, other: string) =>
      `team PaymentsPlatformTeamEast { ${one} } team PaymentsPlatformTeamWest { ${other} }`;
    const svg = renderTeamDependencyGraph(
      report(
        `organization A { ${teams("owns P", "owns Q")} } organization B { ${teams("owns R", "")} }`,
      ),
    );
    const cards = [...svg.matchAll(/<g data-team-node[\s\S]*?<\/g>/g)].map(([g]) =>
      [...g.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((m) => m[1]).join("|"),
    );
    expect(cards.length).toBeGreaterThan(2);
    expect(new Set(cards).size).toBe(cards.length);
  });

  it("draws a card for each team, and the line between them", () => {
    const svg = renderTeamDependencyGraph(report(TWO));
    expect(
      [...svg.matchAll(/data-team-node="T" data-team-path="([^"]+)"/g)].map((m) => m[1]),
    ).toEqual(["A.T", "B.T"]);
    expect(svg).toContain('data-team-from-path="A.T" data-team-to-path="B.T"');
    expect(svg).toContain(">A.T</text>");
    expect(svg).toContain(">B.T</text>");
  });
});

// A path does not tell `system Web` from a top-level `service Web` (TPL-1352).
describe("team dependencies between a system and a top-level node of its id (#4441)", () => {
  const TEAMS = `organization O { team T { owns Web } team U { owns Shop } team V { owns Solo } }`;

  /** The report of the model, and of the same model whose system has an id of its own. */
  const both = (system: string, outside: string, organizations = TEAMS) => {
    const model = (id: string) => report(organizations, `system ${id} { ${system} }\n${outside}`);
    return { shared: model("Web"), apart: model("Other") };
  };
  /** What a report says, with the paths of `apart` written as `shared` has them. */
  const said = (from: ReturnType<typeof report>, isApart: boolean) => {
    const at = (path: string) =>
      isApart ? path.replace(/^Web\b/, "__unassigned__.Web").replace(/^Other\b/, "Web") : path;
    return {
      dependencies: from.dependencies.map((d) => [
        `${d.fromTeam} ${d.kind} ${d.toTeam}`,
        d.via.map((v) => [at(v.fromPath), v.fromInherited, at(v.toPath), v.toInherited]),
      ]),
      unowned: from.unowned.map((u) => [at(u.path), u.via.length]).sort(),
      overlaps: from.overlaps.map((o) => [at(o.path), o.teams, at(o.insidePath)]).sort(),
    };
  };

  it("does not give a child of the system the team of the service", () => {
    const { shared } = both(
      `service A {} service Shop {} A -> Shop`,
      `service Web { domain D {} }`,
    );
    expect(shared.dependencies).toEqual([]);
    expect(shared.overlaps).toEqual([]);
    expect(shared.unowned.map((u) => u.path)).toEqual(["Web.A"]);
  });

  it("keeps the team of the service for its own children", () => {
    const { shared } = both(
      `service A {}`,
      `service Web { domain D { D -> E } domain E {} }`,
      `organization O { team T { owns Web } team U { owns E } }`,
    );
    expect(shared.dependencies.map((d) => [d.fromTeam, d.toTeam])).toEqual([["T", "U"]]);
    expect(shared.dependencies[0].via).toMatchObject([
      { fromPath: "__unassigned__.Web.D", toPath: "__unassigned__.Web.E", fromInherited: true },
    ]);
    expect(shared.overlaps).toMatchObject([
      { path: "__unassigned__.Web.E", insidePath: "__unassigned__.Web" },
    ]);
  });

  it.each([
    [
      "an edge between children of the system",
      `service Shop {} domain D {} Shop -> D`,
      `service Web { domain D {} }`,
    ],
    [
      "an edge between children of the service",
      `domain D {} domain E {}`,
      `service Web { domain D { D -> E } domain E {} }`,
    ],
    [
      "an edge the service declares between two of its children",
      `domain D {} domain Web {}`,
      `service Web { domain D {} domain Web {} Web -> D }`,
    ],
    [
      "an edge from inside a service of the system to a domain beside it",
      `service Shop { domain X { X -> D } } domain D {}`,
      `service Web { domain D {} }`,
    ],
    [
      "an edge from the service to a domain only the system has",
      `service Shop { domain X {} }`,
      `service Web { domain D { D -> X } }`,
    ],
    [
      "an edge from the system to a domain only the service has",
      `service Shop { domain X { X -> D } }`,
      `service Web { domain D {} }`,
    ],
    [
      "an edge from the system to a top-level domain",
      `service Shop {} Shop -> Solo`,
      `domain Solo {} service Web { domain D {} }`,
    ],
    [
      "an edge between two top-level services",
      `service A {}`,
      `service Web { domain D {} Web -> Shop } service Shop {}`,
    ],
  ])("reads %s as it does for a system of another id", (_, system, outside) => {
    const { shared, apart } = both(system, outside);
    const expected = said(apart, true);
    expect(said(shared, false)).toEqual(expected);
  });

  it.each([
    ["another system", `service Web { domain D {} } system Away { service Shop {} Shop -> Web.D }`],
    ["a domain of the service", `service Web { domain D {} domain E { E -> Web.D } }`],
    ["the service itself", `service Web { domain D {} Web -> Web.D }`],
  ])("reads a path written in %s as the child of the system it names", (_, outside) => {
    const { shared } = both(`domain D {}`, outside);
    expect(shared.dependencies).toEqual([]);
    expect(shared.unowned.map((u) => [u.path, u.via.length])).toEqual([["Web.D", 1]]);
  });

  // Both share their path with a node that no team can own.
  it.each([
    ["a top-level node", ``, `service Web { Web -> Shop } service Shop {}`, "__unassigned__.Web"],
    [
      "a child of a top-level node",
      `user D {}`,
      `service Web { domain D {} domain Shop { Shop -> D } }`,
      "__unassigned__.Web.D",
    ],
  ])("lists %s as unowned beside a system of its id", (_, system, outside, path) => {
    const { shared } = both(system, outside, `organization O { team U { owns Shop } }`);
    expect(shared.unowned.map((u) => u.path)).toEqual([path]);
  });

  it("gives no team to a node that an owns names through the pseudo-system", () => {
    const { value, diagnostics } = Parser.parse(
      `organization O { team T { owns __unassigned__.Web } team U { owns Shop } }
system Web { service A {} } service Web { Web -> Shop } service Shop {}`,
    );
    expect(diagnostics.map((d) => d.code)).toContain("owns-target-not-found");
    expect([...value.ownerTeamKeys!.keys()]).toEqual(["Shop"]);
    const { dependencies, unowned } = extractTeamDependencies(value);
    expect(dependencies).toEqual([]);
    expect(unowned.map((u) => u.path)).toEqual(["__unassigned__.Web"]);
  });

  it("reads a top-level domain of the system's id as a peer of the system's children", () => {
    const { shared } = both(`service Shop {} Shop -> Web`, `domain Web {}`);
    expect(shared.dependencies.map((d) => [d.fromTeam, d.toTeam])).toEqual([["U", "T"]]);
    expect(shared.dependencies[0].via[0].toPath).toBe("__unassigned__.Web");
  });
});
