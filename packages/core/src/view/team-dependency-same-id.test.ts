import { describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import { renderTeamDependencyGraph } from "../renderer/team-dependency-graph.js";
import { extractTeamDependencies } from "./team-dependency-extract.js";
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
