// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import {
  buildHash,
  isSameHash,
  isSameTeamHash,
  parseHash,
  shareTargetToHash,
} from "./history-hash.js";
import { pathIndexStateOf } from "./history-navigation-args.js";
import { useHistoryNavigation } from "./useHistoryNavigation.js";
import { anchorId, anchorPathIndex } from "@karasu-tools/core";
import { createElement, useEffect, useLayoutEffect, useReducer, useState } from "react";
import { createRoot } from "react-dom/client";
import { appReducer, initialState, type AppAction } from "../state/app-reducer.js";
import type { FileSelectionStatus } from "./useFileSelection.js";
import { endDeepLinkRestore } from "../state/deep-link-restore.js";
import { useCrossNavigation } from "./useCrossNavigation.js";

afterEach(cleanup);

// ─── Cross-surface anchor parity (TPL-1827, docs/spec/permalink.md) ─────
// The SPA hash (`buildHash`) and the static drill-down SVG (`anchorId` in core)
// must emit the SAME `krs-<view>-<sanitizeId(id)>` grammar so a deep permalink
// is portable between the two surfaces. If these drift, a shared link resolves
// on one surface and silently falls back to root on the other.
describe("anchor parity: buildHash ↔ core anchorId", () => {
  it.each([
    ["system", "Payment"],
    ["org", "ecTeam"],
    ["system", "weird id/with.chars"],
    ["system", "編集"],
    ["org", "開発 チーム"],
    ["org", "root"],
  ])("buildHash(%s,[%s]) base matches #anchorId", (view, id) => {
    const hash = buildHash(view as "system" | "org", [id]);
    expect(hash).toBe(`#${anchorId(view, id)}`);
  });

  it("root-level system/org hashes match anchorId(view,'root')", () => {
    expect(buildHash("system", [])).toBe(`#${anchorId("system", "root")}`);
    expect(buildHash("org", [])).toBe(`#${anchorId("org", "root")}`);
  });

  // The entity sub-mode (#1907) reuses the same `anchorId("entity", <domainId>)`
  // grammar the core static bundle emits (drill-down-svg.ts), keyed by the
  // drilled domain — so the interactive hash and the static #krs-entity level
  // are one portable form.
  it.each([["Ordering"], ["weird id/with.chars"]])(
    "entity sub-mode buildHash matches #anchorId('entity', %s)",
    (id) => {
      expect(buildHash("system", [id], { entityView: true })).toBe(`#${anchorId("entity", id)}`);
    },
  );

  it("entity sub-mode falls back to the system anchor at the root (no domain drilled)", () => {
    expect(buildHash("system", [], { entityView: true })).toBe(`#${anchorId("system", "root")}`);
  });

  // Documented exception (docs/spec/permalink.md): deploy/matrix are single-level
  // whole-view tabs with a bare `#krs-<view>` token, NOT element anchors — they
  // intentionally do not share the `anchorId` leaf grammar.
  it("deploy/matrix use a bare #krs-<view> token (not the anchorId grammar)", () => {
    expect(buildHash("deploy", [])).toBe("#krs-deploy");
    expect(buildHash("matrix", [])).toBe("#krs-matrix");
    expect(buildHash("deploy", [])).not.toBe(`#${anchorId("deploy", "root")}`);
  });
});

// ─── shareTargetToHash (deep permalink → canonical hash, #1827) ────────────────
describe("shareTargetToHash", () => {
  it("maps a drilled node to #krs-<view>-<node>", () => {
    expect(shareTargetToHash({ view: "system", node: "Payment" })).toBe("#krs-system-Payment");
  });

  it("maps a view-only target to the view root", () => {
    expect(shareTargetToHash({ view: "deploy" })).toBe("#krs-deploy");
    expect(shareTargetToHash({ view: "system" })).toBe("#krs-system-root");
  });

  it("appends the highlight suffix and honors orgTree", () => {
    expect(shareTargetToHash({ view: "system", node: "Payment", highlight: "Api" })).toBe(
      "#krs-system-Payment:Api",
    );
    expect(shareTargetToHash({ view: "org", orgTree: true })).toBe("#krs-org-tree");
  });

  it("honors the entityView sub-mode flag (#1907)", () => {
    expect(shareTargetToHash({ view: "system", node: "Ordering", entityView: true })).toBe(
      "#krs-entity-Ordering",
    );
  });

  it("names the organization of a team, and opens a share made without one (#4241)", () => {
    expect(shareTargetToHash({ view: "org", node: "T", organization: "B", highlight: "y" })).toBe(
      "#krs-org-B.T:y",
    );
    expect(shareTargetToHash({ view: "org", node: "T" })).toBe("#krs-org-T");
    // An organization is part of an org target only, and only of a team's.
    expect(shareTargetToHash({ view: "system", node: "T", organization: "B" })).toBe(
      "#krs-system-T",
    );
    expect(shareTargetToHash({ view: "org", organization: "B" })).toBe("#krs-org-root");
  });

  it("round-trips back through parseHash (view + node + highlight)", () => {
    const hash = shareTargetToHash({ view: "system", node: "Payment", highlight: "Api" });
    const parsed = parseHash(hash);
    expect(parsed).toMatchObject({
      activeView: "system",
      nodeId: "Payment",
      highlightNodeId: "Api",
    });
  });
});

// ─── buildHash ────────────────────────────────────────────────────────────────

describe("buildHash", () => {
  it("returns #krs-deploy for deploy view", () => {
    expect(buildHash("deploy", [])).toBe("#krs-deploy");
  });

  it("returns root hash for system with empty viewPath", () => {
    expect(buildHash("system", [])).toBe("#krs-system-root");
  });

  it("returns root hash for org with empty viewPath", () => {
    expect(buildHash("org", [])).toBe("#krs-org-root");
  });

  it("uses last segment of viewPath for system", () => {
    expect(buildHash("system", ["Payment"])).toBe("#krs-system-Payment");
  });

  it("uses only the last segment for deep viewPath", () => {
    expect(buildHash("system", ["Payment", "EC"])).toBe("#krs-system-EC");
  });

  // #4241: a team id is unique within one organization, so the hash names both.
  it("names the organization and the team for org, whatever is between them", () => {
    expect(buildHash("org", ["Acme", "teamA"])).toBe("#krs-org-Acme.teamA");
    expect(buildHash("org", ["Acme", "backend", "teamA"])).toBe("#krs-org-Acme.teamA");
    expect(buildHash("org", ["x.y", "a/b"])).toBe("#krs-org-x_y.a_b");
    expect(buildHash("org", ["Acme", "tree"])).toBe("#krs-org-Acme.tree");
  });

  // `T` in `x/y` and in `x_y` share `x_y.T`, which opens the top level.
  it("writes the older form when only that one opens the team", () => {
    const orgPaths = new Map([
      ["T", ["x/y", "T"]],
      ["x_y.T", []],
      ["U", ["x/y", "U"]],
      ["x_y.U", ["x/y", "U"]],
      ["x_y.tree", []],
      ["tree", ["x/y", "tree"]],
    ]);
    const written = (path: string[]) => buildHash("org", path, { orgPaths });
    expect(written(["x/y", "T"])).toBe("#krs-org-T");
    expect(written(["x_y", "T"])).toBe("#krs-org-x_y.T");
    expect(written(["x/y", "U"])).toBe("#krs-org-x_y.U");
    // `#krs-org-tree` is Tree View.
    expect(written(["x/y", "tree"])).toBe("#krs-org-x_y.tree");
  });

  it("writes the older form for a team without its organization", () => {
    expect(buildHash("org", ["teamA"])).toBe("#krs-org-teamA");
  });

  it("sanitizes special characters in nodeId", () => {
    expect(buildHash("system", ["my service"])).toBe("#krs-system-my_service");
  });

  it("returns #krs-matrix for matrix view", () => {
    expect(buildHash("matrix", [])).toBe("#krs-matrix");
  });

  it("ignores viewPath for matrix view (matrix has no drill-down)", () => {
    expect(buildHash("matrix", ["ignored"])).toBe("#krs-matrix");
  });

  it("appends :highlightNodeId to matrix hash when provided", () => {
    expect(buildHash("matrix", [], { highlight: "OrderTable" })).toBe("#krs-matrix:OrderTable");
  });

  it("returns #krs-org-tree when isOrgTreeView is true", () => {
    expect(buildHash("org", [], { orgTree: true })).toBe("#krs-org-tree");
  });

  it("ignores isOrgTreeView when activeView is not org", () => {
    expect(buildHash("system", [], { orgTree: true })).toBe("#krs-system-root");
  });

  it("appends :highlightNodeId to deploy hash when provided", () => {
    expect(buildHash("deploy", [], { highlight: "ECommerce" })).toBe("#krs-deploy:ECommerce");
  });

  it("appends :highlightNodeId to org root hash when provided", () => {
    expect(buildHash("org", [], { highlight: "ecTeam" })).toBe("#krs-org-root:ecTeam");
  });

  it("appends :highlightNodeId to system hash when provided", () => {
    expect(buildHash("system", ["Payment"], { highlight: "SomeNode" })).toBe(
      "#krs-system-Payment:SomeNode",
    );
  });

  it("omits colon when highlightNodeId is null", () => {
    expect(buildHash("deploy", [], { highlight: null })).toBe("#krs-deploy");
  });

  it("omits colon when highlightNodeId is undefined", () => {
    expect(buildHash("deploy", [], { highlight: undefined })).toBe("#krs-deploy");
  });

  it("appends ?file= when filePath is provided (Issue #811)", () => {
    expect(buildHash("system", [], { file: "/projects/p/before.krs" })).toBe(
      "#krs-system-root?file=%2Fprojects%2Fp%2Fbefore.krs",
    );
  });

  it("combines highlight and file segments", () => {
    expect(buildHash("deploy", [], { highlight: "ECommerce", file: "/p/index.krs" })).toBe(
      "#krs-deploy:ECommerce?file=%2Fp%2Findex.krs",
    );
  });
});

// ─── parseHash ────────────────────────────────────────────────────────────────

describe("parseHash", () => {
  it("parses #krs-deploy", () => {
    expect(parseHash("#krs-deploy")).toEqual({
      activeView: "deploy",
      nodeId: null,
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: null,
      filePath: null,
    });
  });

  it("parses #krs-system-root", () => {
    expect(parseHash("#krs-system-root")).toEqual({
      activeView: "system",
      nodeId: null,
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: null,
      filePath: null,
    });
  });

  it("parses #krs-org-root", () => {
    expect(parseHash("#krs-org-root")).toEqual({
      activeView: "org",
      nodeId: null,
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: null,
      filePath: null,
    });
  });

  it("parses #krs-system-Payment", () => {
    expect(parseHash("#krs-system-Payment")).toEqual({
      activeView: "system",
      nodeId: "Payment",
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: null,
      filePath: null,
    });
  });

  it("parses #krs-entity-<domain> as system view with the entity sub-mode on (#1907)", () => {
    expect(parseHash("#krs-entity-Ordering")).toEqual({
      activeView: "system",
      nodeId: "Ordering",
      isOrgTreeView: false,
      isEntityView: true,
      highlightNodeId: null,
      filePath: null,
    });
  });

  it("round-trips the entity sub-mode through buildHash → parseHash", () => {
    const hash = buildHash("system", ["Ordering"], { entityView: true });
    const parsed = parseHash(hash);
    expect(parsed?.activeView).toBe("system");
    expect(parsed?.nodeId).toBe("Ordering");
    expect(parsed?.isEntityView).toBe(true);
  });

  it("parses #krs-org-backend", () => {
    expect(parseHash("#krs-org-backend")).toEqual({
      activeView: "org",
      nodeId: "backend",
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: null,
      filePath: null,
    });
  });

  it("parses #krs-matrix as matrix view (no nodeId, no tree-view)", () => {
    expect(parseHash("#krs-matrix")).toEqual({
      activeView: "matrix",
      nodeId: null,
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: null,
      filePath: null,
    });
  });

  it("parses #krs-matrix:OrderTable with highlight suffix", () => {
    expect(parseHash("#krs-matrix:OrderTable")).toEqual({
      activeView: "matrix",
      nodeId: null,
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: "OrderTable",
      filePath: null,
    });
  });

  it("parses #krs-matrix?file=... with file suffix", () => {
    expect(parseHash("#krs-matrix?file=%2Fp%2Findex.krs")).toEqual({
      activeView: "matrix",
      nodeId: null,
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: null,
      filePath: "/p/index.krs",
    });
  });

  it("round-trips matrix view through buildHash → parseHash", () => {
    expect(parseHash(buildHash("matrix", []))).toEqual({
      activeView: "matrix",
      nodeId: null,
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: null,
      filePath: null,
    });
  });

  it("parses #krs-org-tree as org Tree View mode", () => {
    expect(parseHash("#krs-org-tree")).toEqual({
      activeView: "org",
      nodeId: null,
      isOrgTreeView: true,
      isEntityView: false,
      highlightNodeId: null,
      filePath: null,
    });
  });

  it("parses #krs-deploy:ECommerce and extracts highlightNodeId", () => {
    expect(parseHash("#krs-deploy:ECommerce")).toEqual({
      activeView: "deploy",
      nodeId: null,
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: "ECommerce",
      filePath: null,
    });
  });

  it("parses #krs-org-root:ecTeam and extracts highlightNodeId", () => {
    expect(parseHash("#krs-org-root:ecTeam")).toEqual({
      activeView: "org",
      nodeId: null,
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: "ecTeam",
      filePath: null,
    });
  });

  it("parses #krs-system-Payment:SomeNode and extracts both nodeId and highlightNodeId", () => {
    expect(parseHash("#krs-system-Payment:SomeNode")).toEqual({
      activeView: "system",
      nodeId: "Payment",
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: "SomeNode",
      filePath: null,
    });
  });

  it("returns null for empty string", () => {
    expect(parseHash("")).toBeNull();
  });

  it("returns null for unrelated hash", () => {
    expect(parseHash("#other-section")).toBeNull();
  });

  it("returns null for partial match", () => {
    expect(parseHash("#krs-system")).toBeNull();
  });

  it("extracts filePath from the ?file= suffix (Issue #811)", () => {
    expect(parseHash("#krs-system-root?file=%2Fp%2Fbefore.krs")).toEqual({
      activeView: "system",
      nodeId: null,
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: null,
      filePath: "/p/before.krs",
    });
  });

  it("decodes filePath together with a highlightNodeId", () => {
    expect(parseHash("#krs-deploy:ECommerce?file=%2Fp%2Findex.krs")).toEqual({
      activeView: "deploy",
      nodeId: null,
      isOrgTreeView: false,
      isEntityView: false,
      highlightNodeId: "ECommerce",
      filePath: "/p/index.krs",
    });
  });
});

