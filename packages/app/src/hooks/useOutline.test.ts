// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import {
  Parser,
  compile,
  nodePathRefId,
  type OrganizationBlock,
  type SystemNode,
} from "@karasu-tools/core";
import { useOutline } from "./useOutline.js";
import type { ActiveView } from "../state/app-reducer.js";

afterEach(cleanup);

function setup(
  activeView: ActiveView,
  { organizations = [] as OrganizationBlock[], systems = [] as SystemNode[] } = {},
) {
  const dispatch = vi.fn<() => void>();
  const navigateViewPath = vi.fn<(path: string[]) => void>();
  const askForDetails = vi.fn<(asked: object) => void>();
  const { result } = renderHook(() =>
    useOutline({
      activeView,
      deployTree: [],
      organizations,
      resolvedSystems: systems,
      dispatch,
      navigateViewPath,
      askForDetails,
    }),
  );
  return { result, dispatch, navigateViewPath, askForDetails };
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

  it("system: drills to the row's own level", () => {
    const { systems } = Parser.parse("system Sys { service App {} }").value;
    const { result, dispatch, navigateViewPath } = setup("system", { systems });
    act(() => result.current.onActivateNode("App", ["Sys"]));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_HIGHLIGHTED_NODE",
      nodeId: "App",
      nodePath: "Sys.App",
    });
    expect(navigateViewPath).toHaveBeenCalledWith(["Sys", "App"]);
  });

  it("system: finds the row in the second of two blocks of one system (#3082)", () => {
    const { systems } = Parser.parse(
      "system S { service A {} } system S { service B { domain D {} } }",
    ).value;
    const { result, navigateViewPath } = setup("system", { systems });
    act(() => result.current.onActivateNode("D", ["S", "B"]));
    expect(navigateViewPath).toHaveBeenCalledWith(["S", "B", "D"]);
  });

  it("system: navigates to an empty path when the row is not in the tree", () => {
    const { result, navigateViewPath } = setup("system");
    act(() => result.current.onActivateNode("Unknown", []));
    expect(navigateViewPath).toHaveBeenCalledWith([]);
  });

  it("matrix: switches to the system view before drilling", () => {
    const { systems } = Parser.parse("system Sys { service App {} }").value;
    const { result, dispatch, navigateViewPath } = setup("matrix", { systems });
    act(() => result.current.onActivateNode("App", ["Sys"]));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_ACTIVE_VIEW",
      activeView: "system",
      highlightNodeId: "App",
      highlightNodePath: "Sys.App",
    });
    expect(navigateViewPath).toHaveBeenCalledWith(["Sys", "App"]);
  });

  // Every row against the tree the root view compiles to.
  it.each([
    ["Api", ["Shop"], ["Shop", "Api"]],
    ["Api", ["Admin"], ["Admin", "Api"]],
    ["Api", ["__unassigned__"], ["Api"]],
    // Below the level on screen too (#3082).
    ["Ord", ["Admin", "Api"], ["Admin", "Api", "Ord"]],
    // A usecase with no resource has no level, and shares its id with one that does.
    ["Api", ["Admin", "Api", "Ord"], ["Admin", "Api", "Ord"]],
    ["Buyer", ["Admin"], []],
    // The cards that a click opens: with something in them. Without, their parent's level.
    ["Pay", ["Admin", "Api", "Ord"], ["Admin", "Api", "Ord", "Pay"]],
    ["Card", ["Admin", "Api", "Ord", "Pay"], ["Admin", "Api", "Ord", "Pay"]],
    ["DB", ["Admin"], ["Admin", "DB"]],
    ["T", ["Admin", "DB"], ["Admin", "DB"]],
    ["Q", ["__unassigned__"], ["Q"]],
    ["Q", ["Admin"], []],
  ])("system: drills %s under %j to %j (#2935)", (nodeId, ancestors, path) => {
    const compiled = compile(
      `system Shop { client Api {} }
       system Admin { user Buyer {} database DB { table T } queue Q {} service Api { domain Ord { usecase Api {} usecase Pay { resource Card {} } } } }
       service Api {} queue Q { queue-item Job }`,
      { diagramType: "system" },
    );
    if (compiled.diagramType !== "system") throw new Error("not a system diagram");
    const { result, navigateViewPath } = setup("system", {
      systems: compiled.systems,
    });
    act(() => result.current.onActivateNode(nodeId, ancestors));
    expect(navigateViewPath).toHaveBeenCalledWith(path);
  });

  it("system: tells a top-level service from the system of its id (#4357)", () => {
    const compiled = compile(
      "system Web { service A { domain P {} } } service Web { domain A {} }",
      { diagramType: "system" },
    );
    if (compiled.diagramType !== "system") throw new Error("not a system diagram");
    const { result, dispatch, navigateViewPath } = setup("system", { systems: compiled.systems });
    act(() => result.current.onActivateNode("A", ["__unassigned__", "Web"]));
    act(() => result.current.onActivateNode("A", ["Web"]));
    expect(navigateViewPath.mock.calls).toEqual([[["__unassigned__", "Web", "A"]], [["Web", "A"]]]);
    expect(dispatch.mock.calls).toEqual([
      [{ type: "SET_HIGHLIGHTED_NODE", nodeId: "A", nodePath: "__unassigned__.Web.A" }],
      [{ type: "SET_HIGHLIGHTED_NODE", nodeId: "A", nodePath: "Web.A" }],
    ]);
  });
});

