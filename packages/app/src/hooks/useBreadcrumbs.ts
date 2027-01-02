import { useMemo } from "react";
import type {
  SystemNode,
  OrganizationBlock,
  ResolvedContainerChain,
  ResolvedTeamChain,
} from "@karasu-tools/core";
import { resolveContainerChain, resolveTeamChain } from "@karasu-tools/core";
import type { BreadcrumbItem } from "../components/Breadcrumb.js";

interface UseBreadcrumbsArgs {
  resolvedSystems: SystemNode[];
  organizations: OrganizationBlock[];
  viewPath: string[];
}

interface UseBreadcrumbsResult {
  breadcrumbItems: BreadcrumbItem[];
  orgBreadcrumbItems: BreadcrumbItem[];
}

export function useBreadcrumbs({
  resolvedSystems,
  organizations,
  viewPath,
}: UseBreadcrumbsArgs): UseBreadcrumbsResult {
  const breadcrumbItems = useMemo<BreadcrumbItem[]>(() => {
    if (resolvedSystems.length === 0) return [];

    if (viewPath.length === 0) {
      // Root view: show only the active system label (not clickable)
      const system = resolvedSystems[0];
      return [{ id: system.id, label: system.label ?? system.id }];
    }

    // The path resolves through the same reader the view extraction uses
    // (#3113): a path with no system segment names a top-level node, whose
    // owning system is the "Unassigned" pseudo-system. The longest prefix that
    // resolves is shown, so a path the model has outgrown still shows its live
    // part.
    let resolved: ResolvedContainerChain | null = null;
    for (let length = viewPath.length; length > 0 && resolved === null; length--) {
      resolved = resolveContainerChain(resolvedSystems, viewPath.slice(0, length));
    }
    if (resolved === null) {
      const system = resolvedSystems.find((s) => s.id === viewPath[0]) ?? resolvedSystems[0];
      return [{ id: system.id, label: system.label ?? system.id, navigatePath: [] }];
    }

    const { ancestorChain, startIndex } = resolved;
    // Each item navigates to the prefix of the path it came from, so a path
    // without the system segment keeps navigating without it.
    const items: BreadcrumbItem[] = ancestorChain.map((node, depth) => ({
      id: node.id,
      label: node.label ?? node.id,
      // Clicking the system root goes back to the root view.
      navigatePath: depth === 0 ? [] : viewPath.slice(0, startIndex + depth),
    }));

    return items;
  }, [resolvedSystems, viewPath]);

  const orgBreadcrumbItems = useMemo<BreadcrumbItem[]>(() => {
    if (organizations.length === 0) return [];

    // The longest prefix that resolves is shown, as in the system view. The
    // root names the drilled team's organization (#4149), or the first one. A
    // path is not cut down to its organization's id alone: a team may have it too.
    let resolved: ResolvedTeamChain | null = null;
    const shortest = Math.min(viewPath.length, 2);
    for (let length = viewPath.length; length >= shortest && resolved === null; length--) {
      resolved = resolveTeamChain(organizations, viewPath.slice(0, length));
    }
    const organization = resolved?.organization ?? organizations[0];
    const root = {
      id: "__org__",
      label: organization.label ?? organization.id,
      navigatePath: [],
    };
    if (!resolved) return [root];
    const { teams, path } = resolved;
    return [
      root,
      ...teams.map((team, depth) => ({
        id: team.id,
        label: team.label ?? team.id,
        navigatePath: path.slice(0, path.length - (teams.length - 1 - depth)),
      })),
    ];
  }, [organizations, viewPath]);

  return { breadcrumbItems, orgBreadcrumbItems };
}
