// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import {
  Parser,
  compile,
  nodePathRefId,
  type NodeMetadata,
  type OrganizationBlock,
  type SystemNode,
} from "@karasu-tools/core";
import { useOutline } from "./useOutline.js";
import type { ActiveView } from "../state/app-reducer.js";

afterEach(cleanup);

function setup(
  activeView: ActiveView,
  {
    systemNodeMetadata = new Map<string, NodeMetadata>(),
    systemNodeMetadataByPath = new Map<string, NodeMetadata>(),
    organizations = [] as OrganizationBlock[],
    systems = [] as SystemNode[],
  } = {},
) {
  const dispatch = vi.fn<() => void>();
  const navigateViewPath = vi.fn<(path: string[]) => void>();
  const { result } = renderHook(() =>
    useOutline({
      activeView,
      deployTree: [],
      organizations,
      resolvedSystems: systems,
      systemNodeMetadata,
      systemNodeMetadataByPath,
      dispatch,
      navigateViewPath,
    }),
  );
  return { result, dispatch, navigateViewPath };
}

describe("useOutline — onSelectNode (single click)", () => {
  it("highlights the node in the active view", () => {
    const { result, dispatch } = setup("system");
    act(() => result.current.onSelectNode("App", []));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_HIGHLIGHTED_NODE",
      nodeId: "App",
      nodePath: "App",
    });
  });

  it("system: names the row's own node, in the model's spelling (#2935)", () => {
    const { result, dispatch } = setup("system");
    act(() => result.current.onSelectNode("Api", ["Admin"]));
    act(() => result.current.onSelectNode("Ord", ["__unassigned__", "Api"]));
    expect(dispatch.mock.calls).toEqual([
      [{ type: "SET_HIGHLIGHTED_NODE", nodeId: "Api", nodePath: "Admin.Api" }],
      [{ type: "SET_HIGHLIGHTED_NODE", nodeId: "Ord", nodePath: "Api.Ord" }],
    ]);
  });

  it("org: highlights the row's own team, not the first of its id (#4237)", () => {
    const { result, dispatch } = setup("org");
    act(() => result.current.onSelectNode("T", ["B"]));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_HIGHLIGHTED_NODE",
      nodeId: "T",
      nodePath: "B.T",
    });
  });

  it("drops matrix clicks to the system view (matrix has no per-node highlight)", () => {
    const { result, dispatch } = setup("matrix");
    act(() => result.current.onSelectNode("App", []));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_ACTIVE_VIEW",
      activeView: "system",
      highlightNodeId: "App",
      highlightNodePath: "App",
    });
  });
});