describe("useOutline — onShowDetails (#3083)", () => {
  const SYSTEMS = Parser.parse(
    "system Sys { service App { domain Ord { usecase Place {} entity Order {} } } } system Two { service App {} }",
  ).value.systems;

  // The level is the one that draws the node's card, not the node's own.
  it.each([
    ["App", ["Two"], "Two.App", []],
    ["Ord", ["Sys", "App"], "Sys.App.Ord", ["Sys", "App"]],
    ["Place", ["Sys", "App", "Ord"], "Sys.App.Ord.Place", ["Sys", "App", "Ord"]],
  ])("highlights %s under %j and asks for its details", (nodeId, ancestors, nodePath, level) => {
    const { result, dispatch, askForDetails } = setup("system", { systems: SYSTEMS });
    act(() => result.current.onShowDetails(nodeId, ancestors));
    expect(dispatch).toHaveBeenCalledWith({ type: "SET_HIGHLIGHTED_NODE", nodeId, nodePath });
    expect(askForDetails).toHaveBeenCalledWith({ nodeId, nodePath, level });
  });

  it("asks for an entity in the entity view of its domain (#4532)", () => {
    const { result, askForDetails } = setup("system", { systems: SYSTEMS });
    act(() => result.current.onShowDetails("Order", ["Sys", "App", "Ord"]));
    expect(askForDetails).toHaveBeenCalledWith({
      nodeId: "Order",
      nodePath: "Sys.App.Ord.Order",
      level: ["Sys", "App", "Ord"],
      inEntityView: true,
    });
  });

  it("matrix: goes to the system view, which has the panel", () => {
    const { result, dispatch, askForDetails } = setup("matrix", { systems: SYSTEMS });
    act(() => result.current.onShowDetails("App", ["Two"]));
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "SET_ACTIVE_VIEW", activeView: "system" }),
    );
    expect(askForDetails).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["system", "Sys", []],
    ["deploy", "unit", ["Prod"]],
    ["org", "T", ["A"]],
  ] as const)("%s: only highlights %s, which has no panel", (view, nodeId, ancestors) => {
    const { result, dispatch, askForDetails } = setup(view, { systems: SYSTEMS });
    act(() => result.current.onShowDetails(nodeId, [...ancestors]));
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(askForDetails).not.toHaveBeenCalled();
  });
});
