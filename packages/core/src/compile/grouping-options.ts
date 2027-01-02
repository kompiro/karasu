import { buildGroupLabelIndex, declaredGroupOrderOf } from "../renderer/group-labels.js";
import type { KrsFile } from "../types/ast.js";
import { collapsedTeamKeys, type GroupAxis } from "../types/group-key.js";
import type { CompileOptions } from "./compile-types.js";

/** What `render` needs to frame the groups of `groupBy` and fold the collapsed ones. */
export function groupingOptions(
  krsFile: KrsFile,
  groupBy: GroupAxis | undefined,
  collapsedGroups: CompileOptions["collapsedGroups"],
) {
  const declaredGroupOrder = declaredGroupOrderOf(krsFile, groupBy);
  return {
    groupBy,
    boundaryMembership: krsFile.boundaryMembership,
    scopedBoundaryMembership: krsFile.scopedBoundaryMembership,
    declaredGroupOrder,
    groupLabels: buildGroupLabelIndex(krsFile, groupBy),
    collapsedGroups:
      groupBy === "team" && collapsedGroups
        ? collapsedTeamKeys(collapsedGroups, declaredGroupOrder)
        : collapsedGroups,
  };
}
