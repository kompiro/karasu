import { useEffect, useRef, useState, type Dispatch } from "react";
import type { SystemNode } from "@karasu-tools/core";
import type { AppAction } from "../state/app-reducer.js";
import { modelPathOfDeclaration } from "../utils/node-card.js";
import type { ViewerHostState } from "../viewer/viewer-controller.js";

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

interface Sent {
  highlight: ViewerHostState["highlight"];
  /** What the request lights, as {@link spell} writes it. */
  lights: string;
  /** See {@link UseHostHighlightArgs.appResets}. */
  appResets: number;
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
  const sent = useRef<Sent | null>(null);
  // The last of `sent` that a render has seen. Only from then on does a
  // highlight that differs say that the user cleared or replaced it.
  const [rendered, setRendered] = useState<Sent | null>(null);
  const changedByUser = useRef(false);
  // Before the effect below, so that a compile rendered together with the user's
  // change does not light the node again. What the app cleared does not count.
  useEffect(() => {
    if (
      rendered &&
      rendered === sent.current &&
      rendered.appResets === appResets &&
      lit !== rendered.lights
    ) {
      changedByUser.current = true;
    }
  }, [lit, rendered, appResets]);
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
    const lights = spell(nodeId, nodePath, attribute ?? "data-node-id");
    // A request made just after the host switched files or edited one meets the
    // model before it, so a later compile corrects the path. It must not light
    // again what the user has cleared or replaced since; what the app itself
    // cleared, it does.
    if (sent.current?.highlight === highlight) {
      if (changedByUser.current) return;
      if (sent.current.appResets === appResets && sent.current.lights === lights) return;
    }
    sent.current = { highlight, lights, appResets };
    changedByUser.current = false;
    setRendered(sent.current);
    dispatch({
      type: "SET_HIGHLIGHTED_NODE",
      nodeId,
      highlightAttribute: attribute,
      nodePath: nodePath ?? undefined,
    });
  }, [highlight, appResets, nodeFileIndexByPath, orgFileIndexByPath, systems, dispatch]);
}
