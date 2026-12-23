import { nodePathRefId } from "../parser/node-path.js";
import type { Diagnostic, KrsFile } from "../types/ast.js";
import type { ResolvedStyles } from "../types/style.js";
import { extractOrgView, type OrgViewSlice } from "../view/org-view-extract.js";
import { orgDrillChildren } from "./all-layers-svg.js";
import { orgAnchorOwner } from "./anchor-owner.js";
import type { AnchoredDrillCallbacks } from "./drill-down-plan.js";
import type { DisplayMode } from "./layout-types.js";
import type { RenderOrgOptions } from "./org-card.js";
import { renderOrgView } from "./org-renderer.js";

/** How the org levels are walked and drawn, for both static bundles that write them. */
export function orgDrillCallbacks(
  krsFile: KrsFile,
  styles: ResolvedStyles,
  displayMode: DisplayMode | undefined,
  diagnostics: Diagnostic[],
  options: RenderOrgOptions,
): AnchoredDrillCallbacks<OrgViewSlice> {
  return {
    getSlice: (path) => extractOrgView(krsFile.organizations, path),
    hasContent: (slice) => slice.focusedTeam !== null || slice.teams.length > 0,
    getChildren: orgDrillChildren,
    anchors: orgAnchorOwner(diagnostics),
    linkKey: (child) => nodePathRefId(child.path),
    // renderOrgView paints the legend footer on its top-level branch only,
    // so drilled team levels stay legend-free (org has no depth vocabulary).
    render: (slice, links) => renderOrgView(slice, styles, displayMode, links, options),
  };
}
