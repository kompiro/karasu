import type { EntityViewCompileResult } from "@karasu-tools/core";
import { useActiveViewData } from "../state/active-view-data.js";
import { usePreview } from "../state/preview-context.js";
import { PreviewPane } from "./PreviewPane.js";

interface EntityViewPaneProps {
  entityView: EntityViewCompileResult;
  diagramKey: string;
  fitRequest: number;
  systemIds: ReadonlySet<string>;
}

/**
 * The entity sub-mode of the system view. It goes through `PreviewPane` like every
 * other diagram (#2800), which fits it to the pane, zooms and pans it: a domain's ER
 * diagram is far wider than any pane on a real model (36,053px for Dify's
 * IdentityAccess, #2799).
 *
 * The details are those of the entity view, never the usecase view's map: a bare
 * `resource X` promoted into the usecase view has the id and the path of entity `X`,
 * so that map would answer a click on the entity with the resource's panel (TPL-2818).
 * No `onDrillDown`: an entity has no level inside.
 */
export function EntityViewPane({
  entityView,
  diagramKey,
  fitRequest,
  systemIds,
}: EntityViewPaneProps) {
  const { detailsRequest, entityFolds, onJumpToEditor, readOnly } = usePreview();
  const view = useActiveViewData();
  return (
    <PreviewPane
      diagramKey={diagramKey}
      fitRequest={fitRequest}
      className="preview-pane--entity"
      svg={entityView.svg}
      svgViewPath={view.svgViewPath}
      viewPath={view.viewPath}
      diagnostics={entityView.diagnostics}
      nodeMetadata={entityView.nodeMetadata}
      nodeMetadataByPath={entityView.nodeMetadataByPath}
      systemIds={systemIds}
      detailsRequest={detailsRequest?.inEntityView ? detailsRequest : null}
      onGhostClick={view.onGhostClick}
      onGroupToggle={entityFolds?.toggleGroup}
      highlightedNodeId={view.highlightedNodeId}
      highlightAttribute={view.highlightAttribute}
      highlightedNodePath={view.highlightedNodePath}
      onClearHighlight={view.onClearHighlight}
      onJumpToEditor={onJumpToEditor}
      readOnly={readOnly}
    />
  );
}
