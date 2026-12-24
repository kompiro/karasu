import { nodePathRefId, parseNodePathRefId } from "../parser/node-path.js";
import type { TeamDependencyReport, TeamDependencyTeam } from "./team-dependency-extract.js";

/** What a projection calls one team. */
export interface TeamDisplayName {
  full: string;
  /** The label or id alone. */
  name: string;
  /** The path down to the team's parent, set when `full` carries the path. */
  parentPath?: string;
}

/**
 * What a projection calls each team, by its path: the label, or the id. The path is
 * written too when another team has the same id and name (#4250), or when the name
 * reads like another team written with its path. A model without such teams reads as it
 * did before.
 */
export function teamDisplayNames(report: TeamDependencyReport): Map<string, TeamDisplayName> {
  const nameOf = (team: TeamDependencyTeam): string => team.label ?? team.id;
  const shared = (team: TeamDependencyTeam): string => JSON.stringify([team.id, nameOf(team)]);
  const seen = new Map<string, number>();
  for (const team of report.teams) seen.set(shared(team), (seen.get(shared(team)) ?? 0) + 1);
  const withPath = ({ label, path }: TeamDependencyTeam): string =>
    label === undefined ? path : `${label} (${path})`;
  // Every form a path can appear in, so that no name written alone equals one of them.
  const reserved = new Set(report.teams.flatMap((team) => [team.path, withPath(team)]));
  return new Map(
    report.teams.map((team): [string, TeamDisplayName] => {
      const { path } = team;
      const name = nameOf(team);
      // A name that is the team's own path is no other team's.
      if (seen.get(shared(team)) === 1 && (name === path || !reserved.has(name))) {
        return [path, { full: name, name }];
      }
      return [
        path,
        {
          full: withPath(team),
          name,
          parentPath: nodePathRefId(parseNodePathRefId(path).slice(0, -1)),
        },
      ];
    }),
  );
}