describe("useOutline — onActivateNode (double click drill)", () => {
  it("deploy: selects the top-level ancestor block and highlights the node", () => {
    const { result, dispatch } = setup("deploy");
    act(() => result.current.onActivateNode("appc", ["Prod", "inner"]));
    expect(dispatch).toHaveBeenCalledWith({ type: "SET_SELECTED_DEPLOY_BLOCK", id: "Prod" });
    expect(dispatch).toHaveBeenCalledWith({ type: "SET_HIGHLIGHTED_NODE", nodeId: "appc" });
  });

  it("deploy: falls back to the node id as the block when there is no ancestor", () => {
    const { result, dispatch } = setup("deploy");
    act(() => result.current.onActivateNode("Prod", []));
    expect(dispatch).toHaveBeenCalledWith({ type: "SET_SELECTED_DEPLOY_BLOCK", id: "Prod" });
  });

  // Two organizations each have a team `T` (#4149): the row's ancestors say which.
  it.each([
    ["T", ["A"], ["A", "T"]],
    ["T", ["B"], ["B", "T"]],
    // A member has no level: its team's opens.
    ["y", ["B", "T"], ["B", "T"]],
    ["B", [], []],
  ])("org: drills %s under %j to %j", (nodeId, ancestors, path) => {
    const { organizations } = Parser.parse(
      "organization A { team T { member x {} } } organization B { team T { member y {} } }",
    ).value;
    const { result, dispatch, navigateViewPath } = setup("org", { organizations });
    act(() => result.current.onActivateNode(nodeId, ancestors));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_HIGHLIGHTED_NODE",
      nodeId,
      nodePath: nodePathRefId([...ancestors, nodeId]),
    });
    expect(navigateViewPath).toHaveBeenCalledWith(path);
  });

  it("system: opens a top-level service from the page of a service it calls (#4357)", () => {
    const compiled = compile(
      `system Shop { service Pay { domain P {} } }
       service Web { domain A {} Web -> Shop.Pay }`,
      { diagramType: "system", viewPath: ["Shop", "Pay"] },
    );
    if (compiled.diagramType !== "system") throw new Error("not a system diagram");
    const { result, navigateViewPath } = setup("system", {
      systems: compiled.systems,
      systemNodeMetadata: compiled.nodeMetadata,
      systemNodeMetadataByPath: compiled.nodeMetadataByPath,
    });
    act(() => result.current.onActivateNode("Web", ["__unassigned__"]));
    expect(navigateViewPath).toHaveBeenCalledWith(["Web"]);
  });

  it("system: drills to the row's own level", () => {
    const systemNodeMetadataByPath = new Map<string, NodeMetadata>([
      ["Sys.App", { kind: "service", viewPath: ["Sys", "App"] } as unknown as NodeMetadata],
    ]);
    const { result, dispatch, navigateViewPath } = setup("system", { systemNodeMetadataByPath });
    act(() => result.current.onActivateNode("App", ["Sys"]));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_HIGHLIGHTED_NODE",
      nodeId: "App",
      nodePath: "Sys.App",
    });
    expect(navigateViewPath).toHaveBeenCalledWith(["Sys", "App"]);
  });

  it("system: navigates to an empty path when no candidate carries a viewPath", () => {
    const { result, navigateViewPath } = setup("system");
    act(() => result.current.onActivateNode("Unknown", []));
    expect(navigateViewPath).toHaveBeenCalledWith([]);
  });

  it("matrix: switches to the system view before drilling", () => {
    const systemNodeMetadataByPath = new Map<string, NodeMetadata>([
      ["Sys.App", { kind: "service", viewPath: ["Sys", "App"] } as unknown as NodeMetadata],
    ]);
    const { result, dispatch, navigateViewPath } = setup("matrix", { systemNodeMetadataByPath });
    act(() => result.current.onActivateNode("App", ["Sys"]));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_ACTIVE_VIEW",
      activeView: "system",
      highlightNodeId: "App",
      highlightNodePath: "Sys.App",
    });
    expect(navigateViewPath).toHaveBeenCalledWith(["Sys", "App"]);
  });

  // Every row against the metadata the root view compiles to, where the entry of
  // the bare id is the client's.
  it.each([
    ["Api", ["Shop"], ["Shop", "Api"]],
    ["Api", ["Admin"], ["Admin", "Api"]],
    ["Api", ["__unassigned__"], ["Api"]],
    // A usecase has no level of its own, and shares its id with one that does.
    ["Api", ["Admin", "Api", "Ord"], ["Admin", "Api"]],
    ["Buyer", ["Admin"], []],
    // Of infra, a top-level one has a level.
    ["DB", ["Admin"], []],
    ["Q", ["__unassigned__"], ["Q"]],
    ["Q", ["Admin"], []],
  ])("system: drills %s under %j to %j (#2935)", (nodeId, ancestors, path) => {
    const compiled = compile(
      `system Shop { client Api {} }
       system Admin { user Buyer {} database DB { table T } queue Q {} service Api { domain Ord { usecase Api {} } } }
       service Api {} queue Q {}`,
      { diagramType: "system" },
    );
    if (compiled.diagramType !== "system") throw new Error("not a system diagram");
    expect(compiled.nodeMetadata.get("Api")?.kind).toBe("client");
    const { result, navigateViewPath } = setup("system", {
      systems: compiled.systems,
      systemNodeMetadata: compiled.nodeMetadata,
      systemNodeMetadataByPath: compiled.nodeMetadataByPath,
    });
    act(() => result.current.onActivateNode(nodeId, ancestors));
    expect(navigateViewPath).toHaveBeenCalledWith(path);
  });
});
