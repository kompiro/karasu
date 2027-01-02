// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useReducer, useState } from "react";
import { appReducer, initialState, type AppAction, type AppState } from "../state/app-reducer.js";
import type { parseHash } from "./history-hash.js";
import type { FileSelectionStatus } from "./useFileSelection.js";
import { useHistoryNavigation } from "./useHistoryNavigation.js";

/**
 * Every field a deep link restores, through Project mode's cold-boot order,
 * which wipes it (TPL-1842): mount with the hash while the seed file is open →
 * the hook restores and asks for the file the hash names → that file lands
 * (`SELECT_FILE` → `VIEW_RESET`, #3598). The seed's index is compiled from the
 * start, so only the hook's own waiting keeps the values from being applied
 * before the reset. Memory and Serve mode's order, where the seed is the named
 * file and the index fills in after it, is the #3284 test in
 * `useHistoryNavigation.test.ts`.
 *
 * The table is a `Record` over the fields `parseHash` returns, so a new
 * restorable field does not compile until it has a row here, and the row then
 * has to survive the reset (and be re-applied only once) like every other.
 */

type ParsedHash = NonNullable<ReturnType<typeof parseHash>>;

interface Harness {
  state: AppState;
  orgTree: boolean;
  entityView: boolean;
}

interface Row {
  /** A hash that restores this field. It names a file the seed does not open. */
  hash: string;
  /**
   * Each part of the field the hash restores, true when it is back in the
   * state. Checked one by one, so a re-apply of any part is seen.
   */
  restored: (h: Harness) => boolean[];
  /** The visitor's own navigation away from it. */
  leave: (
    h: Harness & {
      dispatch: (a: AppAction) => void;
      setOrgTree: (v: boolean) => void;
      setEntityView: (v: boolean) => void;
    },
  ) => void;
}

/** The file the project switch opened before the hook mounted. */
const SEED_FILE = "/index.krs";
/** The file the hash names, which the hook opens after the seed's (#3598). */
const FILE = "/b.krs";
const MODEL = "system S {\n  service A {}\n}\n";
/** Far more than one boot and one navigation dispatch. */
const MAX_DISPATCHES = 200;
const FILE_QUERY = "?file=%2Fb.krs";

const ROWS: Record<keyof ParsedHash, Row> = {
  activeView: {
    hash: `#krs-deploy${FILE_QUERY}`,
    restored: ({ state }) => [state.activeView === "deploy"],
    leave: ({ dispatch }) => dispatch({ type: "SET_ACTIVE_VIEW", activeView: "system" }),
  },
  nodeId: {
    hash: `#krs-system-A${FILE_QUERY}`,
    restored: ({ state }) => [state.viewPath.join("/") === "A"],
    leave: ({ dispatch }) => dispatch({ type: "SET_VIEW_PATH", path: [] }),
  },
  highlightNodeId: {
    hash: `#krs-system-root:A${FILE_QUERY}`,
    restored: ({ state }) => [state.highlightedNodeId === "A"],
    leave: ({ dispatch }) =>
      dispatch({ type: "SET_HIGHLIGHTED_NODE", nodeId: null, highlightAttribute: "data-node-id" }),
  },
  // The two sub-modes live in component state the hook is handed, not in the
  // reducer, so `VIEW_RESET` cannot wipe them; their rows hold that.
  isOrgTreeView: {
    hash: `#krs-org-tree${FILE_QUERY}`,
    restored: ({ state, orgTree }) => [state.activeView === "org", orgTree],
    leave: ({ setOrgTree, dispatch }) => {
      setOrgTree(false);
      dispatch({ type: "SET_ACTIVE_VIEW", activeView: "system" });
    },
  },
  isEntityView: {
    hash: `#krs-entity-A${FILE_QUERY}`,
    restored: ({ state, entityView }) => [state.viewPath.join("/") === "A", entityView],
    leave: ({ setEntityView, dispatch }) => {
      setEntityView(false);
      dispatch({ type: "SET_VIEW_PATH", path: [] });
    },
  },
  filePath: {
    hash: `#krs-system-root${FILE_QUERY}`,
    restored: ({ state }) => [state.currentFilePath === FILE],
    leave: ({ dispatch }) => dispatch({ type: "SELECT_FILE", path: SEED_FILE, content: MODEL }),
  },
};

/**
 * The hook on the real reducer, with a node-path index that stays empty until
 * `fillIndex()` (a model compiled a render after the seed), and the two
 * sub-mode flags as the component state the app hands it. `held` keeps the named
 * file's compile from settling until `settle()`; with `empty` it yields nothing
 * to drill into. The index is the seed file's until then (#3285).
 */