// ─── Non-ASCII ids (#4138, docs/spec/permalink.md) ────────────────────────────
// A browser returns the non-ASCII characters of `location.hash` percent-encoded.

describe("a hash with a non-ASCII id (#4138)", () => {
  it("reads the browser's encoded form and the plain form alike", () => {
    for (const hash of ["#krs-system-編集:受付", encodeURI("#krs-system-編集:受付")]) {
      expect(parseHash(hash)).toMatchObject({
        activeView: "system",
        nodeId: "編集",
        highlightNodeId: "受付",
      });
    }
    expect(parseHash(encodeURI("#krs-org-開発"))?.nodeId).toBe("開発");
    expect(parseHash(encodeURI("#krs-entity-注文"))).toMatchObject({
      nodeId: "注文",
      isEntityView: true,
    });
  });

  it("does not read an encoded separator as one", () => {
    expect(parseHash("#krs-deploy:a%3Ab%3Fc?file=%2Findex.krs")).toMatchObject({
      highlightNodeId: "a:b?c",
      filePath: "/index.krs",
    });
  });

  it("keeps a % that starts no valid sequence instead of throwing", () => {
    for (const id of ["%", "%zz", "%E7%B7", "%FF"]) {
      expect(parseHash(`#krs-system-${id}`)?.nodeId).toBe(id);
    }
  });

  it.each(["100%41", "50%", "支払い?", "x?file=/p/other.krs"])(
    "round-trips the highlight %j next to a file",
    (highlight) => {
      const hash = buildHash("system", [], { highlight, file: "/index.krs" });
      for (const read of [hash, new URL(hash, "https://karasu.example/").hash]) {
        expect(parseHash(read)).toMatchObject({
          highlightNodeId: highlight,
          filePath: "/index.krs",
        });
      }
    },
  );

  it("anchorPathIndex answers to the anchor form, and opens the top level for a shared one", () => {
    const index = new Map([
      ["受注・発注", ["Web", "受注・発注"]],
      ["order_svc", ["order_svc"]],
    ]);
    // `order/svc` is a usecase: in no index, but it shares `order_svc`.
    const found = anchorPathIndex(index, ["受注・発注", "order_svc", "order/svc"]);
    expect(Object.fromEntries(found)).toEqual({
      受注_発注: ["Web", "受注・発注"],
      "受注・発注": ["Web", "受注・発注"],
      order_svc: [],
    });
  });

  it("isSameTeamHash reads the two forms of a team's hash as one place (#4241)", () => {
    const paths = new Map([
      ["T", ["A", "T"]],
      ["A.T", ["A", "T"]],
      ["B.T", ["B", "T"]],
      ["shared", []],
      ["also-shared", []],
    ]);
    const same = (a: string, b: string, index: typeof paths | undefined = paths) =>
      isSameTeamHash(a, b, index);
    expect(same("#krs-org-T", "#krs-org-A.T")).toBe(true);
    expect(same("#krs-org-T:x?file=/i.krs", "#krs-org-A.T:x?file=/i.krs")).toBe(true);
    // Either form as a browser returns it: a non-ASCII id percent-encoded.
    const ja = new Map([
      ["企画", ["営業", "企画"]],
      ["営業.企画", ["営業", "企画"]],
    ]);
    for (const older of ["#krs-org-企画", encodeURI("#krs-org-企画")]) {
      for (const written of ["#krs-org-営業.企画", encodeURI("#krs-org-営業.企画")]) {
        expect(same(older, written, ja)).toBe(true);
      }
    }
    expect(same("#krs-org-T", "#krs-org-B.T")).toBe(false);
    expect(same("#krs-org-T", "#krs-org-A.T:x")).toBe(false);
    expect(same("#krs-org-T?file=/i.krs", "#krs-org-A.T?file=/j.krs")).toBe(false);
    // Neither a hash that names no team nor another view is the same place.
    expect(same("#krs-org-shared", "#krs-org-also-shared")).toBe(false);
    expect(same("#krs-org-root", "#krs-org-tree")).toBe(false);
    expect(same("#krs-org-T", "#krs-org-A.T", new Map())).toBe(false);
    expect(same("#krs-system-T", "#krs-org-A.T")).toBe(false);
    expect(same("#s=abc", "#krs-org-A.T")).toBe(false);
  });

  it("isSameHash compares what the two hashes name", () => {
    expect(isSameHash(encodeURI("#krs-system-編集"), "#krs-system-編集")).toBe(true);
    expect(isSameHash("#krs-system-%e7%b7%a8", "#krs-system-%E7%B7%A8")).toBe(true);
    expect(isSameHash(encodeURI("#krs-system-編集"), "#krs-system-公開")).toBe(false);
    // `+` is a space in `?file=`, so these open `/a b.krs` and `/a+b.krs`.
    expect(isSameHash("#krs-deploy?file=/a+b.krs", "#krs-deploy?file=/a%2Bb.krs")).toBe(false);
    // An encoded `:` is part of the id (node `A:B`); a literal one starts the
    // highlight (node `A`, highlight `B`).
    expect(isSameHash("#krs-system-A%3AB", "#krs-system-A:B")).toBe(false);
    expect(isSameHash("#krs-system-A%3FB", "#krs-system-A?B")).toBe(false);
    expect(isSameHash("#s=abc", "#s=abc")).toBe(true);
    expect(isSameHash("#s=abc", "#s=abd")).toBe(false);
  });
});

// ─── useHistoryNavigation ─────────────────────────────────────────────────────

function makeDispatch() {
  return vi.fn<() => void>();
}

/** The `type` of every action `dispatch` received, in order. */
function dispatchedTypes(dispatch: ReturnType<typeof makeDispatch>): string[] {
  return (dispatch.mock.calls as unknown as [{ type: string }][]).map(([action]) => action.type);
}

function makeOptions(overrides: Partial<Parameters<typeof useHistoryNavigation>[0]> = {}) {
  return {
    activeView: "system" as const,
    viewPath: [] as string[],
    // Default null — most tests cover hash structure independently of the file
    // segment. Specific file/history tests override below.
    currentFilePath: null as string | null,
    nodePathIndex: new Map<string, string[]>(),
    dispatch: makeDispatch(),
    isOrgTreeView: false,
    setIsOrgTreeView: vi.fn<() => void>(),
    isEntityView: false,
    setIsEntityView: vi.fn<() => void>(),
    highlightedNodeId: null as string | null,
    ...overrides,
  };
}

/**
 * For a test that starts with an empty index and swaps in a filled one when the
 * opened file's compile lands. The hook takes the state and not the size as the
 * signal: `current` with an empty index is a model with nothing to drill into (#3285).
 */
const compiledWith = (index: Map<string, string[]>) =>
  index.size > 0 ? ("current" as const) : ("compiling" as const);

/**
 * The hook on the real `appReducer`, with a node-path index that is empty
 * until a file is loaded. With `withSeed` the index fills in the seed's own
 * render; without it, only after `indexNow()` (a model compiled a render
 * later). An empty `index` is a model with nothing to drill into. With `switches`
 * the app has a tab to choose for the file, from `switchNow()` on.
 */
function renderWithReducer(
  withSeed: boolean,
  index: Map<string, string[]> = new Map([["A", ["A"]]]),
  anchorIds?: readonly string[],
  switches = false,
) {
  let indexed = false;
  let switchDue = false;
  const hook = renderHook(() => {
    const [state, dispatch] = useReducer(appReducer, initialState);
    const compiled = state.currentFilePath !== null && (withSeed || indexed);
    const nodePathIndex = compiled ? index : new Map<string, string[]>();
    useHistoryNavigation(
      makeOptions({
        dispatch,
        nodePathIndex: anchorIds ? anchorPathIndex(nodePathIndex, anchorIds) : nodePathIndex,
        pathIndexState: compiled ? "current" : "compiling",
        autoSwitches: state.autoSwitches,
        tabSettled: !switches || state.autoSwitches > 0,
        activeView: state.activeView,
        viewPath: state.viewPath,
        currentFilePath: state.currentFilePath,
        highlightedNodeId: state.highlightedNodeId,
      }),
    );
    // Declared after the hook, as `useAutoSwitchView` is in the app.
    useEffect(() => {
      if (switchDue && state.autoSwitches === 0 && state.activeView === "system")
        dispatch({ type: "AUTO_SWITCH_VIEW", activeView: "deploy" });
    });
    return { state, dispatch };
  });
  return {
    ...hook,
    indexNow: () => {
      indexed = true;
    },
    switchNow: () => {
      switchDue = true;
    },
    /** The app's switch and the index land in one commit, as two compiles in a batch do. */
    switchWithIndex: async () => {
      await act(async () => {
        indexed = true;
        hook.result.current.dispatch({ type: "AUTO_SWITCH_VIEW", activeView: "deploy" });
      });
    },
  };
}

