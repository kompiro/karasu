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
  highlightAttribute: string;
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

/** A highlight as one value: a deploy container is lit by the id of the node it realizes. */
const spell = (id: string | null, path: string | null, attribute: string): string =>
  JSON.stringify([id, path, id === null ? null : attribute]);

/**
 * Lights the node the host names. A host knows where a node is declared, not
 * which node of the merged model that is, so the declaration is looked up here
 * (#2935); one that names no single node leaves the id alone to go by.
 */
export function useHostHighlight({
  highlight,
  highlightedNodeId,
  highlightedNodePath,
  highlightAttribute,
  appResets,
  nodeFileIndexByPath,
  orgFileIndexByPath,
  systems,
  dispatch,
}: UseHostHighlightArgs): void {
  const lit = spell(highlightedNodeId, highlightedNodePath, highlightAttribute);
  const current = useLatestRef(lit);
  const sent = useRef<{
    highlight: ViewerHostState["highlight"];
    /** What the request lights, as {@link spell} writes it. */
    lights: string;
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
    const lights = spell(nodeId, nodePath, attribute ?? "data-node-id");
    if (sent.current?.highlight === highlight && sent.current.appResets === appResets) {
      const untouched = current.current === sent.current.lights;
      if (!untouched || lights === sent.current.lights) return;
    }
    sent.current = { highlight, lights, appResets };
    // A second request for the lit node changes nothing for the effect below to see.
    seen.current = current.current === lights ? "lit" : "not yet";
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
    if (lit === sent.current.lights) seen.current = "lit";
    else if (seen.current === "lit") seen.current = "cleared";
  }, [lit]);
}