function boot({ held = false, empty = false } = {}) {
  let generation = 1;
  let dispatches = 0;
  /** Files the hook asked to open, read once the test lets them land. */
  const requested: string[] = [];
  const hook = renderHook(() => {
    // The project switch opened the seed file before the hook mounted (#3598).
    const [state, rawDispatch] = useReducer(appReducer, {
      ...initialState,
      currentFilePath: SEED_FILE,
      fileContent: MODEL,
    });
    // A restoration that is re-applied on every render dispatches forever; cap
    // it so that fails here instead of hanging the run.
    const dispatch = (action: AppAction) => {
      if (++dispatches > MAX_DISPATCHES) throw new Error(`dispatch loop (last: ${action.type})`);
      rawDispatch(action);
    };
    const [orgTree, setOrgTree] = useState(false);
    const [entityView, setEntityView] = useState(false);
    // The seed file's index is already compiled at mount, so what holds the
    // restoration back is the hook waiting for the named file, not an empty
    // index (that order is the #3284 test).
    const compiling = held && state.currentFilePath === FILE;
    const nodePathIndex = new Map<string, string[]>(
      empty && !compiling
        ? []
        : Array.from({ length: generation }, (_, i) => [i === 0 ? "A" : `N${i}`, ["A"]]),
    );
    useHistoryNavigation({
      activeView: state.activeView,
      viewPath: state.viewPath,
      currentFilePath: state.currentFilePath,
      nodePathIndex,
      pathIndexState: compiling ? "compiling" : "current",
      dispatch,
      isOrgTreeView: orgTree,
      setIsOrgTreeView: setOrgTree,
      isEntityView: entityView,
      setIsEntityView: setEntityView,
      highlightedNodeId: state.highlightedNodeId,
      onFileChange: (path: string): Promise<FileSelectionStatus> => {
        requested.push(path);
        return Promise.resolve("opened");
      },
    });
    return { state, dispatch, orgTree, entityView, setOrgTree, setEntityView };
  });
  return {
    ...hook,
    /** The files the hook asked for are read, each through `SELECT_FILE`. */
    landRequestedFiles: () => {
      for (const path of requested.splice(0)) {
        hook.result.current.dispatch({ type: "SELECT_FILE", path, content: MODEL });
      }
    },
    /** The named file's compile settles. */
    settle: () => {
      held = false;
    },
    /** The model's index changes (gains an entry). */
    fillIndex: () => {
      generation++;
    },
  };
}

describe.each(Object.keys(ROWS) as (keyof ParsedHash)[])(
  "restoring %s from a deep link",
  (field) => {
    const row = ROWS[field];

    beforeEach(() => {
      history.replaceState(null, "", row.hash);
    });

    afterEach(() => {
      cleanup();
      history.replaceState(null, "", "/");
    });

    /**
     * Project mode's cold boot: the switch has the seed file open when the
     * hook mounts, the file the hash names lands after it (its `SELECT_FILE`
     * resets the view).
     */
    async function bootPastTheReset() {
      const h = boot();
      await act(async () => {
        h.landRequestedFiles();
      });
      await act(async () => {
        h.rerender();
      });
      return h;
    }

    it("survives the seed's view reset", async () => {
      const h = await bootPastTheReset();
      expect(row.restored(h.result.current).every(Boolean)).toBe(true);
    });

    it("is re-applied once, not again after the visitor leaves it", async () => {
      const h = await bootPastTheReset();
      await act(async () => {
        row.leave(h.result.current);
      });
      expect(row.restored(h.result.current).some(Boolean)).toBe(false);
      // Later renders, with the index changing and any file the hook asked
      // for landing, re-apply nothing.
      h.fillIndex();
      await act(async () => {
        h.landRequestedFiles();
        h.rerender();
      });
      expect(row.restored(h.result.current).some(Boolean)).toBe(false);
    });
  },
);

// The signal is the compile of the opened file, not what the index holds (#3285).
describe.each(["activeView", "highlightNodeId"] as const)("restoring %s", (field) => {
  beforeEach(() => {
    history.replaceState(null, "", ROWS[field].hash);
  });
  afterEach(() => {
    cleanup();
    history.replaceState(null, "", "/");
  });

  it.each([
    ["fills the index", false],
    ["leaves the index empty", true],
  ])("waits for the file's compile, also when it %s", async (_when, empty) => {
    const h = boot({ held: true, empty });
    await act(async () => h.landRequestedFiles());
    // The index still holds the seed file's nodes: its size says nothing.
    expect(ROWS[field].restored(h.result.current).some(Boolean)).toBe(false);
    h.settle();
    await act(async () => h.rerender());
    expect(ROWS[field].restored(h.result.current).every(Boolean)).toBe(true);
  });
});
