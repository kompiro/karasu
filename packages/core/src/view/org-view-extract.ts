import type { OrganizationBlock, TeamNode } from "../types/ast.js";
import type { ViewPath } from "./view-slice.js";

/** @deprecated Use `ViewPath` instead. */
export type OrgViewPath = ViewPath;

export interface OrgViewSlice {
  teams: TeamNode[];
  focusedTeam: TeamNode | null;
  ancestorChain: TeamNode[];
  /**
   * The full path of each of `teams`, organization first (`["Acme", "Web"]`):
   * two organizations can each have a team of one id (#4149). Absent on a slice
   * built by hand, whose cards then carry a bare id only.
   */
  teamPaths?: ReadonlyMap<TeamNode, string[]>;
}

/** An org {@link ViewPath} resolved to its teams; see {@link resolveTeamChain}. */
export interface ResolvedTeamChain {
  organization: OrganizationBlock;
  /** The teams the path names, the focused one last. Never empty. */
  teams: TeamNode[];
  /** The focused team's full path, organization first, whichever form was given. */
  path: string[];
}

interface LocatedTeam {
  team: TeamNode;
  path: string[];
  organization: OrganizationBlock;
}

function teamChildren(team: TeamNode): TeamNode[] {
  return team.children.filter((c): c is TeamNode => c.kind === "team");
}

/** Every team with its full path, each before its descendants, as the drill walk visits them. */
function locateTeams(organizations: readonly OrganizationBlock[]): LocatedTeam[] {
  const located: LocatedTeam[] = [];
  for (const organization of organizations) {
    const walk = (teams: readonly TeamNode[], parent: string[]): void => {
      for (const team of teams) {
        const path = [...parent, team.id];
        located.push({ team, path, organization });
        walk(teamChildren(team), path);
      }
    };
    walk(organization.teams, [organization.id]);
  }
  return located;
}

function findTeamById(teams: TeamNode[], id: string): TeamNode | null {
  for (const team of teams) {
    if (team.id === id) return team;
    const found = findTeamById(teamChildren(team), id);
    if (found) return found;
  }
  return null;
}

/** The teams `ids` names from the top of `organization` down, or `null`. */
function walkTeams(organization: OrganizationBlock, ids: readonly string[]): TeamNode[] | null {
  if (ids.length === 0) return null;
  const teams: TeamNode[] = [];
  let candidates = organization.teams;
  for (const id of ids) {
    const found = candidates.find((t) => t.id === id);
    if (!found) return null;
    teams.push(found);
    candidates = teamChildren(found);
  }
  return teams;
}

/**
 * Walk an org view path to its team, or `null` when it names none.
 *
 * This is the one reader of an org path: the view extraction, the app's
 * breadcrumbs and its outline all call it. A path starts with its organization,
 * which tells two teams of one id apart (#4149). A path without one is still
 * read: each segment is a direct child of the previous team, or the first
 * descendant of that id, and the first organization that has it wins.
 */
export function resolveTeamChain(
  organizations: readonly OrganizationBlock[],
  path: ViewPath,
): ResolvedTeamChain | null {
  if (path.length === 0) return null;

  const below = organizations.flatMap((organization) => {
    const teams = walkTeams(organization, path.slice(1));
    return teams ? [{ organization, teams, path: [organization.id, ...path.slice(1)] }] : [];
  });
  // One file may hold two `organization` blocks with one id; the team may be in either.
  const named = below.find((chain) => chain.organization.id === path[0]);
  if (named) return named;

  const teams: TeamNode[] = [];
  let candidates = organizations.flatMap((org) => org.teams);
  for (const segment of path) {
    const found = candidates.find((t) => t.id === segment) ?? findTeamById(candidates, segment);
    if (!found) {
      // The organization was renamed under an open level: the level stays open
      // as long as one organization alone has the rest of the path.
      const renamed = !organizations.some((org) => org.id === path[0]);
      return renamed && below.length === 1 ? below[0] : null;
    }
    teams.push(found);
    candidates = teamChildren(found);
  }
  const focused = teams[teams.length - 1];
  const located = locateTeams(organizations).find((l) => l.team === focused);
  return located ? { organization: located.organization, teams, path: located.path } : null;
}

/**
 * The full path a bare team id stands for, for a caller that has no more than
 * the id: a `#krs-org-<id>` hash, a team chip. Where teams share an id, it is
 * the first one the drill walk writes a level for, which is the level the
 * static bundle opens for that anchor (TPL-1827, #4149). A team with nothing in
 * it has no level, so it stands for its id only when no other team does.
 */
export function buildOrgPathIndex(
  organizations: readonly OrganizationBlock[],
): Map<string, string[]> {
  const located = locateTeams(organizations);
  const index = new Map<string, string[]>();
  for (const drillable of [true, false]) {
    for (const { team, path } of located) {
      if (team.children.length > 0 === drillable && !index.has(team.id)) index.set(team.id, path);
    }
  }
  return index;
}

export function extractOrgView(organizations: OrganizationBlock[], path: ViewPath): OrgViewSlice {
  const resolved = resolveTeamChain(organizations, path);
  if (!resolved) {
    return {
      teams: organizations.flatMap((org) => org.teams),
      focusedTeam: null,
      ancestorChain: [],
      teamPaths: new Map(
        organizations.flatMap((org) => org.teams.map((team) => [team, [org.id, team.id]] as const)),
      ),
    };
  }

  const focusedTeam = resolved.teams[resolved.teams.length - 1];
  const teams = teamChildren(focusedTeam);
  return {
    teams,
    focusedTeam,
    ancestorChain: resolved.teams.slice(0, -1),
    teamPaths: new Map(teams.map((team) => [team, [...resolved.path, team.id]])),
  };
}
