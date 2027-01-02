import { displayGroupId, teamKey, teamPathOf } from "../types/group-key.js";
import type { KrsFile } from "../types/ast.js";
import { nodePathRefId } from "../parser/node-path.js";
import { orgCardPath } from "../renderer/org-card.js";
import type { ResolvedStyles } from "../types/style.js";
import type { DiffedOrgView } from "../diff/org-view-diff.js";
import { buildTeamLabelIndex, declaredGroupOrderOf } from "../renderer/group-labels.js";

/** The team axis of a compared system view: both sides, read with the after side's keys. */
export interface MergedTeamSides {
  /** The after owners, plus the former owner of each removed node. */
  ownerIndex: Map<string, string>;
  /** The after labels, plus those of teams the after model no longer declares. */
  labels: Map<string, string>;
  /** Before key → after key, for a team that is under another path after. */
  movedKeys: ReadonlyMap<string, string>;
}

/**
 * The after key of each before-side team that has no team at its own path after.
 * It is the team of the same id that is new there, so a team that moved, or
 * whose organization was renamed, keeps one frame, as the org view pairs its
 * cards. A team at the same path below its organization comes first, so two
 * `Web`s of a renamed organization do not trade places. With no such team, the
 * team was removed.
 */
function pairMovedTeams(before: KrsFile, after: KrsFile): Map<string, string> {
  const beforeKeys = declaredGroupOrderOf(before, "team");
  const afterKeys = declaredGroupOrderOf(after, "team");
  const appeared = new Set(afterKeys.filter((key) => !beforeKeys.includes(key)));
  const moved = new Map<string, string>();
  const pair = (identity: (key: string) => string): void => {
    for (const key of beforeKeys) {
      if (afterKeys.includes(key) || moved.has(key)) continue;
      const next = [...appeared].find((k) => identity(k) === identity(key));
      if (next === undefined) continue;
      moved.set(key, next);
      appeared.delete(next);
    }
  };
  pair((key) => teamKey(teamPathOf(key)?.slice(1) ?? [key]));
  pair(displayGroupId);
  return moved;
}

/** The paths of what only before draws on a compared canvas: its cards, and what is no card. */
export interface RemovedKeys {
  cards: ReadonlySet<string>;
  others: readonly string[];
}

/**
 * Merge the owners and team labels of both sides. After wins; before fills in
 * the owners of the `removed` nodes and the labels of teams the after model no
 * longer declares, so a removed node's frame and chip still name its former
 * owner (#1886, #2157). A removed card never has the owner after gives its path:
 * that is another node, which took its id (#4552).
 *
 * The label guard is on declaration, not on presence in the label map, which
 * only holds teams that declare one: keying off the map would bring back a
 * deleted label for a team that still exists.
 */
export function mergeTeamSides(
  before: KrsFile,
  after: KrsFile,
  removed: RemovedKeys,
): MergedTeamSides {
  const movedKeys = pairMovedTeams(before, after);
  const ownerIndex = new Map(after.ownerTeamKeys);
  for (const card of removed.cards) ownerIndex.delete(card);
  for (const node of [...removed.cards, ...removed.others]) {
    const former = before.ownerTeamKeys.get(node);
    if (former === undefined || ownerIndex.has(node)) continue;
    ownerIndex.set(node, movedKeys.get(former) ?? former);
  }
  const labels = buildTeamLabelIndex(after);
  const declared = new Set(declaredGroupOrderOf(after, "team"));
  for (const [key, label] of buildTeamLabelIndex(before)) {
    if (!declared.has(key) && !movedKeys.has(key)) labels.set(key, label);
  }
  return { ownerIndex, labels, movedKeys };
}

/**
 * Give each removed card of a compared org level its before-side style. Without
 * it the card falls back to its bare id, which is another team's style when an
 * organization that stays has a team of that id (#4237).
 *
 * A member card removed from a team whose organization was renamed is drawn
 * under the after organization, so its before style is read at the before path
 * of the focused team. A team card carries the path of the side it is from.
 */
export function fillRemovedOrgStyles(
  styles: ResolvedStyles,
  before: ResolvedStyles,
  { slice, beforeFocusedPath }: DiffedOrgView,
): void {
  for (const node of slice.focusedTeam?.children ?? slice.teams) {
    const path = orgCardPath(node, slice);
    if (path === undefined || styles.orgNodesByPath.has(nodePathRefId(path))) continue;
    const beforePath =
      node.kind === "member" && beforeFocusedPath ? [...beforeFocusedPath, node.id] : path;
    const style = before.orgNodesByPath.get(nodePathRefId(beforePath));
    if (style !== undefined) styles.orgNodesByPath.set(nodePathRefId(path), style);
  }
}
