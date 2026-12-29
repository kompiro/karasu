// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { useCrossNavigation } from "./useCrossNavigation.js";

afterEach(cleanup);

function setup({
  teamPathIndex = new Map<string, string[]>(),
  orgNodePathIndex = new Map<string, string[]>(),
  nodeFileIndexByPath = new Map<string, string>(),
} = {}) {
  const dispatch = vi.fn<() => void>();
  const navigateViewPath = vi.fn<(path: string[]) => void>();
  const { result } = renderHook(() =>
    useCrossNavigation({
      dispatch,
      teamPathIndex,
      orgNodePathIndex,
      nodeFileIndexByPath,
      navigateViewPath,
    }),
  );
  return { result, dispatch, navigateViewPath };
}

describe("useCrossNavigation", () => {
  it("handleContainerClick dispatches SET_ACTIVE_VIEW(system) with highlight", () => {
    const { result, dispatch } = setup();
    act(() => result.current.handleContainerClick("Web"));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_ACTIVE_VIEW",
      activeView: "system",
      highlightNodeId: "Web",
    });
  });

  it("handleContainerClick(null) switches to system with no highlight (#2818)", () => {
    // A container that realizes no single node (qualified or narrowed) still
    // switches views; the reducer reads `null` as "nothing to light".
    const { result, dispatch } = setup();
    act(() => result.current.handleContainerClick(null));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_ACTIVE_VIEW",
      activeView: "system",
      highlightNodeId: null,
    });
  });

  it("handleContainerClick names the one node a container realizes (#2935)", () => {
    const { result, dispatch } = setup();
    // A qualified container carries no id, only the path.
    act(() => result.current.handleContainerClick(null, "Admin.Api"));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_ACTIVE_VIEW",
      activeView: "system",
      highlightNodeId: "Api",
      highlightNodePath: "Admin.Api",
    });
  });

  it("handleDeployButtonClick dispatches SET_ACTIVE_VIEW(deploy) with highlight", () => {
    const { result, dispatch } = setup();
    act(() => result.current.handleDeployButtonClick("api"));
    // The button hands over a node id; the deploy view marks that node on the
    // container realizing it, so the jump names that attribute (#2818).
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_ACTIVE_VIEW",
      activeView: "deploy",
      highlightNodeId: "api",
      highlightAttribute: "data-realized-node-id",
    });
  });

  describe("handleTeamButtonClick", () => {
    it("dispatches SET_ACTIVE_VIEW(org) and navigates to parent when parent path is non-empty", () => {
      const teamPathIndex = new Map([["sub", ["platform"]]]);
      const { result, dispatch, navigateViewPath } = setup({ teamPathIndex });
      act(() => result.current.handleTeamButtonClick("sub"));
      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_ACTIVE_VIEW",
        activeView: "org",
        highlightNodeId: "sub",
      });
      expect(navigateViewPath).toHaveBeenCalledWith(["platform"]);
    });

    // #4237: two organizations each have a team `sub`; the button names which.
    it("navigates by the team's own path when the button carries it", () => {
      const teamPathIndex = new Map([["sub", ["A", "platform"]]]);
      const { result, dispatch, navigateViewPath } = setup({ teamPathIndex });
      act(() => result.current.handleTeamButtonClick("sub", ["B", "core", "sub"]));
      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_ACTIVE_VIEW",
        activeView: "org",
        highlightNodeId: "sub",
        highlightNodePath: "B.core.sub",
      });
      expect(navigateViewPath).toHaveBeenCalledWith(["B", "core"]);
    });

    it("dispatches only when team is at root (empty parent path)", () => {
      const teamPathIndex = new Map([["platform", []]]);
      const { result, dispatch, navigateViewPath } = setup({ teamPathIndex });
      act(() => result.current.handleTeamButtonClick("platform"));
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(navigateViewPath).not.toHaveBeenCalled();
    });

    it("treats unknown team ids as root", () => {
      const { result, navigateViewPath } = setup();
      act(() => result.current.handleTeamButtonClick("unknown"));
      expect(navigateViewPath).not.toHaveBeenCalled();
    });
  });

  it.each([
    ["a domain", "Shop.CRM.Customers", ["Shop", "CRM"], "Customers"],
    ["a node outside any system", "Parked", [], "Parked"],
    ["one with the id of a system", "__unassigned__.Mail", [], "Mail"],
    ["a domain of such a service", "__unassigned__.Mail.In", ["__unassigned__", "Mail"], "In"],
    ["an id with a dot in it", 'Shop."a.b"', ["Shop"], "a.b"],
  ])("handleGhostClick opens the level of %s (#4366)", (_name, nodePath, level, nodeId) => {
    const { result, dispatch, navigateViewPath } = setup();
    act(() => result.current.handleGhostClick(nodePath));
    expect(navigateViewPath).toHaveBeenCalledWith(level);
    expect(dispatch).toHaveBeenCalledWith({ type: "SET_HIGHLIGHTED_NODE", nodeId, nodePath });
  });

  describe("handleOwnedServiceClick", () => {
    it("navigates to resolved path when present", () => {
      const orgNodePathIndex = new Map([["api", ["Web", "api"]]]);
      const { result, dispatch, navigateViewPath } = setup({ orgNodePathIndex });
      act(() => result.current.handleOwnedServiceClick("api"));
      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_ACTIVE_VIEW",
        activeView: "system",
        highlightNodeId: "api",
        highlightNodePath: "Web.api",
      });
      expect(navigateViewPath).toHaveBeenCalledWith(["Web", "api"]);
    });

    // The button carries the reference in `nodePathRefId` form (#2819).
    it("navigates a qualified reference to the node it names", () => {
      const orgNodePathIndex = new Map([["Api", ["Shop", "Api"]]]);
      const { result, dispatch, navigateViewPath } = setup({ orgNodePathIndex });
      act(() => result.current.handleOwnedServiceClick("Shop.Api"));
      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_ACTIVE_VIEW",
        activeView: "system",
        highlightNodeId: "Api",
        highlightNodePath: "Shop.Api",
      });
      expect(navigateViewPath).toHaveBeenCalledWith(["Shop", "Api"]);
    });

    it("decodes a quoted id that carries a dot as one segment", () => {
      // `owns Shop.Api` and `owns "Shop.Api"` name different nodes: the quoted
      // one is the top-level service whose id is `Shop.Api`.
      const orgNodePathIndex = new Map([
        ["Api", ["Shop", "Api"]],
        ["Shop.Api", ["Shop.Api"]],
      ]);
      const { result, dispatch, navigateViewPath } = setup({ orgNodePathIndex });
      act(() => result.current.handleOwnedServiceClick('"Shop.Api"'));
      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_ACTIVE_VIEW",
        activeView: "system",
        highlightNodeId: "Shop.Api",
        highlightNodePath: '"Shop.Api"',
      });
      expect(navigateViewPath).toHaveBeenCalledWith(["Shop.Api"]);
    });

    it("opens the node a qualified reference names when the index holds another (#2935)", () => {
      const { result, dispatch, navigateViewPath } = setup({
        orgNodePathIndex: new Map([["Api", ["Shop", "Api"]]]),
        nodeFileIndexByPath: new Map([
          ["Shop.Api", "/shop.krs"],
          ["Admin.Api", "/admin.krs"],
        ]),
      });
      act(() => result.current.handleOwnedServiceClick("Admin.Api"));
      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_ACTIVE_VIEW",
        activeView: "system",
        highlightNodeId: "Api",
        highlightNodePath: "Admin.Api",
      });
      expect(navigateViewPath).toHaveBeenCalledWith(["Admin", "Api"]);
    });

    it("does not navigate when the indexed node is not the one the reference names", () => {
      // `Api` resolves to `Billing.Api`, which `Shop.Api` does not suffix.
      const orgNodePathIndex = new Map([["Api", ["Billing", "Api"]]]);
      const { result, dispatch, navigateViewPath } = setup({ orgNodePathIndex });
      act(() => result.current.handleOwnedServiceClick("Shop.Api"));
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(navigateViewPath).not.toHaveBeenCalled();
    });

    it("dispatches but does not navigate when id is unresolved", () => {
      const { result, dispatch, navigateViewPath } = setup();
      act(() => result.current.handleOwnedServiceClick("unknown"));
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(navigateViewPath).not.toHaveBeenCalled();
    });
  });

  it("handleDisplayModeChange dispatches SET_DISPLAY_MODE", () => {
    const { result, dispatch } = setup();
    act(() => result.current.handleDisplayModeChange("icon"));
    expect(dispatch).toHaveBeenCalledWith({ type: "SET_DISPLAY_MODE", displayMode: "icon" });
  });

  it("handleDeployBlockChange dispatches SET_SELECTED_DEPLOY_BLOCK", () => {
    const { result, dispatch } = setup();
    act(() => result.current.handleDeployBlockChange("Prod"));
    expect(dispatch).toHaveBeenCalledWith({ type: "SET_SELECTED_DEPLOY_BLOCK", id: "Prod" });
  });

  it("clearHighlight dispatches SET_HIGHLIGHTED_NODE with null", () => {
    const { result, dispatch } = setup();
    act(() => result.current.clearHighlight());
    expect(dispatch).toHaveBeenCalledWith({ type: "SET_HIGHLIGHTED_NODE", nodeId: null });
  });
});
