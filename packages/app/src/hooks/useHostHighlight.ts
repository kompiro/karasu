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
  /**
   * How often the app itself cleared the highlight: by starting the view over
   * and by an automatic tab switch (`AppState.viewResets` + `autoSwitches`).
   */
  appResets: number;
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
  appResets,
  nodeFileIndexByPath,
  orgFileIndexByPath,
  systems,
  dispatch,
}: UseHostHighlightArgs): void {
  const current = useLatestRef({ highlightedNodeId, highlightedNodePath });
  const sent = useRef<{
    highlight: { nodeId: string | null };
    nodePath: string | null;
    appResets: number;
  } | null>(null);
  // Whether the last request is lit, and whether the user cleared or replaced it.
  // Opening a file or an automatic tab switch clears it too, which on its own
  // does not count.
  const seen = useRef<"not yet" | "lit" | "cleared">("not yet");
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
    // again what the user has cleared or replaced since; what the app itself
    // cleared, it does.
    if (sent.current?.highlight === highlight && seen.current === "cleared") return;
    const lit = current.current;
    if (sent.current?.highlight === highlight && sent.current.appResets === appResets) {
      const untouched =
        lit.highlightedNodeId === nodeId && lit.highlightedNodePath === sent.current.nodePath;
      if (!untouched || nodePath === sent.current.nodePath) return;
    }
    sent.current = { highlight, nodePath, appResets };
    // A second request for the lit node changes nothing for the effect below to see.
    const alreadyLit = lit.highlightedNodeId === nodeId && lit.highlightedNodePath === nodePath;
    seen.current = alreadyLit ? "lit" : "not yet";
    dispatch({
      type: "SET_HIGHLIGHTED_NODE",
      nodeId,
      highlightAttribute: attribute,
      nodePath: nodePath ?? undefined,
    });
  }, [highlight, appResets, nodeFileIndexByPath, orgFileIndexByPath, systems, current, dispatch]);
  // After the effect above, which by now has lit again what the app cleared.
  useEffect(() => {
    if (!sent.current) return;
    const isLit =
      highlightedNodeId === sent.current.highlight.nodeId &&
      highlightedNodePath === sent.current.nodePath;
    if (isLit) seen.current = "lit";
    else if (seen.current === "lit") seen.current = "cleared";
  }, [highlightedNodeId, highlightedNodePath]);
}
