import type { KrsFile, TeamNode } from "./ast.js";
import { boundaryScopeKey } from "./ast.js";

/** What a canvas can be grouped by. `domain` is for the tables of a `database` (#4540). */
export type GroupAxis = "team" | "boundary" | "domain";

/**
 * Group id of a *scoped* boundary on the grouping axis: the declaring scope
 * path plus the boundary id, in the same injective JSON encoding as
 * {@link boundaryScopeKey}. A scoped boundary's identity is (declaring scope,
 * id) — #2036 — so everything keyed by its group id (frame container id,
 * collapse state, stub id) must carry both dimensions (TPL-1352): a
 * bare id would fuse same-named boundaries across scopes into one collapse
 * key. Top-level boundaries keep their bare id — the flat form is one
 * model-wide declaration, so one shared collapse state is its identity.
 *
 * (A top-level boundary whose quoted id happens to spell a full JSON array
 * could collide with this space; treated as pathological and not defended.)
 */
export function scopedBoundaryGroupId(scopePath: readonly string[], boundaryId: string): string {
  return boundaryScopeKey([...scopePath, boundaryId]);
}

/**
 * The author-facing name inside a group id: the boundary id for a scoped
 * group id (the last element of its JSON encoding), the id itself otherwise.
 * Used wherever a group id is *displayed* — collapse-stub labels and the
 * frame-title fallback — so the scope qualifier never leaks into the diagram.
 */
export function displayGroupId(groupId: string): string {
  if (!groupId.startsWith("[")) return groupId;
  try {
    const parts: unknown = JSON.parse(groupId);
    if (
      Array.isArray(parts) &&
      parts.length > 0 &&
      parts.every((p): p is string => typeof p === "string")
    ) {
      return parts[parts.length - 1];
    }
  } catch {
    // Not a scoped group id — fall through to the raw id.
  }
  return groupId;
}

/**
 * The key a team is grouped, labelled and collapsed by: its full path,
 * organization first, in the encoding a scoped boundary's group id already uses
 * (`scopedBoundaryGroupId`). Two organizations can each have a team of one id,
 * so the id alone put both teams' nodes in one frame (#4237, TPL-1352).
 *
 * Used for every team, not only for the ones that share an id: a key that
 * changed when a second `T` appeared would move the first one's frame and
 * collapse state (ADR-2714). `displayGroupId` gives the team id back, and
 * leaves a bare id handed in by a caller as it is.
 */
export function teamKey(path: readonly string[]): string {
  return boundaryScopeKey(path);
}

/** The path a {@link teamKey} was built from, or `undefined` for a bare team id. */
export function teamPathOf(key: string): string[] | undefined {
  if (displayGroupId(key) === key) return undefined;
  return JSON.parse(key) as string[];
}

/** Every team of the model with its path, each before its sub-teams, in declaration order. */
export function forEachTeam(
  organizations: KrsFile["organizations"],
  visit: (team: TeamNode, path: string[]) => void,
): void {
  const walk = (teams: readonly TeamNode[], parent: readonly string[]): void => {
    for (const team of teams) {
      const path = [...parent, team.id];
      visit(team, path);
      walk(
        team.children.filter((c): c is TeamNode => c.kind === "team"),
        path,
      );
    }
  };
  for (const org of organizations) walk(org.teams, [org.id]);
}

/**
 * Whether a caller's set names the team of `key`, by the key or by its bare id.
 * An id that reads as a key itself (`team "[\"A\",\"T\"]"`) counts by its own key
 * only: in the set, that text is the team `T` of `A`.
 */
export function namesTeam(set: ReadonlySet<string>, key: string): boolean {
  const id = displayGroupId(key);
  return set.has(key) || (teamPathOf(id) === undefined && set.has(id));
}

/**
 * A caller's set of collapsed teams as the keys the canvas compares. A bare
 * team id stands for every team of that id.
 */
export function collapsedTeamKeys(
  collapsed: ReadonlySet<string>,
  declared: readonly string[],
): ReadonlySet<string> {
  const keys = new Set(collapsed);
  for (const key of declared) if (namesTeam(collapsed, key)) keys.add(key);
  return keys;
}