describe("useHistoryNavigation", () => {
  beforeEach(() => {
    // Reset hash before each test
    history.replaceState(null, "", "/");
  });

  describe("initial mount — no hash", () => {
    it("sets initial hash via replaceState when no hash is present", () => {
      const opts = makeOptions();
      renderHook(() => useHistoryNavigation(opts));
      expect(location.hash).toBe("#krs-system-root");
    });
  });

  describe("initial mount — with hash", () => {
    it("dispatches SET_VIEW_PATH([]) when hash is root", () => {
      history.replaceState(null, "", "#krs-system-root");
      const dispatch = makeDispatch();
      renderHook(() => useHistoryNavigation(makeOptions({ dispatch })));
      expect(dispatch).toHaveBeenCalledWith({ type: "SET_VIEW_PATH", path: [] });
    });

    it("dispatches SET_ACTIVE_VIEW when hash activeView differs", () => {
      history.replaceState(null, "", "#krs-org-root");
      const dispatch = makeDispatch();
      renderHook(() => useHistoryNavigation(makeOptions({ dispatch, activeView: "system" })));
      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_ACTIVE_VIEW",
        activeView: "org",
        highlightNodeId: null,
        highlightAttribute: "data-node-id",
      });
    });

    // #2818: the hash carries no id space, so restoration names the attribute
    // by view. A deploy `:<highlight>` is what the deploy-jump button and a
    // share link write, a node id, which the deploy view marks on the
    // realizing container.
    it("restores a deploy hash highlight on data-realized-node-id", () => {
      history.replaceState(null, "", "#krs-deploy:ECommerce");
      const dispatch = makeDispatch();
      renderHook(() => useHistoryNavigation(makeOptions({ dispatch, activeView: "system" })));
      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_ACTIVE_VIEW",
        activeView: "deploy",
        highlightNodeId: "ECommerce",
        highlightAttribute: "data-realized-node-id",
      });
    });
  });

  describe("pendingNodeId resolution", () => {
    it("resolves pending nodeId when nodePathIndex becomes available", async () => {
      history.replaceState(null, "", "#krs-system-EC");
      const dispatch = makeDispatch();
      let nodePathIndex = new Map<string, string[]>();

      const { rerender } = renderHook(() =>
        useHistoryNavigation(
          makeOptions({ dispatch, nodePathIndex, pathIndexState: compiledWith(nodePathIndex) }),
        ),
      );

      // nodePathIndex empty — no SET_VIEW_PATH yet (except for pending)
      dispatch.mockClear();

      // nodePathIndex now has data
      nodePathIndex = new Map([["EC", ["Payment", "EC"]]]);
      await act(async () => {
        rerender();
      });

      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_VIEW_PATH",
        path: ["Payment", "EC"],
      });
    });

    it("resolves pending org team nodeId via orgPathIndex on initial mount", async () => {
      history.replaceState(null, "", "#krs-org-platform-team");
      const dispatch = makeDispatch();
      let orgPathIndex = new Map<string, string[]>();

      const { rerender } = renderHook(() =>
        useHistoryNavigation(
          makeOptions({
            dispatch,
            activeView: "org",
            orgPathIndex,
            pathIndexState: compiledWith(orgPathIndex),
          }),
        ),
      );

      dispatch.mockClear();

      // orgPathIndex now has data
      orgPathIndex = new Map([["platform-team", ["platform-team"]]]);
      await act(async () => {
        rerender();
      });

      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_VIEW_PATH",
        path: ["platform-team"],
      });
    });

    it("falls back to root view when nodePathIndex does not contain the key", async () => {
      history.replaceState(null, "", "#krs-system-Unknown");
      const dispatch = makeDispatch();
      let nodePathIndex = new Map<string, string[]>();

      const { rerender } = renderHook(() =>
        useHistoryNavigation(
          makeOptions({ dispatch, nodePathIndex, pathIndexState: compiledWith(nodePathIndex) }),
        ),
      );

      dispatch.mockClear();

      nodePathIndex = new Map([["Other", ["Other"]]]);
      await act(async () => {
        rerender();
      });

      expect(dispatch).toHaveBeenCalledWith({ type: "SET_VIEW_PATH", path: [] });
    });
  });

  // Regression for #1842: on a shared open, the project-seed effect's
  // SELECT_FILE → VIEW_RESET runs after effect ① and wipes the highlight it
  // dispatched on mount. Effect ② must re-apply the highlight once the
  // opened file's compile has settled (which is after that reset).
  // The growing index simulates the seed having loaded the file content.
  // #3208: on a cold boot the seed's SELECT_FILE spreads VIEW_RESET
  // (`activeView: "system"`) after effect ① restored the tab, so a Deploy /
  // Org / CRUD hash landed on System. Effect ② re-applies the view, like the
  // node and highlight (TPL-1842).
  describe("pending view restoration (#3208)", () => {
    it.each([
      ["#krs-deploy", "deploy"],
      ["#krs-org-root", "org"],
      ["#krs-matrix", "matrix"],
    ] as const)("re-applies %s once the index populates", async (hash, view) => {
      history.replaceState(null, "", hash);
      const dispatch = makeDispatch();
      let nodePathIndex = new Map<string, string[]>();

      const { rerender } = renderHook(() =>
        useHistoryNavigation(
          makeOptions({ dispatch, nodePathIndex, pathIndexState: compiledWith(nodePathIndex) }),
        ),
      );

      // Effect ① restored the tab; the seed's VIEW_RESET (not modeled here)
      // then wipes it. Only the deferred re-application is asserted.
      dispatch.mockClear();

      nodePathIndex = new Map([["Payment", ["Payment"]]]);
      await act(async () => {
        rerender();
      });

      expect(dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: "SET_ACTIVE_VIEW", activeView: view }),
      );
    });

    it("does not re-apply before the index is ready, nor more than once", async () => {
      history.replaceState(null, "", "#krs-deploy");
      const dispatch = makeDispatch();
      let nodePathIndex = new Map<string, string[]>();

      const { rerender } = renderHook(() =>
        useHistoryNavigation(
          makeOptions({ dispatch, nodePathIndex, pathIndexState: compiledWith(nodePathIndex) }),
        ),
      );
      dispatch.mockClear();

      // Still compiling: re-applying now would land before the seed's reset.
      await act(async () => {
        rerender();
      });
      expect(dispatch).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: "SET_ACTIVE_VIEW" }),
      );

      nodePathIndex = new Map([["Payment", ["Payment"]]]);
      await act(async () => {
        rerender();
      });
      nodePathIndex = new Map([
        ["Payment", ["Payment"]],
        ["Api", ["Api"]],
      ]);
      await act(async () => {
        rerender();
      });
      expect(dispatchedTypes(dispatch).filter((t) => t === "SET_ACTIVE_VIEW")).toHaveLength(1);
    });

    it("applies the view before the org drill it resolves", async () => {
      history.replaceState(null, "", "#krs-org-backend");
      const dispatch = makeDispatch();
      let orgPathIndex = new Map<string, string[]>();

      const { rerender } = renderHook(() =>
        useHistoryNavigation(
          makeOptions({ dispatch, orgPathIndex, pathIndexState: compiledWith(orgPathIndex) }),
        ),
      );
      dispatch.mockClear();

      orgPathIndex = new Map([["backend", ["eng", "backend"]]]);
      await act(async () => {
        rerender();
      });

      const types = dispatchedTypes(dispatch);
      expect(types.indexOf("SET_ACTIVE_VIEW")).toBeGreaterThanOrEqual(0);
      expect(types.indexOf("SET_ACTIVE_VIEW")).toBeLessThan(types.indexOf("SET_VIEW_PATH"));
      expect(dispatch).toHaveBeenCalledWith({ type: "SET_VIEW_PATH", path: ["eng", "backend"] });
    });

    it("carries the hash's highlight with the re-applied view", async () => {
      history.replaceState(null, "", "#krs-deploy:ECommerce");
      const dispatch = makeDispatch();
      let nodePathIndex = new Map<string, string[]>();

      const { rerender } = renderHook(() =>
        useHistoryNavigation(
          makeOptions({ dispatch, nodePathIndex, pathIndexState: compiledWith(nodePathIndex) }),
        ),
      );
      dispatch.mockClear();

      nodePathIndex = new Map([["ECommerce", ["ECommerce"]]]);
      await act(async () => {
        rerender();
      });

      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_ACTIVE_VIEW",
        activeView: "deploy",
        highlightNodeId: "ECommerce",
        highlightAttribute: "data-realized-node-id",
      });
    });

    it("leaves a system hash alone: the reset already lands on System", async () => {
      history.replaceState(null, "", "#krs-system-root");
      const dispatch = makeDispatch();
      let nodePathIndex = new Map<string, string[]>();

      const { rerender } = renderHook(() =>
        useHistoryNavigation(
          makeOptions({ dispatch, nodePathIndex, pathIndexState: compiledWith(nodePathIndex) }),
        ),
      );
      dispatch.mockClear();

      nodePathIndex = new Map([["Payment", ["Payment"]]]);
      await act(async () => {
        rerender();
      });
      expect(dispatch).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: "SET_ACTIVE_VIEW" }),
      );
    });

    // With the real reducer: the seed's SELECT_FILE resets the view, effect ②
    // re-applies it. The commit in between still holds `system`; writing it
    // and then pushing the restored hash left a System entry right behind
    // the deep link, so Back landed on System.
    it.each([
      ["in the seed's render", true],
      ["a render after the seed", false],
    ])(
      "re-applies the view without adding a history entry when the index fills %s",
      async (_when, withSeed) => {
        history.replaceState(null, "", "#krs-deploy?file=%2Findex.krs");
        let indexed = false;
        const { result, rerender } = renderHook(() => {
          const [state, dispatch] = useReducer(appReducer, initialState);
          const nodePathIndex =
            state.fileContent && (withSeed || indexed)
              ? new Map([["A", ["A"]]])
              : new Map<string, string[]>();
          useHistoryNavigation(
            makeOptions({
              dispatch,
              nodePathIndex,
              pathIndexState: compiledWith(nodePathIndex),
              activeView: state.activeView,
              viewPath: state.viewPath,
              currentFilePath: state.currentFilePath,
              highlightedNodeId: state.highlightedNodeId,
            }),
          );
          return { state, dispatch };
        });
        // Only what the seed and the restoration write; the mount's own writes are not this fix's.
        const pushState = vi.spyOn(history, "pushState");
        const replaceState = vi.spyOn(history, "replaceState");
        pushState.mockClear();
        replaceState.mockClear();

        await act(async () => {
          result.current.dispatch({
            type: "SELECT_FILE",
            path: "/index.krs",
            content: "system S {\n  service A {}\n}\n",
          });
        });
        indexed = true;
        await act(async () => {
          rerender();
        });

        expect(result.current.state.activeView).toBe("deploy");
        expect(pushState).not.toHaveBeenCalled();
        expect(replaceState.mock.calls.at(-1)?.[2]).toBe("#krs-deploy?file=%2Findex.krs");
        expect(location.hash).toBe("#krs-deploy?file=%2Findex.krs");
        pushState.mockRestore();
        replaceState.mockRestore();
      },
    );
  });

  // #3284: from mount until the restored state commits, effect ③ sees
  // pre-restore states (the mount's `system` root, the seed's reset, the
  // commit before effect ②'s dispatches land). Pushing any of them put an
  // entry between the deep link and the page that linked to it.
  describe("a cold boot on a deep link adds no history entry (#3284)", () => {
    it.each([
      ["#krs-deploy?file=%2Findex.krs", true],
      ["#krs-deploy?file=%2Findex.krs", false],
      ["#krs-system-A?file=%2Findex.krs", true],
      ["#krs-system-A?file=%2Findex.krs", false],
      ["#krs-system-root:A?file=%2Findex.krs", true],
      ["#krs-system-A:A?file=%2Findex.krs", false],
      ["#krs-system-A", true],
      ["#krs-system-root?file=%2Findex.krs", true],
    ])("%s (index fills in the seed's render: %s)", async (hash, withSeed) => {
      history.replaceState(null, "", hash);
      const pushState = vi.spyOn(history, "pushState");
      const { result, rerender, indexNow } = renderWithReducer(withSeed);

      await act(async () => {
        result.current.dispatch({
          type: "SELECT_FILE",
          path: "/index.krs",
          content: "system S {\n  service A {}\n}\n",
        });
      });
      indexNow();
      await act(async () => {
        rerender();
      });

      expect(pushState).not.toHaveBeenCalled();
      // The entry the link opened now holds the restored state.
      const expected = hash.includes("?") ? hash : `${hash}?file=%2Findex.krs`;
      expect(location.hash).toBe(expected);

      // Once restored, the user's navigation pushes again.
      await act(async () => {
        result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "org" });
      });
      expect(pushState).toHaveBeenCalledTimes(1);
      expect(pushState.mock.calls[0]?.[2]).toBe("#krs-org-root?file=%2Findex.krs");
      pushState.mockRestore();
    });

    it("pushes the first navigation after a boot with the index ready at mount", async () => {
      // Memory / Serve mode: no deferral is pending, so the restoration
      // settles as soon as the file is in.
      history.replaceState(null, "", "#krs-system-root?file=%2Findex.krs");
      const pushState = vi.spyOn(history, "pushState");
      const { result } = renderWithReducer(true);
      await act(async () => {
        result.current.dispatch({
          type: "SELECT_FILE",
          path: "/index.krs",
          content: "system S {\n  service A {}\n}\n",
        });
      });
      expect(pushState).not.toHaveBeenCalled();

      await act(async () => {
        result.current.dispatch({ type: "SET_VIEW_PATH", path: ["A"] });
      });
      expect(pushState).toHaveBeenCalledTimes(1);
      expect(pushState.mock.calls[0]?.[2]).toBe("#krs-system-A?file=%2Findex.krs");
      pushState.mockRestore();
    });

    it("pushes the first navigation when the restored value was already in the state", async () => {
      // A node the model does not have resolves to the root path the reset
      // already shows; a target equal to the state must not hold the
      // restoration open past the boot.
      history.replaceState(null, "", "#krs-system-Missing?file=%2Findex.krs");
      const pushState = vi.spyOn(history, "pushState");
      const { result, rerender, indexNow } = renderWithReducer(false);
      await act(async () => {
        result.current.dispatch({
          type: "SELECT_FILE",
          path: "/index.krs",
          content: "system S {\n  service A {}\n}\n",
        });
      });
      indexNow();
      await act(async () => {
        rerender();
      });
      expect(pushState).not.toHaveBeenCalled();
      expect(location.hash).toBe("#krs-system-root?file=%2Findex.krs");
      await act(async () => {
        result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "deploy" });
      });
      expect(pushState).toHaveBeenCalledTimes(1);
      pushState.mockRestore();
    });
  });

  // #3285: a model with nothing to drill into (an empty file, a deploy-only
  // one) compiles to an empty index. The restoration waited for a filled one,
  // so the hash's tab was lost, and jumped in once a service was typed.
  describe("a file whose path index stays empty (#3285)", () => {
    const NOTHING = new Map<string, string[]>();
    const seed: AppAction = { type: "SELECT_FILE", path: "/index.krs", content: "" };

    it.each([
      ["#krs-deploy", "deploy"],
      ["#krs-org-root", "org"],
      ["#krs-matrix", "matrix"],
      ["#krs-deploy:X", "deploy"],
    ] as const)("opens the tab of %s once it has compiled", async (hash, view) => {
      history.replaceState(null, "", hash);
      const pushState = vi.spyOn(history, "pushState");
      const { result, rerender, indexNow } = renderWithReducer(false, NOTHING);
      await act(async () => result.current.dispatch(seed));
      expect(result.current.state.activeView).toBe("system");

      indexNow();
      await act(async () => rerender());
      expect(result.current.state.activeView).toBe(view);
      expect(location.hash).toBe(`${hash}?file=%2Findex.krs`);
      expect(pushState).not.toHaveBeenCalled();

      // The restoration has ended: the visitor's move is an entry of its own.
      await act(async () =>
        result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "system" }),
      );
      expect(pushState).toHaveBeenCalledTimes(1);
      pushState.mockRestore();
    });

    it("opens the top level for a drill the model cannot have", async () => {
      history.replaceState(null, "", "#krs-org-backend");
      const { result, rerender, indexNow } = renderWithReducer(false, NOTHING);
      await act(async () => result.current.dispatch(seed));
      indexNow();
      await act(async () => rerender());
      expect(result.current.state).toMatchObject({ activeView: "org", viewPath: [] });
      expect(location.hash).toBe("#krs-org-root?file=%2Findex.krs");
    });

    // `karasu serve` mounts the views again when the entry file comes back.
    it("keeps a System highlight when the app switched a tab before the mount", () => {
      history.replaceState(null, "", "#krs-system-root:X");
      const dispatch = makeDispatch();
      renderHook(() => useHistoryNavigation(makeOptions({ dispatch, autoSwitches: 1 })));
      expect(dispatchedTypes(dispatch).filter((t) => t === "SET_HIGHLIGHTED_NODE")).toHaveLength(2);
    });

    it("keeps the highlight for the hash's file when the file before it switched tabs", () => {
      history.replaceState(null, "", "#krs-system-root:X?file=%2Fplanned.krs");
      const dispatch = makeDispatch();
      const base = makeOptions({
        dispatch,
        currentFilePath: "/index.krs",
        onFileChange: () => new Promise<never>(() => {}),
        pathIndexState: "current",
      });
      const { rerender } = renderHook((options) => useHistoryNavigation(options), {
        initialProps: base,
      });
      rerender({ ...base, activeView: "deploy", autoSwitches: 1 });
      dispatch.mockClear();

      const planned = { ...base, currentFilePath: "/planned.krs", autoSwitches: 1 };
      rerender({ ...planned, pathIndexState: "compiling" });
      expect(dispatchedTypes(dispatch)).not.toContain("SET_HIGHLIGHTED_NODE");
      rerender(planned);
      expect(dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: "SET_HIGHLIGHTED_NODE", nodeId: "X" }),
      );
    });

    it("keeps the highlight of a tab the app switches to by itself", async () => {
      history.replaceState(null, "", "#krs-deploy:X");
      const pushState = vi.spyOn(history, "pushState");
      const { result, switchWithIndex } = renderWithReducer(false, NOTHING, undefined, true);
      await act(async () => result.current.dispatch(seed));
      await switchWithIndex();
      expect(result.current.state).toMatchObject({ activeView: "deploy", highlightedNodeId: "X" });
      expect(location.hash).toBe("#krs-deploy:X?file=%2Findex.krs");
      expect(pushState).not.toHaveBeenCalled();
      pushState.mockRestore();
    });

    // The highlight ends the restoration and changes the hash of the entry, and
    // the app's switch then leaves that entry: it is still the one the link opened.
    describe.each(["#krs-system-root:X", "#krs-system-root:編集"])(
      "the app's own tab switch after %s",
      (hash) => {
        it.each([
          ["after the highlight", ["index", "switch"]],
          ["in the commit of the highlight", ["both"]],
          ["before the index", ["switch", "index"]],
          ["with the index", ["batch"]],
        ])("adds no history entry when it comes %s", async (_when, steps) => {
          history.replaceState(null, "", hash);
          const pushState = vi.spyOn(history, "pushState");
          const hook = renderWithReducer(false, NOTHING, undefined, true);
          const { result, rerender } = hook;
          await act(async () => result.current.dispatch(seed));
          for (const step of steps) {
            if (step === "batch") {
              await hook.switchWithIndex();
              continue;
            }
            if (step !== "switch") hook.indexNow();
            if (step !== "index") hook.switchNow();
            await act(async () => rerender());
          }
          expect(result.current.state.activeView).toBe("deploy");
          // The highlight was for the System tab, whichever compile came first.
          expect(result.current.state.highlightedNodeId).toBeNull();
          expect(location.hash).toBe("#krs-deploy?file=%2Findex.krs");
          expect(pushState).not.toHaveBeenCalled();

          await act(async () =>
            result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "matrix" }),
          );
          expect(pushState).toHaveBeenCalledTimes(1);
          pushState.mockRestore();
        });
      },
    );
  });

  // #4138: `#krs-system-__` named no node, so a reload fell back to the root;
  // and the hash the hook builds never equals the encoded one it reads back.
  describe("a drill into a non-ASCII id (#4138)", () => {
    const INDEX = new Map([
      ["編集", ["Web", "編集"]],
      ["公開", ["Web", "公開"]],
    ]);
    const seed: AppAction = { type: "SELECT_FILE", path: "/index.krs", content: "system S {}" };

    it("is restored from its hash without a history entry", async () => {
      history.replaceState(null, "", "#krs-system-公開:公開?file=%2Findex.krs");
      expect(location.hash).toContain("%E5%85%AC");
      const { result } = renderWithReducer(true, INDEX);
      const pushState = vi.spyOn(history, "pushState");
      await act(async () => {
        result.current.dispatch(seed);
      });
      expect(result.current.state.viewPath).toEqual(["Web", "公開"]);
      expect(result.current.state.highlightedNodeId).toBe("公開");
      expect(pushState).not.toHaveBeenCalled();
      pushState.mockRestore();
    });

    it("adds one entry, and none when the same place is written again", async () => {
      history.replaceState(null, "", "#krs-system-root?file=%2Findex.krs");
      const { result } = renderWithReducer(true, INDEX);
      await act(async () => {
        result.current.dispatch(seed);
      });
      const pushState = vi.spyOn(history, "pushState");
      await act(async () => {
        result.current.dispatch({ type: "SET_VIEW_PATH", path: ["Web", "編集"] });
      });
      // A new array for the same path runs the state → hash effect again.
      await act(async () => {
        result.current.dispatch({ type: "SET_VIEW_PATH", path: ["Web", "編集"] });
      });
      expect(pushState).toHaveBeenCalledTimes(1);
      pushState.mockRestore();
    });

    // The form `編集` had before #4138 names no node, so it opens the root.
    // An id with a symbol arrives in its anchor form (`受注_発注`) and opens its
    // node, unless another id of the model shares that anchor: the link cannot
    // say which of the two it was made for, so it opens neither.
    const SYMBOL = new Map([...INDEX, ["受注・発注", ["Web", "受注・発注"]]]);
    it.each([
      ["#krs-system-__", [...SYMBOL.keys()], []],
      ["#krs-system-受注_発注", [...SYMBOL.keys()], ["Web", "受注・発注"]],
      [encodeURI("#krs-system-受注_発注"), [...SYMBOL.keys()], ["Web", "受注・発注"]],
      // A link written by hand with the id itself opens it too.
      ["#krs-system-受注・発注", [...SYMBOL.keys()], ["Web", "受注・発注"]],
      // A usecase is in no index, but shares the anchor all the same (#4189).
      ["#krs-system-受注_発注", [...SYMBOL.keys(), "受注_発注"], []],
      // ASCII: an exact id opens, as it always did; a shared anchor does not.
      ["#krs-system-order_svc", ["order_svc"], ["order_svc"]],
      ["#krs-system-order_svc", ["order_svc", "order/svc"], []],
    ])("%s with the ids %j opens %j", async (hash, ids, path) => {
      history.replaceState(null, "", hash);
      const index = new Map([...SYMBOL, ["order_svc", ["order_svc"]]]);
      const { result } = renderWithReducer(true, index, ids);
      await act(async () => {
        result.current.dispatch(seed);
      });
      expect(result.current.state.viewPath).toEqual(path);
    });

    it("opens a node with a symbol on Back and Forward, and in the org view", async () => {
      const dispatch = makeDispatch();
      const orgPathIndex = new Map([["営業・企画", ["営業・企画"]]]);
      renderHook(() =>
        useHistoryNavigation(
          makeOptions({
            dispatch,
            nodePathIndex: anchorPathIndex(SYMBOL, [...SYMBOL.keys()]),
            orgPathIndex: anchorPathIndex(orgPathIndex, ["営業・企画"]),
          }),
        ),
      );
      dispatch.mockClear();
      history.replaceState(null, "", "#krs-system-受注_発注");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      expect(dispatch).toHaveBeenCalledWith({ type: "SET_VIEW_PATH", path: ["Web", "受注・発注"] });
      history.replaceState(null, "", "#krs-org-営業_企画");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      expect(dispatch).toHaveBeenCalledWith({ type: "SET_VIEW_PATH", path: ["営業・企画"] });
    });

    // #4241: the older form of a team's link, and the form written now.
    describe("an org hash of either form", () => {
      const PATHS = new Map([
        ["T", ["A", "T"]],
        ["A.T", ["A", "T"]],
        ["B.T", ["B", "T"]],
        ["S", ["x/y", "S"]],
        ["x_y.S", []],
      ]);
      const renderOrg = () =>
        renderHook(() => {
          const [state, dispatch] = useReducer(appReducer, initialState);
          useHistoryNavigation(
            makeOptions({
              dispatch,
              orgPathIndex: state.fileContent ? PATHS : new Map<string, string[]>(),
              pathIndexState: state.fileContent ? "current" : "compiling",
              activeView: state.activeView,
              viewPath: state.viewPath,
              currentFilePath: state.currentFilePath,
              highlightedNodeId: state.highlightedNodeId,
            }),
          );
          return { state, dispatch };
        });

      it.each([
        ["#krs-org-T", ["A", "T"], "#krs-org-A.T"],
        ["#krs-org-B.T", ["B", "T"], "#krs-org-B.T"],
        // The form written now opens the top level for this one.
        ["#krs-org-S", ["x/y", "S"], "#krs-org-S"],
      ])("opens %s without a history entry", async (hash, path, written) => {
        history.replaceState(null, "", hash);
        const before = history.length;
        const { result } = renderOrg();
        await act(async () => {
          result.current.dispatch(seed);
        });
        expect(result.current.state).toMatchObject({ activeView: "org", viewPath: path });
        expect(location.hash.split("?")[0]).toBe(written);
        expect(history.length).toBe(before);
      });

      // An edit gives another organization's team the anchor in the URL.
      it("respells the URL when the anchor in it stops opening the team", async () => {
        history.replaceState(null, "", "#krs-org-x_y.T");
        const own: [string, string[]][] = [["T", ["x/y", "T"]]];
        const before = new Map([...own, ["x_y.T", ["x/y", "T"]]] as [string, string[]][]);
        const after = new Map([...own, ["x_y.T", []]] as [string, string[]][]);
        const options = makeOptions({ activeView: "org", viewPath: ["x/y", "T"] });
        const { rerender } = renderHook(
          (orgPathIndex: Map<string, string[]>) =>
            useHistoryNavigation({ ...options, orgPathIndex }),
          { initialProps: before },
        );
        expect(location.hash).toBe("#krs-org-x_y.T");
        const entries = history.length;
        rerender(after);
        expect(location.hash).toBe("#krs-org-T");
        // Removing that team gives the anchor back.
        rerender(before);
        expect(location.hash).toBe("#krs-org-x_y.T");
        expect(history.length).toBe(entries);
      });

      it("respells the older form Back lands on, and adds no entry", async () => {
        history.replaceState(null, "", "#krs-org-B.T");
        const { result } = renderOrg();
        await act(async () => {
          result.current.dispatch(seed);
        });
        const file = result.current.state.currentFilePath!;
        const before = history.length;
        history.replaceState(null, "", `#krs-org-T?file=${encodeURIComponent(file)}`);
        await act(async () => {
          window.dispatchEvent(new PopStateEvent("popstate"));
        });
        expect(result.current.state.viewPath).toEqual(["A", "T"]);
        expect(location.hash.split("?")[0]).toBe("#krs-org-A.T");
        expect(history.length).toBe(before);
        // Going on to the other team is a move of its own.
        await act(async () => {
          result.current.dispatch({ type: "SET_VIEW_PATH", path: ["B", "T"] });
        });
        expect(location.hash.split("?")[0]).toBe("#krs-org-B.T");
        expect(history.length).toBe(before + 1);
      });
    });

    it("is restored on Back and Forward", async () => {
      const dispatch = makeDispatch();
      renderHook(() => useHistoryNavigation(makeOptions({ dispatch, nodePathIndex: INDEX })));
      dispatch.mockClear();
      history.replaceState(null, "", "#krs-system-編集");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      expect(dispatch).toHaveBeenCalledWith({ type: "SET_VIEW_PATH", path: ["Web", "編集"] });
    });
  });

  // #3598: a hash may name a file other than the `index.krs` a project switch
  // opens. The restoration waits for that file, and re-applies the view and
  // the drill over it rather than over the file open before it, so the file
  // landing late neither pushes an entry nor resets what was restored.
  describe("a deep link naming another file adds no history entry (#3598)", () => {
    const KRS = "system S {\n  service A {}\n}\n";

    /** The path index a compile of `content` yields: one entry per service. */
    const indexOf = (content: string) =>
      new Map([...content.matchAll(/service (\w+)/g)].map(([, id]) => [id, [id]]));

    /**
     * The hook on the real reducer, with `onFileChange` resolved by the test.
     * By default `/index.krs` is already open (a switch that opened it before
     * the named file); `openAtMount: null` boots from no file, as the app
     * does. With `withSeed` the path index is compiled in the render a file
     * lands in; without it, the previous file's index stays until
     * `compileNow()`, as the debounced compile leaves it.
     */
    function renderOnIndexKrs(
      withSeed: boolean,
      {
        openAtMount = "/index.krs" as string | null,
        mountContent = KRS,
        fileRoot = null as string | null,
        // An effect declared after the hook, as `useAutoSwitchView` is in the app.
        afterNav = (() => {}) as (
          state: typeof initialState,
          dispatch: (a: AppAction) => void,
        ) => void,
      } = {},
    ) {
      let compiled = { path: openAtMount, content: openAtMount ? mountContent : "" };
      // The entry whose compile last settled, with errors or not.
      let settled = openAtMount;
      const reads = new Map<string, (status: FileSelectionStatus, content: string) => void>();
      const dispatchRef: { current: ((action: AppAction) => void) | null } = { current: null };
      const onFileChange = vi.fn<(path: string) => Promise<FileSelectionStatus>>(
        (path) =>
          new Promise((resolve) => {
            reads.set(path, (status, content) => {
              if (status === "opened")
                dispatchRef.current?.({ type: "SELECT_FILE", path, content });
              resolve(status);
            });
          }),
      );
      const hook = renderHook(() => {
        const [state, dispatch] = useReducer(appReducer, {
          ...initialState,
          currentFilePath: openAtMount,
          fileContent: openAtMount ? mountContent : "",
        });
        dispatchRef.current = dispatch;
        if (withSeed) {
          compiled = { path: state.currentFilePath, content: state.fileContent };
          settled = state.currentFilePath;
        }
        const nodePathIndex = indexOf(compiled.content);
        const nav = useHistoryNavigation(
          makeOptions({
            dispatch,
            nodePathIndex,
            orgPathIndex: nodePathIndex,
            activeView: state.activeView,
            autoSwitches: state.autoSwitches,
            viewPath: state.viewPath,
            currentFilePath: state.currentFilePath,
            highlightedNodeId: state.highlightedNodeId,
            onFileChange,
            fileRoot,
            pathIndexState: pathIndexStateOf({
              currentFilePath: state.currentFilePath,
              entryPath: state.currentFilePath,
              compiledEntryPath: compiled.path,
              settledEntryPath: settled,
            }),
          }),
        );
        const cross = useCrossNavigation({
          dispatch,
          teamPathIndex: new Map(),
          orgNodePathIndex: nodePathIndex,
          nodeFileIndexByPath: new Map(),
          navigateViewPath: nav.navigateViewPath,
        });
        useEffect(() => afterNav(state, dispatch));
        return { state, dispatch, nav, cross };
      });
      return {
        ...hook,
        onFileChange,
        open: async (path: string, status: FileSelectionStatus = "opened", content = KRS) => {
          await act(async () => reads.get(path)?.(status, content));
        },
        compileNow: async () => {
          const { currentFilePath, fileContent } = hook.result.current.state;
          compiled = { path: currentFilePath, content: fileContent };
          settled = currentFilePath;
          await act(async () => hook.rerender());
        },
        /** The open entry's compile settles with errors; its index stays the previous one. */
        failNow: async () => {
          settled = hook.result.current.state.currentFilePath;
          await act(async () => hook.rerender());
        },
      };
    }

    it.each([
      ["#krs-org-root?file=%2Fplanned.krs", true, "org", []],
      ["#krs-org-root?file=%2Fplanned.krs", false, "org", []],
      ["#krs-system-A?file=%2Fplanned.krs", true, "system", ["A"]],
      ["#krs-system-A?file=%2Fplanned.krs", false, "system", ["A"]],
      ["#krs-system-root?file=%2Fplanned.krs", true, "system", []],
    ] as const)(
      "%s restores on the named file (index fills in its render: %s)",
      async (hash, withSeed, view, path) => {
        history.replaceState(null, "", hash);
        const pushState = vi.spyOn(history, "pushState");
        const { result, onFileChange, open, compileNow } = renderOnIndexKrs(withSeed);
        expect(onFileChange).toHaveBeenCalledWith("/planned.krs");

        // The file open before the named one has its index; nothing ends yet.
        await compileNow();
        await open("/planned.krs");
        await compileNow();

        expect(result.current.state.currentFilePath).toBe("/planned.krs");
        expect(result.current.state.activeView).toBe(view);
        expect(result.current.state.viewPath).toEqual(path);
        expect(pushState).not.toHaveBeenCalled();
        expect(location.hash).toBe(hash);

        await act(async () => {
          result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "deploy" });
        });
        expect(pushState).toHaveBeenCalledTimes(1);
        pushState.mockRestore();
      },
    );

    // The named file opened and still compiles, so the drill stays pending. Opening another file is
    // the visitor's navigation: it must not leave the restoration on, which
    // turned every later navigation into a replace for the whole session.
    it("ends the restoration when the visitor leaves a named file that still compiles", async () => {
      history.replaceState(null, "", "#krs-system-A?file=%2Fmissing.krs");
      const pushState = vi.spyOn(history, "pushState");
      const { result, open } = renderOnIndexKrs(false);
      await open("/missing.krs", "opened", "");
      expect(result.current.state.currentFilePath).toBe("/missing.krs");
      expect(pushState).not.toHaveBeenCalled();

      await act(async () => {
        result.current.dispatch({ type: "SELECT_FILE", path: "/index.krs", content: KRS });
      });
      expect(pushState).toHaveBeenCalledTimes(1);
      expect(pushState.mock.calls[0]?.[2]).toBe("#krs-system-root?file=%2Findex.krs");

      await act(async () => {
        result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "org" });
      });
      expect(pushState).toHaveBeenCalledTimes(2);
      pushState.mockRestore();
    });

    it.each([true, false])(
      "restores a boot from no file open on the named file (index in its render: %s)",
      async (withSeed) => {
        history.replaceState(null, "", "#krs-org-root?file=%2Fplanned.krs");
        const pushState = vi.spyOn(history, "pushState");
        const { result, open, compileNow } = renderOnIndexKrs(withSeed, { openAtMount: null });
        await open("/planned.krs");
        await compileNow();

        expect(result.current.state.activeView).toBe("org");
        expect(pushState).not.toHaveBeenCalled();
        expect(location.hash).toBe("#krs-org-root?file=%2Fplanned.krs");
        await act(async () => result.current.nav.navigateActiveView("deploy"));
        expect(pushState).toHaveBeenCalledTimes(1);
        pushState.mockRestore();
      },
    );

    // The previous file's index stays until the debounced compile lands; a
    // drill resolved against it in the commit the named file lands would end
    // the restoration without the drill.
    it("resolves the drill against the named file's own index, not the one before it", async () => {
      history.replaceState(null, "", "#krs-system-A?file=%2Fplanned.krs");
      const pushState = vi.spyOn(history, "pushState");
      const { result, open, compileNow } = renderOnIndexKrs(false, {
        mountContent: "system S {\n  service B {}\n}\n",
      });
      await compileNow();
      await open("/planned.krs");
      expect(result.current.state.viewPath).toEqual([]);

      await compileNow();
      expect(result.current.state.viewPath).toEqual(["A"]);
      expect(pushState).not.toHaveBeenCalled();
      expect(location.hash).toBe("#krs-system-A?file=%2Fplanned.krs");
      pushState.mockRestore();
    });

    // Picking another file before the named one lands is the visitor's own
    // navigation, like leaving it after it opened: the hash's drill is not
    // applied to the file they chose.
    it("ends the restoration when the visitor opens another file before the named one", async () => {
      history.replaceState(null, "", "#krs-system-A?file=%2Fplanned.krs");
      const pushState = vi.spyOn(history, "pushState");
      const { result, open, compileNow } = renderOnIndexKrs(true, { openAtMount: null });
      await act(async () => {
        result.current.dispatch({ type: "SELECT_FILE", path: "/other.krs", content: KRS });
      });
      await open("/planned.krs", "superseded");
      await compileNow();

      expect(result.current.state.currentFilePath).toBe("/other.krs");
      expect(result.current.state.viewPath).toEqual([]);
      await act(async () => result.current.nav.navigateViewPath(["A"]));
      expect(pushState).toHaveBeenCalledTimes(1);
      pushState.mockRestore();
    });

    // The order the app sees: the named file's read is superseded (its
    // promise settles) before the file the visitor picked lands.
    it("ends the restoration when the named read is superseded before the visitor's file lands", async () => {
      history.replaceState(null, "", "#krs-system-A?file=%2Fplanned.krs");
      const pushState = vi.spyOn(history, "pushState");
      const { result, open, compileNow } = renderOnIndexKrs(true, { openAtMount: null });
      await open("/planned.krs", "superseded");
      await act(async () => {
        result.current.dispatch({ type: "SELECT_FILE", path: "/other.krs", content: KRS });
      });
      await compileNow();

      expect(result.current.state.currentFilePath).toBe("/other.krs");
      expect(result.current.state.viewPath).toEqual([]);
      await act(async () => result.current.nav.navigateViewPath(["A"]));
      expect(pushState).toHaveBeenCalledTimes(1);
      pushState.mockRestore();
    });

    // A compile with errors keeps the previous file's index, so waiting for a
    // current one would hold the restoration for as long as the error stays.
    // An empty previous index shows the tab is applied without one; one that
    // has `A` shows the drill is not resolved against another file's index.
    it.each([
      ["#krs-deploy:A?file=%2Fplanned.krs", "system S {}\n", "deploy", "A"],
      ["#krs-system-A?file=%2Fplanned.krs", KRS, "system", null],
    ] as const)(
      "%s applies the tab and the highlight, and drops the drill, when the named file's compile fails",
      async (hash, mountContent, view, highlight) => {
        history.replaceState(null, "", hash);
        const pushState = vi.spyOn(history, "pushState");
        const { result, open, failNow } = renderOnIndexKrs(false, { mountContent });
        await open("/planned.krs");
        expect(result.current.state.activeView).toBe("system");

        await failNow();
        expect(result.current.state.activeView).toBe(view);
        expect(result.current.state.highlightedNodeId).toBe(highlight);
        expect(result.current.state.viewPath).toEqual([]);
        expect(pushState).not.toHaveBeenCalled();

        await act(async () => result.current.nav.navigateActiveView("org"));
        expect(pushState).toHaveBeenCalledTimes(1);
        pushState.mockRestore();
      },
    );

    it("ends the restoration on a cross-view jump", async () => {
      history.replaceState(null, "", "#krs-deploy?file=%2Fmissing.krs");
      const { result, open, compileNow } = renderOnIndexKrs(false, { openAtMount: null });
      await open("/missing.krs", "opened", "");
      const pushState = vi.spyOn(history, "pushState");
      await act(async () => result.current.cross.handleContainerClick("A"));
      expect(pushState).toHaveBeenCalledTimes(1);
      await act(async () => {
        result.current.dispatch({
          type: "UPDATE_FILE_CONTENT",
          path: result.current.state.currentFilePath,
          content: KRS,
        });
      });
      await compileNow();
      // The link's Deploy tab, still pending, did not land over the jump.
      expect(result.current.state.activeView).toBe("system");
      pushState.mockRestore();
    });

    it("ends the restoration on Back or Forward", async () => {
      history.replaceState(null, "", "#krs-deploy?file=%2Fmissing.krs");
      const { result, open, compileNow } = renderOnIndexKrs(false, { openAtMount: null });
      await open("/missing.krs", "opened", "");
      history.pushState(null, "", "#krs-org-root?file=%2Fmissing.krs");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      expect(result.current.state.activeView).toBe("org");
      await act(async () => {
        result.current.dispatch({
          type: "UPDATE_FILE_CONTENT",
          path: result.current.state.currentFilePath,
          content: KRS,
        });
      });
      await compileNow();
      expect(result.current.state.activeView).toBe("org");

      const pushState = vi.spyOn(history, "pushState");
      await act(async () => result.current.nav.navigateActiveView("system"));
      expect(pushState).toHaveBeenCalledTimes(1);
      pushState.mockRestore();
    });

    // #4145: the diagram is drawn by another compile than the index, so a
    // move arrives while the index is still the previous file's.
    describe("a move that arrives before the open file's index (#4145)", () => {
      async function moveWhileCompiling(
        hash: string,
        { content = KRS, previous = "system S {}\n" } = {},
      ) {
        history.replaceState(null, "", "#krs-system-root");
        const hook = renderOnIndexKrs(false, { mountContent: previous });
        await act(async () => {
          hook.result.current.dispatch({ type: "SELECT_FILE", path: "/b.krs", content });
        });
        history.pushState(null, "", hash);
        const pushState = vi.spyOn(history, "pushState");
        await act(async () => {
          window.dispatchEvent(new PopStateEvent("popstate"));
        });
        expect(hook.result.current.state.viewPath).toEqual([]);
        return { ...hook, pushState };
      }

      it.each([
        ["#krs-system-A", "system"],
        ["#krs-org-A", "org"],
        ["#krs-system-A?file=%2Fb.krs", "system"],
      ] as const)("%s opens the drill once the index is in", async (hash, view) => {
        const { result, compileNow, pushState } = await moveWhileCompiling(hash);
        await compileNow();
        expect(result.current.state.activeView).toBe(view);
        expect(result.current.state.viewPath).toEqual(["A"]);
        expect(pushState).not.toHaveBeenCalled();

        // The restoration has ended: the visitor's next move is an entry.
        await act(async () => {
          result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "deploy" });
        });
        expect(pushState).toHaveBeenCalledTimes(1);
        pushState.mockRestore();
      });

      // Without `act`, which would flush the passive effects along with the
      // commit: the diagram is painted before they run, so a move can come
      // when the index is rendered and the listener still holds the previous
      // one.
      it.each([
        ["while the index compiles", "#krs-system-A"],
        ["while the index compiles", "#krs-system-A?file=%2Fb.krs"],
        ["before the listener is rebound", "#krs-system-A"],
        ["before the listener is rebound", "#krs-system-A?file=%2Fb.krs"],
      ] as const)("%s, %s drills, and each later file switch is one entry", async (when, hash) => {
        const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
        const actEnvironment = env.IS_REACT_ACT_ENVIRONMENT;
        env.IS_REACT_ACT_ENVIRONMENT = false;
        history.replaceState(null, "", "#krs-system-root?file=%2Fb.krs");
        const pushState = vi.spyOn(history, "pushState");
        const empty = new Map<string, string[]>();
        const index = new Map([["A", ["A"]]]);
        let afterCommit = () => {};
        let app!: {
          state: typeof initialState;
          dispatch: (action: AppAction) => void;
          compiled: () => void;
        };
        function App() {
          const [state, dispatch] = useReducer(appReducer, {
            ...initialState,
            currentFilePath: "/b.krs",
            fileContent: KRS,
          });
          const [ready, setReady] = useState(false);
          useHistoryNavigation(
            makeOptions({
              dispatch,
              nodePathIndex: ready ? index : empty,
              viewPath: state.viewPath,
              currentFilePath: state.currentFilePath,
              pathIndexState: ready ? "current" : "compiling",
            }),
          );
          useLayoutEffect(() => afterCommit());
          app = { state, dispatch, compiled: () => setReady(true) };
          return null;
        }
        const move = () => {
          history.replaceState(null, "", hash);
          window.dispatchEvent(new PopStateEvent("popstate"));
        };
        const root = createRoot(document.createElement("div"));
        try {
          root.render(createElement(App));
          await vi.waitFor(() => expect(app).toBeDefined());
          if (when === "while the index compiles") {
            move();
          } else {
            afterCommit = () => {
              afterCommit = () => {};
              queueMicrotask(move);
            };
          }
          app.compiled();
          await vi.waitFor(() => expect(app.state.viewPath).toEqual(["A"]));
          expect(pushState).not.toHaveBeenCalled();

          for (const [i, path] of ["/c.krs", "/d.krs"].entries()) {
            app.dispatch({ type: "SELECT_FILE", path, content: KRS });
            await vi.waitFor(() => expect(location.hash).toContain(encodeURIComponent(path)));
            expect(pushState).toHaveBeenCalledTimes(i + 1);
          }
        } finally {
          root.unmount();
          env.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
          pushState.mockRestore();
        }
      });

      // The previous file has `A` in these, so its index could answer.
      it("drops the drill when the visitor opens another file first", async () => {
        const { result, compileNow, pushState } = await moveWhileCompiling("#krs-system-A", {
          previous: KRS,
        });
        await act(async () => {
          result.current.dispatch({ type: "SELECT_FILE", path: "/c.krs", content: KRS });
        });
        expect(result.current.state.viewPath).toEqual([]);
        await compileNow();
        expect(result.current.state.viewPath).toEqual([]);
        pushState.mockRestore();
      });

      it("stays on the root when the compile fails", async () => {
        const { result, failNow, compileNow, pushState } = await moveWhileCompiling(
          "#krs-system-A",
          { previous: KRS },
        );
        await failNow();
        expect(result.current.state.viewPath).toEqual([]);
        await act(async () => {
          result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "deploy" });
        });
        expect(pushState).toHaveBeenCalledTimes(1);
        await compileNow();
        expect(result.current.state.viewPath).toEqual([]);
        pushState.mockRestore();
      });

      it("stays on the root when only the previous file has the node", async () => {
        const { result, compileNow, pushState } = await moveWhileCompiling("#krs-system-A", {
          content: "system S {\n  service B {}\n}\n",
          previous: KRS,
        });
        await compileNow();
        expect(result.current.state.viewPath).toEqual([]);
        pushState.mockRestore();
      });

      it("does not drill the open file when the hash names another one", async () => {
        const { result, compileNow, pushState } = await moveWhileCompiling(
          "#krs-system-A?file=%2Fc.krs",
        );
        await compileNow();
        expect(result.current.state.currentFilePath).toBe("/b.krs");
        expect(result.current.state.viewPath).toEqual([]);
        pushState.mockRestore();
      });

      it("gives the drill up on a later move to the root", async () => {
        const { result, compileNow, pushState } = await moveWhileCompiling("#krs-system-A");
        history.replaceState(null, "", "#krs-system-root");
        await act(async () => {
          window.dispatchEvent(new PopStateEvent("popstate"));
        });
        await compileNow();
        expect(result.current.state.viewPath).toEqual([]);
        pushState.mockRestore();
      });

      // A file with no teams, or no services yet, compiles to an empty index.
      it("gives the drill up when the file's own index is empty", async () => {
        const { result, compileNow, pushState } = await moveWhileCompiling("#krs-system-A", {
          content: "system S {}\n",
        });
        await compileNow();
        await act(async () => {
          result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "deploy" });
        });
        expect(pushState).toHaveBeenCalledTimes(1);

        // `A` is written later: the view does not jump to it.
        await act(async () => {
          result.current.dispatch({ type: "UPDATE_FILE_CONTENT", path: "/b.krs", content: KRS });
        });
        await compileNow();
        expect(result.current.state.viewPath).toEqual([]);
        pushState.mockRestore();
      });

      it.each(["drill", "tab", "file click"])(
        "gives the drill up on the visitor's %s",
        async (by) => {
          const { result, compileNow, pushState } = await moveWhileCompiling("#krs-system-A");
          await act(async () => {
            if (by === "drill") result.current.nav.navigateViewPath([]);
            else if (by === "tab") result.current.nav.navigateActiveView("deploy");
            // What a click on the open file does (`useFileSelection`).
            else endDeepLinkRestore();
          });
          await compileNow();
          expect(result.current.state.viewPath).toEqual([]);
          pushState.mockRestore();
        },
      );
    });

    // #4155: Back or Forward to an entry of another file. That file's
    // SELECT_FILE resets the view, so the entry's tab, highlight and drill
    // wait for it and its index, and nothing is pushed on the way.
    describe("Back or Forward to an entry in another file (#4155)", () => {
      const OTHER = "system S {\n  service B {}\n}\n";
      // A failed assertion must not leave a spy on `history` for the next test.
      afterEach(() => vi.restoreAllMocks());

      /** On `/other.krs`, with an entry of `/index.krs` to go Back to. */
      async function backToIndexKrs(
        hash: string,
        withSeed: boolean,
        afterNav?: (state: typeof initialState, dispatch: (a: AppAction) => void) => void,
      ) {
        history.replaceState(null, "", "#krs-system-root?file=%2Findex.krs");
        const hook = renderOnIndexKrs(withSeed, { afterNav });
        await hook.compileNow();
        await act(async () => {
          hook.result.current.dispatch({ type: "SELECT_FILE", path: "/other.krs", content: OTHER });
        });
        await hook.compileNow();
        expect(location.hash).toBe("#krs-system-root?file=%2Fother.krs");
        const pushState = vi.spyOn(history, "pushState");
        history.replaceState(null, "", hash);
        await act(async () => {
          window.dispatchEvent(new PopStateEvent("popstate"));
        });
        expect(hook.onFileChange).toHaveBeenLastCalledWith("/index.krs");
        return { ...hook, pushState };
      }

      it.each([
        ["#krs-system-A?file=%2Findex.krs", "system", ["A"], null],
        ["#krs-org-A?file=%2Findex.krs", "org", ["A"], null],
        ["#krs-system-root:A?file=%2Findex.krs", "system", [], "A"],
        ["#krs-deploy:A?file=%2Findex.krs", "deploy", [], "A"],
      ] as const)(
        "%s opens the entry once the file and its index are in, and adds no entry",
        async (hash, view, path, highlight) => {
          for (const withSeed of [false, true]) {
            const { result, open, compileNow, pushState, unmount } = await backToIndexKrs(
              hash,
              withSeed,
            );
            await open("/index.krs");
            await compileNow();

            expect(result.current.state.currentFilePath).toBe("/index.krs");
            expect(result.current.state.activeView).toBe(view);
            expect(result.current.state.viewPath).toEqual(path);
            expect(result.current.state.highlightedNodeId).toBe(highlight);
            expect(result.current.state.highlightAttribute).toBe(
              view === "deploy" ? "data-realized-node-id" : "data-node-id",
            );
            expect(location.hash).toBe(hash);
            expect(pushState).not.toHaveBeenCalled();

            // The move has ended: the visitor's next one is an entry.
            await act(async () =>
              result.current.nav.navigateActiveView(view === "system" ? "org" : "system"),
            );
            expect(pushState).toHaveBeenCalledTimes(1);
            pushState.mockRestore();
            unmount();
          }
        },
      );

      // The system compile, which chooses the tab, can land before the org one
      // the index comes from (#4289).
      it("keeps the tab the app switched to before the index was in", async () => {
        const hash = "#krs-system-root?file=%2Findex.krs";
        const { result, open, compileNow, pushState } = await backToIndexKrs(hash, false);
        await open("/index.krs");
        await act(async () =>
          result.current.dispatch({ type: "AUTO_SWITCH_VIEW", activeView: "org" }),
        );
        await compileNow();
        expect(result.current.state).toMatchObject({ activeView: "org", viewPath: [] });
        expect(location.hash).toBe("#krs-org-root?file=%2Findex.krs");
        expect(pushState).not.toHaveBeenCalled();
      });

      // The file is in and its index is not: the entry already names the
      // drill, so a Forward now leaves it to come back to.
      it("writes nothing over the entry while the file's index compiles", async () => {
        const hash = "#krs-system-A?file=%2Findex.krs";
        const { result, open, compileNow, pushState } = await backToIndexKrs(hash, false);
        const replaceState = vi.spyOn(history, "replaceState");
        // A compile of the file still open does not end the wait.
        await compileNow();
        await open("/index.krs");
        expect(result.current.state.currentFilePath).toBe("/index.krs");
        expect(location.hash).toBe(hash);
        await compileNow();
        expect(result.current.state.viewPath).toEqual(["A"]);
        expect(replaceState).not.toHaveBeenCalled();
        expect(pushState).not.toHaveBeenCalled();
        replaceState.mockRestore();
        pushState.mockRestore();
      });

      // A switch of the tab in the commit the drill is dispatched in takes the
      // path: that commit is still the move's, and the next one is the visitor's.
      it("ends the move when a later dispatch of its commit takes the drill", async () => {
        let armed = false;
        const { result, open, compileNow, pushState } = await backToIndexKrs(
          "#krs-system-A?file=%2Findex.krs",
          false,
          (_state, dispatch) => {
            if (armed) {
              armed = false;
              dispatch({ type: "SET_ACTIVE_VIEW", activeView: "org" });
            }
          },
        );
        await open("/index.krs");
        armed = true;
        await compileNow();
        expect(result.current.state.activeView).toBe("org");
        expect(location.hash).toBe("#krs-org-root?file=%2Findex.krs");
        expect(pushState).not.toHaveBeenCalled();

        await act(async () => {
          result.current.dispatch({ type: "SELECT_FILE", path: "/c.krs", content: KRS });
        });
        expect(pushState).toHaveBeenCalledTimes(1);
        pushState.mockRestore();
      });

      // `SELECT_FILE` leaves the same `[]` each time, so the drill's commit
      // cannot be told by the path alone: the file switch ends the move, and
      // is the visitor's entry.
      it("pushes a file the visitor opens in the commit the drill lands in", async () => {
        let armed = false;
        const { result, open, compileNow, pushState } = await backToIndexKrs(
          "#krs-system-A?file=%2Findex.krs",
          false,
          (_state, dispatch) => {
            if (armed) {
              armed = false;
              dispatch({ type: "SELECT_FILE", path: "/c.krs", content: KRS });
            }
          },
        );
        await open("/index.krs");
        armed = true;
        await compileNow();
        expect(result.current.state.currentFilePath).toBe("/c.krs");
        expect(pushState.mock.calls.map((call) => call[2])).toEqual([
          "#krs-system-root?file=%2Fc.krs",
        ]);

        await act(async () => result.current.nav.navigateActiveView("org"));
        expect(pushState).toHaveBeenCalledTimes(2);
        pushState.mockRestore();
      });

      // Clicking the file they came from, once the entry's file is in, is
      // the visitor's own move: the entry's drill does not wait for it.
      it("ends the move when the visitor goes back to the file they left", async () => {
        const { result, open, compileNow, pushState } = await backToIndexKrs(
          "#krs-system-A?file=%2Findex.krs",
          false,
        );
        await open("/index.krs");
        await act(async () => {
          result.current.dispatch({ type: "SELECT_FILE", path: "/other.krs", content: OTHER });
        });
        await compileNow();
        expect(result.current.state.viewPath).toEqual([]);
        expect(pushState.mock.calls.map((call) => call[2])).toEqual([
          "#krs-system-root?file=%2Fother.krs",
        ]);
        await act(async () => {
          result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "org" });
        });
        expect(pushState).toHaveBeenCalledTimes(2);
      });

      it("stays on the open file when the entry's file does not open", async () => {
        const { result, open, pushState } = await backToIndexKrs(
          "#krs-system-A?file=%2Findex.krs",
          true,
        );
        await open("/index.krs", "failed");

        expect(result.current.state.currentFilePath).toBe("/other.krs");
        expect(result.current.state.viewPath).toEqual([]);
        expect(location.hash).toBe("#krs-system-root?file=%2Fother.krs");
        expect(pushState).not.toHaveBeenCalled();
        pushState.mockRestore();
      });

      it("does not apply the entry to a file the visitor opens before it lands", async () => {
        const { result, open, compileNow, pushState } = await backToIndexKrs(
          "#krs-system-A?file=%2Findex.krs",
          true,
        );
        await act(async () => {
          result.current.dispatch({ type: "SELECT_FILE", path: "/c.krs", content: KRS });
        });
        await open("/index.krs", "superseded");
        await compileNow();

        expect(result.current.state.currentFilePath).toBe("/c.krs");
        expect(result.current.state.viewPath).toEqual([]);
        expect(pushState.mock.calls.map((call) => call[2])).toEqual([
          "#krs-system-root?file=%2Fc.krs",
        ]);
        pushState.mockRestore();
      });
    });

    // The named file still compiles, so the hash's tab waits. The visitor's
    // tab clicks and drills are pushed, and the tab is not applied later over
    // where they went once the compile settles.
    it("ends the restoration on the visitor's own tab click or drill in the named file", async () => {
      history.replaceState(null, "", "#krs-deploy?file=%2Fmissing.krs");
      const pushState = vi.spyOn(history, "pushState");
      const { result, open, compileNow } = renderOnIndexKrs(false, { openAtMount: null });
      await open("/missing.krs", "opened", "");
      expect(pushState).not.toHaveBeenCalled();

      await act(async () => result.current.nav.navigateActiveView("org"));
      expect(pushState).toHaveBeenCalledTimes(1);
      await act(async () => {
        result.current.dispatch({
          type: "UPDATE_FILE_CONTENT",
          path: result.current.state.currentFilePath,
          content: KRS,
        });
      });
      await compileNow();
      expect(result.current.state.activeView).toBe("org");

      await act(async () => result.current.nav.navigateActiveView("system"));
      await act(async () => result.current.nav.navigateViewPath(["A"]));
      expect(pushState).toHaveBeenCalledTimes(3);
      pushState.mockRestore();
    });

    it("does not open a named file outside the open project", async () => {
      history.replaceState(null, "", "#krs-system-root?file=%2Fprojects%2Fother%2Fx.krs");
      const pushState = vi.spyOn(history, "pushState");
      const { result, onFileChange } = renderOnIndexKrs(true, {
        openAtMount: "/projects/p/index.krs",
        fileRoot: "/projects/p",
      });
      expect(onFileChange).not.toHaveBeenCalled();
      expect(location.hash).toBe("#krs-system-root?file=%2Fprojects%2Fp%2Findex.krs");
      await act(async () => result.current.nav.navigateActiveView("org"));
      expect(pushState).toHaveBeenCalledTimes(1);
      pushState.mockRestore();
    });

    // The file open before the named one has a tab of its own to switch to (#3285).
    const switchTab: AppAction = { type: "AUTO_SWITCH_VIEW", activeView: "deploy" };

    it("keeps the highlight when the file before switches tabs as the named file opens", async () => {
      history.replaceState(null, "", "#krs-system-root:X?file=%2Fplanned.krs");
      const { result, open } = renderOnIndexKrs(true);
      await act(async () => {
        result.current.dispatch(switchTab);
        await open("/planned.krs", "opened");
      });
      expect(result.current.state).toMatchObject({
        currentFilePath: "/planned.krs",
        activeView: "system",
        highlightedNodeId: "X",
      });
      expect(location.hash).toBe("#krs-system-root:X?file=%2Fplanned.krs");
    });

    it("drops the highlight when the file before switched tabs and the named file fails", async () => {
      history.replaceState(null, "", "#krs-system-root:X?file=%2Fbroken.krs");
      const pushState = vi.spyOn(history, "pushState");
      const { result, open } = renderOnIndexKrs(true);
      await act(async () => result.current.dispatch(switchTab));
      await open("/broken.krs", "failed");
      expect(result.current.state).toMatchObject({ activeView: "deploy", highlightedNodeId: null });
      expect(location.hash).toBe("#krs-deploy?file=%2Findex.krs");
      expect(pushState).not.toHaveBeenCalled();

      await act(async () =>
        result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "org" }),
      );
      expect(pushState).toHaveBeenCalledTimes(1);
      pushState.mockRestore();
    });

    it("stops waiting for the named file when it does not open", async () => {
      history.replaceState(null, "", "#krs-system-root?file=%2Fbroken.krs");
      const pushState = vi.spyOn(history, "pushState");
      const { result, open } = renderOnIndexKrs(true);
      await open("/broken.krs", "failed");

      expect(result.current.state.currentFilePath).toBe("/index.krs");
      expect(pushState).not.toHaveBeenCalled();
      await act(async () => {
        result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "org" });
      });
      expect(pushState).toHaveBeenCalledTimes(1);
      pushState.mockRestore();
    });
  });

  describe("pending highlight restoration (#1842)", () => {
    // #2818: with the index already populated on mount (Memory / Serve mode),
    // effect ② re-applies in the same flush as effect ①'s SET_ACTIVE_VIEW.
    // The attribute must come from the hash's view, not from the activeView
    // ref, which still holds the view being left; otherwise the deferred
    // dispatch overwrites `data-realized-node-id` with `data-node-id` and the
    // deploy container the hash names never lights.
    it("re-applies a deploy hash highlight on data-realized-node-id when the index is ready at mount", () => {
      history.replaceState(null, "", "#krs-deploy:ECommerce");
      const dispatch = makeDispatch();
      const nodePathIndex = new Map([["ECommerce", ["ECommerce"]]]);
      renderHook(() =>
        useHistoryNavigation(makeOptions({ dispatch, activeView: "system", nodePathIndex })),
      );

      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_HIGHLIGHTED_NODE",
        nodeId: "ECommerce",
        highlightAttribute: "data-realized-node-id",
      });
      expect(dispatch).not.toHaveBeenCalledWith(
        expect.objectContaining({
          type: "SET_HIGHLIGHTED_NODE",
          highlightAttribute: "data-node-id",
        }),
      );
    });

    it("re-applies the highlight when nodePathIndex becomes available (node + highlight)", async () => {
      history.replaceState(null, "", "#krs-system-Payment:Api");
      const dispatch = makeDispatch();
      let nodePathIndex = new Map<string, string[]>();

      const { rerender } = renderHook(() =>
        useHistoryNavigation(
          makeOptions({ dispatch, nodePathIndex, pathIndexState: compiledWith(nodePathIndex) }),
        ),
      );

      // Effect ① fires the initial highlight; the seed's VIEW_RESET (not modeled
      // here) would clear it. Drop those mount dispatches and assert the deferred
      // re-application only.
      dispatch.mockClear();

      nodePathIndex = new Map([["Payment", ["Payment"]]]);
      await act(async () => {
        rerender();
      });

      expect(dispatch).toHaveBeenCalledWith({ type: "SET_VIEW_PATH", path: ["Payment"] });
      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_HIGHLIGHTED_NODE",
        nodeId: "Api",
        highlightAttribute: "data-node-id",
      });
    });

    it("re-applies a highlight-only-at-root hash once the index populates", async () => {
      history.replaceState(null, "", "#krs-system-root:Api");
      const dispatch = makeDispatch();
      let nodePathIndex = new Map<string, string[]>();

      const { rerender } = renderHook(() =>
        useHistoryNavigation(
          makeOptions({ dispatch, nodePathIndex, pathIndexState: compiledWith(nodePathIndex) }),
        ),
      );

      // Empty index — no deferred re-application yet (would land before the
      // seed's VIEW_RESET).
      dispatch.mockClear();

      nodePathIndex = new Map([["Api", ["Api"]]]);
      await act(async () => {
        rerender();
      });

      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_HIGHLIGHTED_NODE",
        nodeId: "Api",
        highlightAttribute: "data-node-id",
      });
    });

    it("re-applies the highlight only once across further index changes", async () => {
      history.replaceState(null, "", "#krs-system-Payment:Api");
      const dispatch = makeDispatch();
      let nodePathIndex = new Map([["Payment", ["Payment"]]]);

      const { rerender } = renderHook(() =>
        useHistoryNavigation(makeOptions({ dispatch, nodePathIndex })),
      );

      // Index already populated on mount — effect ② applies once. Clear, then
      // recompute the index (e.g. user edits the file) and assert no re-fire.
      await act(async () => {
        rerender();
      });
      dispatch.mockClear();

      nodePathIndex = new Map([
        ["Payment", ["Payment"]],
        ["Extra", ["Extra"]],
      ]);
      await act(async () => {
        rerender();
      });

      expect(dispatch).not.toHaveBeenCalledWith({
        type: "SET_HIGHLIGHTED_NODE",
        nodeId: "Api",
        highlightAttribute: "data-node-id",
      });
    });
  });

  describe("state → hash sync", () => {
    it("pushes new hash when viewPath changes", async () => {
      const opts = makeOptions();
      const { rerender } = renderHook((p) => useHistoryNavigation(p), { initialProps: opts });

      const updated = { ...opts, viewPath: ["Payment"] };
      await act(async () => {
        rerender(updated);
      });

      expect(location.hash).toBe("#krs-system-Payment");
    });

    it("pushes new hash when activeView changes to deploy", async () => {
      const opts = makeOptions();
      const { rerender } = renderHook((p) => useHistoryNavigation(p), { initialProps: opts });

      const updated = { ...opts, activeView: "deploy" as const };
      await act(async () => {
        rerender(updated);
      });

      expect(location.hash).toBe("#krs-deploy");
    });

    it("appends :highlightNodeId to hash when highlightedNodeId is set", async () => {
      const opts = makeOptions({ activeView: "deploy" });
      history.replaceState(null, "", "#krs-deploy");

      const { rerender } = renderHook((p) => useHistoryNavigation(p), { initialProps: opts });

      await act(async () => {
        rerender({ ...opts, highlightedNodeId: "ECommerce" });
      });

      expect(location.hash).toBe("#krs-deploy:ECommerce");
    });

    it("removes :highlightNodeId from hash when highlightedNodeId becomes null", async () => {
      const opts = makeOptions({ activeView: "deploy", highlightedNodeId: "ECommerce" });
      history.replaceState(null, "", "#krs-deploy:ECommerce");

      const { rerender } = renderHook((p) => useHistoryNavigation(p), { initialProps: opts });

      await act(async () => {
        rerender({ ...opts, highlightedNodeId: null });
      });

      expect(location.hash).toBe("#krs-deploy");
    });
  });

  describe("popstate — browser back/forward", () => {
    it("dispatches SET_VIEW_PATH([]) when navigating to root hash", async () => {
      const dispatch = makeDispatch();
      renderHook(() => useHistoryNavigation(makeOptions({ dispatch })));
      dispatch.mockClear();

      history.replaceState(null, "", "#krs-system-root");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(dispatch).toHaveBeenCalledWith({ type: "SET_VIEW_PATH", path: [] });
    });

    it("dispatches SET_ACTIVE_VIEW when switching to deploy via popstate", async () => {
      const dispatch = makeDispatch();
      renderHook(() => useHistoryNavigation(makeOptions({ dispatch, activeView: "system" })));
      dispatch.mockClear();

      history.replaceState(null, "", "#krs-deploy");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_ACTIVE_VIEW",
        activeView: "deploy",
        highlightNodeId: null,
        highlightAttribute: "data-realized-node-id",
      });
    });

    it("passes highlightNodeId to SET_ACTIVE_VIEW when popstate hash has colon suffix", async () => {
      const dispatch = makeDispatch();
      renderHook(() => useHistoryNavigation(makeOptions({ dispatch, activeView: "system" })));
      dispatch.mockClear();

      history.replaceState(null, "", "#krs-deploy:ECommerce");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_ACTIVE_VIEW",
        activeView: "deploy",
        highlightNodeId: "ECommerce",
        highlightAttribute: "data-realized-node-id",
      });
    });

    it("dispatches SET_HIGHLIGHTED_NODE when popstate stays on same view with highlight", async () => {
      const dispatch = makeDispatch();
      renderHook(() => useHistoryNavigation(makeOptions({ dispatch, activeView: "deploy" })));
      dispatch.mockClear();

      history.replaceState(null, "", "#krs-deploy:ECommerce");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_HIGHLIGHTED_NODE",
        nodeId: "ECommerce",
        highlightAttribute: "data-realized-node-id",
      });
    });

    it("dispatches SET_HIGHLIGHTED_NODE with null when popstate stays on same view without highlight", async () => {
      const dispatch = makeDispatch();
      renderHook(() =>
        useHistoryNavigation(
          makeOptions({ dispatch, activeView: "deploy", highlightedNodeId: "ECommerce" }),
        ),
      );
      dispatch.mockClear();

      history.replaceState(null, "", "#krs-deploy");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_HIGHLIGHTED_NODE",
        nodeId: null,
        highlightAttribute: "data-realized-node-id",
      });
    });

    it("resolves nodeId via nodePathIndex in popstate", async () => {
      const nodePathIndex = new Map([["EC", ["Payment", "EC"]]]);
      const dispatch = makeDispatch();
      renderHook(() => useHistoryNavigation(makeOptions({ dispatch, nodePathIndex })));
      dispatch.mockClear();

      history.replaceState(null, "", "#krs-system-EC");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_VIEW_PATH",
        path: ["Payment", "EC"],
      });
    });

    it("falls back to root view on popstate when nodeId is not in nodePathIndex", async () => {
      const nodePathIndex = new Map([["Known", ["Known"]]]);
      const dispatch = makeDispatch();
      renderHook(() => useHistoryNavigation(makeOptions({ dispatch, nodePathIndex })));
      dispatch.mockClear();

      history.replaceState(null, "", "#krs-system-Unknown");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(dispatch).toHaveBeenCalledWith({ type: "SET_VIEW_PATH", path: [] });
    });

    it("resolves org team nodeId via orgPathIndex on popstate", async () => {
      // "platform-team" is a top-level org team; its path is ["platform-team"]
      const orgPathIndex = new Map([
        ["ec-team", ["ec-team"]],
        ["platform-team", ["platform-team"]],
        ["oncall", ["platform-team", "oncall"]],
      ]);
      const dispatch = makeDispatch();
      renderHook(() =>
        useHistoryNavigation(makeOptions({ dispatch, activeView: "org", orgPathIndex })),
      );
      dispatch.mockClear();

      history.replaceState(null, "", "#krs-org-platform-team:oncall");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_VIEW_PATH",
        path: ["platform-team"],
      });
      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_HIGHLIGHTED_NODE",
        nodeId: "oncall",
        highlightAttribute: "data-node-id",
      });
    });

    it("resolves sub-team nodeId via orgPathIndex on popstate (nested team)", async () => {
      // "oncall" is a sub-team under "platform-team"; viewPath = ["platform-team", "oncall"]
      const orgPathIndex = new Map([
        ["platform-team", ["platform-team"]],
        ["oncall", ["platform-team", "oncall"]],
      ]);
      const dispatch = makeDispatch();
      renderHook(() =>
        useHistoryNavigation(makeOptions({ dispatch, activeView: "org", orgPathIndex })),
      );
      dispatch.mockClear();

      history.replaceState(null, "", "#krs-org-oncall");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_VIEW_PATH",
        path: ["platform-team", "oncall"],
      });
    });

    it("does not use orgPathIndex for system hashes on popstate", async () => {
      // System nodeId should still use nodePathIndex, not orgPathIndex
      const nodePathIndex = new Map([["EC", ["Payment", "EC"]]]);
      const orgPathIndex = new Map([["EC", ["wrong-path"]]]);
      const dispatch = makeDispatch();
      renderHook(() =>
        useHistoryNavigation(makeOptions({ dispatch, nodePathIndex, orgPathIndex })),
      );
      dispatch.mockClear();

      history.replaceState(null, "", "#krs-system-EC");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_VIEW_PATH",
        path: ["Payment", "EC"],
      });
    });
  });

  describe("file switch — URL hash (Issue #811)", () => {
    it("pushes a new hash entry encoding the file when currentFilePath changes", async () => {
      const opts = makeOptions({ currentFilePath: "/a.krs" });
      const { rerender } = renderHook((p) => useHistoryNavigation(p), { initialProps: opts });

      await act(async () => {
        rerender({ ...opts, currentFilePath: "/b.krs" });
      });

      expect(location.hash).toBe("#krs-system-root?file=%2Fb.krs");
    });

    it("encodes the file in the hash on initial mount when no hash is present", () => {
      renderHook(() => useHistoryNavigation(makeOptions({ currentFilePath: "/a.krs" })));
      expect(location.hash).toBe("#krs-system-root?file=%2Fa.krs");
    });

    it("calls onFileChange on initial mount when the hash specifies a different file", () => {
      history.replaceState(null, "", "#krs-system-root?file=%2Fwanted.krs");
      const onFileChange = vi.fn<(path: string) => Promise<FileSelectionStatus>>(
        async () => "opened",
      );
      renderHook(() =>
        useHistoryNavigation(makeOptions({ currentFilePath: "/a.krs", onFileChange })),
      );
      expect(onFileChange).toHaveBeenCalledWith("/wanted.krs");
    });

    it("calls onFileChange on popstate when the hash specifies a different file", async () => {
      const onFileChange = vi.fn<(path: string) => Promise<FileSelectionStatus>>(
        async () => "opened",
      );
      renderHook(() =>
        useHistoryNavigation(makeOptions({ currentFilePath: "/a.krs", onFileChange })),
      );
      onFileChange.mockClear();

      history.replaceState(null, "", "#krs-system-root?file=%2Fb.krs");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(onFileChange).toHaveBeenCalledWith("/b.krs");
    });

    it("does not call onFileChange on popstate when the file is unchanged", async () => {
      const onFileChange = vi.fn<(path: string) => Promise<FileSelectionStatus>>(
        async () => "opened",
      );
      renderHook(() =>
        useHistoryNavigation(makeOptions({ currentFilePath: "/a.krs", onFileChange })),
      );
      onFileChange.mockClear();

      history.replaceState(null, "", "#krs-system-Payment?file=%2Fa.krs");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(onFileChange).not.toHaveBeenCalled();
    });

    it("does not push a history entry during a project-switch transient (currentFilePath: non-null → null)", async () => {
      const opts = makeOptions({ currentFilePath: "/a.krs" });
      const { rerender } = renderHook((p) => useHistoryNavigation(p), { initialProps: opts });

      const pushSpy = vi.spyOn(history, "pushState");
      const replaceSpy = vi.spyOn(history, "replaceState");
      pushSpy.mockClear();
      replaceSpy.mockClear();

      // SET_CURRENT_PROJECT reducer transiently sets currentFilePath to null.
      await act(async () => {
        rerender({ ...opts, currentFilePath: null });
      });

      expect(pushSpy).not.toHaveBeenCalled();
      expect(replaceSpy).not.toHaveBeenCalled();
      pushSpy.mockRestore();
      replaceSpy.mockRestore();
    });

    it("uses replaceState when the initial file is loaded after a project switch (null → non-null)", async () => {
      const opts = makeOptions({ currentFilePath: null });
      const { rerender } = renderHook((p) => useHistoryNavigation(p), { initialProps: opts });

      const pushSpy = vi.spyOn(history, "pushState");
      const replaceSpy = vi.spyOn(history, "replaceState");
      pushSpy.mockClear();
      replaceSpy.mockClear();

      // useProjectInitialization → selectFile(index.krs) — first non-null after
      // a project switch must replace, not push, or the forward stack is wiped.
      await act(async () => {
        rerender({ ...opts, currentFilePath: "/b/index.krs" });
      });

      expect(pushSpy).not.toHaveBeenCalled();
      expect(replaceSpy).toHaveBeenCalled();
      pushSpy.mockRestore();
      replaceSpy.mockRestore();
    });

    // ADR-4289: the entry of the empty tab a file opened on is replaced. One
    // whose tab had settled is not: a diff swap leaves a System tab that shows
    // the open file.
    it.each([
      ["replaces", "while the opening settles", false, 1],
      ["keeps", "after the opening settled on System", true, 2],
    ])(
      "%s the entry of the tab an automatic switch leaves %s",
      async (_verb, _when, kept, adds) => {
        const opts = makeOptions({ currentFilePath: "/a.krs" });
        const { rerender } = renderHook((p) => useHistoryNavigation(p), { initialProps: opts });
        const pushSpy = vi.spyOn(history, "pushState");
        pushSpy.mockClear();
        const opened = { ...opts, currentFilePath: "/b.krs", viewResets: 1, tabSettled: false };
        await act(async () => rerender(opened));
        if (kept) await act(async () => rerender({ ...opened, tabSettled: true }));
        await act(async () =>
          rerender({ ...opened, tabSettled: true, activeView: "org", autoSwitches: 1 }),
        );
        expect(location.hash).toBe("#krs-org-root?file=%2Fb.krs");
        expect(pushSpy).toHaveBeenCalledTimes(adds);
        pushSpy.mockRestore();
      },
    );

    it("uses pushState when the user switches files within a project (non-null → non-null)", async () => {
      const opts = makeOptions({ currentFilePath: "/a.krs" });
      const { rerender } = renderHook((p) => useHistoryNavigation(p), { initialProps: opts });

      const pushSpy = vi.spyOn(history, "pushState");
      const replaceSpy = vi.spyOn(history, "replaceState");
      pushSpy.mockClear();
      replaceSpy.mockClear();

      await act(async () => {
        rerender({ ...opts, currentFilePath: "/b.krs" });
      });

      expect(pushSpy).toHaveBeenCalled();
      expect(replaceSpy).not.toHaveBeenCalled();
      pushSpy.mockRestore();
      replaceSpy.mockRestore();
    });
  });

  describe("feedback loop prevention", () => {
    it("does not push extra history entry after popstate", async () => {
      const dispatch = makeDispatch();
      renderHook(() => useHistoryNavigation(makeOptions({ dispatch })));

      const pushStateSpy = vi.spyOn(history, "pushState");
      pushStateSpy.mockClear();

      history.replaceState(null, "", "#krs-system-root");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      // Allow microtask queue to flush
      await act(async () => {
        await Promise.resolve();
      });

      expect(pushStateSpy).not.toHaveBeenCalled();
      pushStateSpy.mockRestore();
    });
  });

  describe("navigateActiveView / navigateViewPath", () => {
    it("navigateActiveView dispatches SET_ACTIVE_VIEW", () => {
      const dispatch = makeDispatch();
      const { result } = renderHook(() => useHistoryNavigation(makeOptions({ dispatch })));
      dispatch.mockClear();

      act(() => {
        result.current.navigateActiveView("org");
      });

      expect(dispatch).toHaveBeenCalledWith({ type: "SET_ACTIVE_VIEW", activeView: "org" });
    });

    it("navigateViewPath dispatches SET_VIEW_PATH", () => {
      const dispatch = makeDispatch();
      const { result } = renderHook(() => useHistoryNavigation(makeOptions({ dispatch })));
      dispatch.mockClear();

      act(() => {
        result.current.navigateViewPath(["Payment"]);
      });

      expect(dispatch).toHaveBeenCalledWith({ type: "SET_VIEW_PATH", path: ["Payment"] });
    });
  });

  describe("org tree view — URL sync", () => {
    it("updates hash to #krs-org-tree when isOrgTreeView becomes true on org tab", async () => {
      const opts = makeOptions({ activeView: "org", viewPath: [], isOrgTreeView: false });
      history.replaceState(null, "", "#krs-org-root");

      const { rerender } = renderHook((p) => useHistoryNavigation(p), { initialProps: opts });

      await act(async () => {
        rerender({ ...opts, isOrgTreeView: true });
      });

      expect(location.hash).toBe("#krs-org-tree");
    });

    it("restores to #krs-org-root hash when tree view is disabled", async () => {
      const opts = makeOptions({ activeView: "org", viewPath: [], isOrgTreeView: true });
      history.replaceState(null, "", "#krs-org-tree");

      const { rerender } = renderHook((p) => useHistoryNavigation(p), { initialProps: opts });

      await act(async () => {
        rerender({ ...opts, isOrgTreeView: false });
      });

      expect(location.hash).toBe("#krs-org-root");
    });

    it("calls setIsOrgTreeView(true) on initial mount when hash is #krs-org-tree", () => {
      history.replaceState(null, "", "#krs-org-tree");
      const setIsOrgTreeView = vi.fn<() => void>();

      renderHook(() =>
        useHistoryNavigation(makeOptions({ activeView: "system", setIsOrgTreeView })),
      );

      expect(setIsOrgTreeView).toHaveBeenCalledWith(true);
    });

    it("calls setIsOrgTreeView(true) when popstate navigates to #krs-org-tree", async () => {
      const setIsOrgTreeView = vi.fn<() => void>();
      renderHook(() => useHistoryNavigation(makeOptions({ setIsOrgTreeView })));
      setIsOrgTreeView.mockClear();

      history.replaceState(null, "", "#krs-org-tree");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(setIsOrgTreeView).toHaveBeenCalledWith(true);
    });

    it("calls setIsOrgTreeView(false) when popstate navigates away from tree view", async () => {
      const setIsOrgTreeView = vi.fn<() => void>();
      renderHook(() =>
        useHistoryNavigation(
          makeOptions({ activeView: "org", isOrgTreeView: true, setIsOrgTreeView }),
        ),
      );
      setIsOrgTreeView.mockClear();

      history.replaceState(null, "", "#krs-org-root");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(setIsOrgTreeView).toHaveBeenCalledWith(false);
    });
  });
});
