import type { Diagnostic } from "../types/ast.js";
import { drawEntityView, type EntityViewModel } from "../renderer/entity-view-svg.js";
import type { ViewSlice } from "../view/view-slice.js";
import type { CompileOptions, EntityViewCompileResult } from "./compile-types.js";
import type { SystemNodeMetadata } from "./system-node-metadata.js";

/**
 * The entity view beside the usecase view of one compile (#4533), so that both
 * draw one model: a domain of an imported file has its entities, and a relation to
 * an entity of another file has its ghost card. `undefined` when `viewPath` names
 * no domain that owns entities.
 */
export function compileEntityView(
  model: EntityViewModel,
  /** The findings that hold for every canvas of the project. */
  projectDiagnostics: readonly Diagnostic[],
  {
    viewPath,
    displayMode,
    theme,
    groupBy,
    selectedFacets,
    nodeControls,
    emptyStateLabels: emptyLabels,
  }: CompileOptions,
  metadataOf: (slice: ViewSlice) => SystemNodeMetadata,
): EntityViewCompileResult | undefined {
  const diagnostics = [...projectDiagnostics];
  const drawn = drawEntityView(
    model,
    viewPath ?? [],
    { displayMode, theme, groupBy, selectedFacets, nodeControls, emptyLabels },
    diagnostics,
  );
  if (!drawn) return undefined;
  const { byId, byPath } = metadataOf(drawn.slice);
  return { svg: drawn.svg, diagnostics, nodeMetadata: byId, nodeMetadataByPath: byPath };
}
