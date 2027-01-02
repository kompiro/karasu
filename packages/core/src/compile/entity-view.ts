import type { Diagnostic } from "../types/ast.js";
import { entityViewOf, type EntityViewModel } from "../renderer/entity-view-svg.js";
import { ghostFramesOf } from "../renderer/ghost-fold.js";
import { nodePathRefId } from "../parser/node-path.js";
import type { ViewSlice } from "../view/view-slice.js";
import type { CompileOptions, EntityViewCompileResult } from "./compile-types.js";
import type { EntityViewFoldOptions, EntityViewFolds } from "./entity-fold-types.js";
import { MIN_FOLDED_FOREIGN_ENTITIES } from "./fold-limits.js";
import type { SystemNodeMetadata } from "./system-node-metadata.js";

/** Which frames of foreign domains are folded: with many foreign entities, all at first. */
function resolveEntityFolds(
  slice: ViewSlice,
  { opening: known, reader }: EntityViewFoldOptions,
): Omit<EntityViewFolds, "renderUnfolded"> {
  const opening = known ?? { folded: slice.ghostEntities.length >= MIN_FOLDED_FOREIGN_ENTITIES };
  const frames = ghostFramesOf(slice);
  return {
    opening,
    foldedFrames: frames
      .map(({ id }) => id)
      .filter((id) => reader?.groups?.get(id) ?? reader?.foldsAll ?? opening.folded),
    frameOf: new Map(
      frames.flatMap(({ id, members }) =>
        members.map(({ path }) => [nodePathRefId(path), id] as const),
      ),
    ),
  };
}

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
    interactive,
    emptyStateLabels: emptyLabels,
    entityViewFolds,
  }: CompileOptions,
  metadataOf: (slice: ViewSlice) => SystemNodeMetadata,
): EntityViewCompileResult | undefined {
  const diagnostics = [...projectDiagnostics];
  const view = entityViewOf(
    model,
    viewPath ?? [],
    { displayMode, theme, groupBy, selectedFacets, nodeControls, emptyLabels },
    diagnostics,
  );
  if (!view) return undefined;
  const { slice, draw } = view;
  const { byId, byPath } = metadataOf(slice);
  const result = { diagnostics, nodeMetadata: byId, nodeMetadataByPath: byPath };
  if (!entityViewFolds) return { svg: draw(), ...result };
  const folds = resolveEntityFolds(slice, entityViewFolds);
  return {
    svg: draw({ interactive, collapsedGhostFrames: new Set(folds.foldedFrames) }),
    ...result,
    folds: {
      ...folds,
      renderUnfolded: () =>
        draw({ interactive, collapsedGhostFrames: new Set(), diagnosticSink: [] }),
    },
  };
}
