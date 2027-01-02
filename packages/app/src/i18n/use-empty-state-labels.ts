import { useContext, useMemo } from "react";
import type { EmptyStateLabels } from "@karasu-tools/core";
import { LocaleContext, translate } from "./index.js";

/**
 * Returns a memoized EmptyStateLabels object populated from the current
 * locale. Pass this to `compileProject` so core renderers can embed the
 * translated text directly into the generated SVGs.
 *
 * Falls back to English when invoked outside a `<LocaleProvider>` so that
 * hook-level tests can render without a provider wrapper.
 */
export function useEmptyStateLabels(): EmptyStateLabels {
  const ctx = useContext(LocaleContext);
  const locale = ctx?.locale ?? "en";
  return useMemo(
    () => ({
      deployTitle: translate(locale, "emptyState.deploy.title"),
      deployHint: translate(locale, "emptyState.deploy.hint"),
      deployJobBand: translate(locale, "emptyState.deploy.jobBand"),
      deployUnclassified: translate(locale, "emptyState.deploy.unclassified"),
      orgNoTeams: translate(locale, "emptyState.org.noTeams"),
      systemNoNodes: translate(locale, "emptyState.system.noNodes"),
      orgPlaceholder: translate(locale, "emptyState.org.placeholder"),
      systemNoDiagram: translate(locale, "emptyState.system.noDiagram"),
      teamDependencyNone: translate(locale, "emptyState.teamDependency.none"),
      teamDependencyUnowned: translate(locale, "emptyState.teamDependency.unowned"),
      teamDependencyOverlap: translate(locale, "emptyState.teamDependency.overlap"),
      controlExpand: translate(locale, "canvasControl.expand"),
      controlCollapse: translate(locale, "canvasControl.collapse"),
      controlEdgeList: translate(locale, "canvasControl.edgeList"),
      foldedInside: translate(locale, "canvasControl.foldedInside"),
      controlInfra: translate(locale, "canvasControl.infra"),
      controlExternal: translate(locale, "canvasControl.external"),
      controlDetails: translate(locale, "canvasControl.details"),
      controlDeploy: translate(locale, "canvasControl.deploy"),
      controlDocuments: translate(locale, "canvasControl.documents"),
      controlLinks: translate(locale, "canvasControl.links"),
      controlTeam: translate(locale, "canvasControl.team"),
    }),
    [locale],
  );
}
