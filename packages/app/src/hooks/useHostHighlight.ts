import { useEffect, type Dispatch } from "react";
import type { AppAction } from "../state/app-reducer.js";
import { modelPathOfDeclaration } from "../utils/node-card.js";
import type { ViewerHostState } from "../viewer/viewer-controller.js";
import { useLatestRef } from "./useLatestRef.js";

interface UseHostHighlightArgs {
  /** The host's last request (the VS Code cursor); a new value per request. */
  highlight: ViewerHostState["highlight"];
  nodeFileIndexByPath: ReadonlyMap<string, string>;
  orgFileIndexByPath: ReadonlyMap<string, string>;
  dispatch: Dispatch<AppAction>;
}

/**
 * Lights the node the host names. A host knows where a node is declared, not
 * which node of the merged model that is, so the declaration is looked up here
 * (#2935); one that names no single node leaves the id alone to go by.
 */
export function useHostHighlight({
  highlight,
  nodeFileIndexByPath,
  orgFileIndexByPath,
  dispatch,
}: UseHostHighlightArgs): void {
  // Read at the request, not a trigger: a compile that ends later must not
  // light again what the user has cleared since.
  const indexes = useLatestRef({ nodeFileIndexByPath, orgFileIndexByPath });
  useEffect(() => {
    if (!highlight) return;
    const { nodeId, attribute, declaredAt } = highlight;
    const at = indexes.current;
    const nodePath =
      declaredAt &&
      modelPathOfDeclaration(declaredAt, at.nodeFileIndexByPath, at.orgFileIndexByPath);
    dispatch({
      type: "SET_HIGHLIGHTED_NODE",
      nodeId,
      highlightAttribute: attribute,
      nodePath: nodePath ?? undefined,
    });
  }, [highlight, indexes, dispatch]);
}
