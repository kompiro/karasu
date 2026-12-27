// @vitest-environment jsdom
import { StrictMode, useEffect, useReducer } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { appReducer, initialState, type AppAction } from "../state/app-reducer.js";
import { useHostHighlight } from "./useHostHighlight.js";

afterEach(cleanup);

const highlight = {
  nodeId: "Api",
  attribute: undefined,
  declaredAt: { path: { tree: "model" as const, segments: ["Api"] }, filePath: "/admin.krs" },
  seq: 1,
};
const indexOf = (path: string) => new Map([[path, "/admin.krs"]]);

const CLEAR: AppAction = { type: "SET_HIGHLIGHTED_NODE", nodeId: null };
const OPEN: AppAction = { type: "SELECT_FILE", path: "/admin.krs", content: "" };

/** The hook on the real reducer, so that what lights and what clears are the app's own. */
function setup(strict: boolean) {
  const none = { orgFileIndexByPath: new Map<string, string>(), systems: [] };
  const initialProps = {
    highlight,
    nodeFileIndexByPath: indexOf("Admin.Api"),
    /** Dispatched in the same batch as the request it comes with. */
    batched: null as AppAction | null,
  };
  let props = initialProps;
  const { result, rerender } = renderHook(
    ({ batched, ...args }: typeof initialProps) => {
      const [state, dispatch] = useReducer(appReducer, initialState);
      const { highlightedNodeId, highlightedNodePath, highlightAttribute } = state;
      useHostHighlight({
        ...args,
        ...none,
        highlightedNodeId,
        highlightedNodePath,
        highlightAttribute,
        appResets: state.viewResets + state.autoSwitches,
        dispatch,
      });
      useEffect(() => {
        if (batched) dispatch(batched);
      }, [batched]);
      return { state, dispatch };
    },
    { initialProps, wrapper: strict ? StrictMode : undefined },
  );
  return {
    lit: () => {
      const { highlightedNodeId: id, highlightedNodePath: path } = result.current.state;
      return id && (path ?? `${id} by its id`);
    },
    attribute: () => result.current.state.highlightAttribute,
    act: (action: AppAction) => act(() => result.current.dispatch(action)),
    /** Both in one commit. */
    actAndHost: (action: AppAction, next: Partial<typeof initialProps>) => {
      props = { ...props, ...next };
      act(() => {
        result.current.dispatch(action);
        rerender(props);
      });
    },
    host: (next: Partial<typeof initialProps>) => {
      props = { ...props, batched: null, ...next };
      rerender(props);
    },
  };
}

describe.each([
  ["", false],
  [" in StrictMode", true],
])("useHostHighlight%s", (_name, strict) => {
  it("lights the declared node, and follows it into the model of a later compile (#2935)", () => {
    const app = setup(strict);
    expect(app.lit()).toBe("Admin.Api");
    // The host switched to the node's own file, whose model has no system.
    app.host({ nodeFileIndexByPath: indexOf("Api") });
    expect(app.lit()).toBe("Api");
  });

  it.each<[string, AppAction, string | null]>([
    ["cleared", CLEAR, null],
    ["replaced", { type: "SET_HIGHLIGHTED_NODE", nodeId: "Api", nodePath: "Shop.Api" }, "Shop.Api"],
  ])("does not light it again once the user has %s it", (_change, action, left) => {
    const app = setup(strict);
    app.act(action);
    app.host({ nodeFileIndexByPath: indexOf("Api") });
    expect(app.lit()).toBe(left);
    // The next request does.
    app.host({ highlight: { ...highlight, seq: 2 } });
    expect(app.lit()).toBe("Api");
  });

  it("lights it again when opening the file cleared it, and corrects it after the compile (#2935)", () => {
    const app = setup(strict);
    // SELECT_FILE clears the highlight before the new file is compiled.
    app.act(OPEN);
    expect(app.lit()).toBe("Admin.Api");
    app.host({ nodeFileIndexByPath: indexOf("Api") });
    expect(app.lit()).toBe("Api");
  });

  it("lights it again when the tab switched by itself (#2935)", () => {
    const app = setup(strict);
    app.act({ type: "AUTO_SWITCH_VIEW", activeView: "org" });
    expect(app.lit()).toBe("Admin.Api");
  });

  it("does not light it again for an opened file when the user had cleared it (#2935)", () => {
    const app = setup(strict);
    app.act(CLEAR);
    app.act(OPEN);
    app.host({ nodeFileIndexByPath: indexOf("Api") });
    expect(app.lit()).toBeNull();
  });

  it("remembers the clear after a second request for the node that was lit already (#2935)", () => {
    const app = setup(strict);
    app.host({ highlight: { ...highlight, seq: 2 } });
    app.act(CLEAR);
    app.act(OPEN);
    expect(app.lit()).toBeNull();
  });

  it("remembers a clear that lands before the request is rendered (#2935)", () => {
    const app = setup(strict);
    app.act(CLEAR);
    app.host({ highlight: { ...highlight, seq: 2 }, batched: CLEAR });
    expect(app.lit()).toBeNull();
    app.act(OPEN);
    expect(app.lit()).toBeNull();
  });

  it("does not light it again when the compile is rendered together with the clear (#2935)", () => {
    const app = setup(strict);
    app.actAndHost(CLEAR, { nodeFileIndexByPath: indexOf("Api") });
    expect(app.lit()).toBeNull();
  });

  it("takes the deploy container of the same id for a replacement (#2935)", () => {
    const app = setup(strict);
    // No single node has the declaration, so the id alone is lit.
    app.host({ highlight: { ...highlight, seq: 2 }, nodeFileIndexByPath: new Map() });
    expect(app.lit()).toBe("Api by its id");
    app.act({
      type: "SET_HIGHLIGHTED_NODE",
      nodeId: "Api",
      highlightAttribute: "data-realized-node-id",
    });
    app.host({ nodeFileIndexByPath: indexOf("Admin.Api") });
    expect(app.lit()).toBe("Api by its id");
    expect(app.attribute()).toBe("data-realized-node-id");
    app.act(OPEN);
    expect(app.lit()).toBeNull();
  });
});
