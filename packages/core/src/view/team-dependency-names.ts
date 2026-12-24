import { nodePathRefId, parseNodePathRefId } from "../parser/node-path.js";
import { quotedIdLiteral } from "../formatter/quote-id.js";
import type { TeamDependencyReport, TeamDependencyTeam } from "./team-dependency-extract.js";

/** What a projection calls one team. */
export interface TeamDisplayName {
  full: string;
  /** The label or id alone. */
  name: string;
  /**
   * Set when `full` carries the path: what a card too narrow for `full` writes below
   * `name`. The team's path, or its parent's where `name` is already the id.
   */
  detail?: string;
}

/**
 * A path as a name carries it. `label (path)` puts the path in parentheses, so a
 * segment with one of its own is quoted. Otherwise the path of `T)` in `X (B` in `A`
 * would read `A.X (B.T)`, which is also the team `B.T` labelled `A.X`.
 */
const pathText = (segments: readonly string[]): string =>
  segments.map((s) => (/[()]/.test(s) ? quotedIdLiteral(s) : nodePathRefId([s]))).join(".");

/**
 * What a projection calls each team, by its path: the label, or the id. The path is
 * written too when another team has the same id and name (#4250), or when the name
 * reads like another team written with its path. A model without such teams reads as it
 * did before.
 */
export function teamDisplayNames(report: TeamDependencyReport): Map<string, TeamDisplayName> {
  const teams = report.teams.map((team: TeamDependencyTeam) => {
    const segments = parseNodePathRefId(team.path);
    const name = team.label ?? team.id;
    const path = pathText(segments);
    return {
      key: team.path,
      idAndName: JSON.stringify([team.id, name]),
      name,
      path,
      withPath: team.label === undefined ? path : `${name} (${path})`,
      detail: team.label === undefined ? pathText(segments.slice(0, -1)) : path,
    };
  });
  return new Map(
    teams.map((team): [string, TeamDisplayName] => {
      const { key, name, withPath, detail } = team;
      // Only the other teams count: a label that is the team's own path is no one else's.
      const taken = teams.some(
        (other) =>
          other !== team &&
          (other.idAndName === team.idAndName || other.path === name || other.withPath === name),
      );
      return [key, taken ? { full: withPath, name, detail } : { full: name, name }];
    }),
  );
}
