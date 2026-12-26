import { useEffect, useRef, type Dispatch } from "react";
import type { SystemNode } from "@karasu-tools/core";
import type { AppAction } from "../state/app-reducer.js";
import { modelPathOfDeclaration } from "../utils/node-card.js";
import type { ViewerHostState } from "../viewer/viewer-controller.js";
import { useLatestRef } from "./useLatestRef.js";

interface UseHostHighlightArgs {
  /** The host's last request (the VS Code cursor); a new value per request. */
  highlight: ViewerHostState["highlight"];
  /** What is lit now. */
  highlightedNodeId: string | null;
  highlightedNodePath: string | null;
  nodeFileIndexByPath: ReadonlyMap<string, string>;
  orgFileIndexByPath: ReadonlyMap<string, string>;
  systems: readonly SystemNode[];
  dispatch: Dispatch<AppAction>;
}

/**
 * Lights the node the host names. A host knows where a node is declared, not
 * which node of the merged model that is, so the declaration is looked up here
 * (#2935); one that names no single node leaves the id alone to go by.
 */
export function useHostHighlight({
  highlight,
  highlightedNodeId,
  highlightedNodePath,
  nodeFileIndexByPath,
  orgFileIndexByPath,
  systems,
  dispatch,
}: UseHostHighlightArgs): void {
  const current = useLatestRef({ highlightedNodeId, highlightedNodePath });
  const sent = useRef<{ highlight: object; nodePath: string | null } | null>(null);
  useEffect(() => {
    if (!highlight) return;
    const { nodeId, attribute, declaredAt } = highlight;
    const nodePath =
      (declaredAt &&
        modelPathOfDeclaration(
          declaredAt,
          nodeFileIndexByPath,
          orgFileIndexByPath,
          new Set(systems.map(({ id }) => id)),
        )) ??
      null;
    // A request made just after the host switched files or edited one meets the
    // model before it, so a later compile corrects the path. It must not light
    // again what the user has cleared or replaced since.
    if (sent.current?.highlight === highlight) {
      const lit = current.current;
      const untouched =
        lit.highlightedNodeId === nodeId && lit.highlightedNodePath === sent.current.nodePath;
      if (!untouched || nodePath === sent.current.nodePath) return;
    }
    sent.current = { highlight, nodePath };
    dispatch({
      type: "SET_HIGHLIGHTED_NODE",
      nodeId,
      highlightAttribute: attribute,
      nodePath: nodePath ?? undefined,
    });
  }, [highlight, nodeFileIndexByPath, orgFileIndexByPath, systems, current, dispatch]);
}
