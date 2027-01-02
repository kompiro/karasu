import {
  nodePathRefId,
  parseNodePathRefId,
  UNASSIGNED_SYSTEM_ID,
  type Project,
  type DirEntry,
  type DisplayMode,
} from "@karasu-tools/core";
import type { CompareSource } from "../fs/compare-source";
import { isAtOrBelow, pathAfterMove } from "../utils/path-scope";

/**
 * Every diagram view, as a value so a test can walk it: each one needs a tab in
 * `DiagramTabBar` and a row in the Diagram views table of `docs/tools/app.md` /
 * `app.ja.md` (TPL-1716, `components/preview-surface-docs.test.tsx`).
 */
export const ACTIVE_VIEWS = ["system", "deploy", "org", "matrix"] as const;

export type ActiveView = (typeof ACTIVE_VIEWS)[number];

export interface AppState {
  // プロジェクト管理
  currentProject: Project | null;
  projects: Project[];
  // ファイル管理
  currentFilePath: string | null;
  /**
   * Names the document in the editor, which keeps its undo history and cursor
   * per document (#4100). It comes from the path the file was opened under
   * (`documentKeyFor`), and a rename leaves it alone: what is being typed goes on.
   */
  documentKey: string;
  fileContent: string;
  /** What the last `SELECT_FILE` brought from the store. A new object each time (#4075). */
  loadedFile: { path: string; content: string } | null;
  fileTree: DirEntry[];
  /**
   * Last `.krs` file the user opened (Issue #811). Used as the preview entry
   * so that opening a non-`.krs` file (e.g. `.krs.style`, `.md`) does not blank
   * out the diagram. Null until the user opens any `.krs`; reset on project switch.
   */
  lastKrsFilePath: string | null;
  // ビュー
  viewPath: string[];
  activeView: ActiveView;
  /**
   * How many times the view was reset, which is how many times a file was
   * opened: every reset puts the tab back to System. `useAutoSwitchView`
   * switches once per opening (ADR-4289).
   */
  viewResets: number;
  /**
   * How many times the app chose the tab itself (`AUTO_SWITCH_VIEW`). The
   * history replaces the entry of the empty tab a file opened on when such a
   * switch leaves it (ADR-4289).
   */
  autoSwitches: number;
  selectedDeployBlockId: string | null;
  // クロスナビゲーション
  highlightedNodeId: string | null;
  /**
   * The SVG attribute `highlightedNodeId` is matched against (#2818). The id
   * space is a property of whoever hands the id over, not of the pane that
   * receives it: a deploy-jump button hands over a node id, which the deploy
   * view marks on the realizing container as `data-realized-node-id`, while
   * the outline hands over that view's own element ids on `data-node-id`.
   * Every producer that omits it gets `data-node-id`.
   */
  highlightAttribute: HighlightAttribute;
  /**
   * The highlighted node's full path in the model, when the producer knows it:
   * ids repeat across organizations and systems (#4237, #2935), so the pane then
   * marks only that node's card. It is not always the card's `data-node-path`;
   * `utils/node-card.ts` compares the two. Null: the first card of the id.
   */
  highlightedNodePath: string | null;
  // UI
  displayMode: DisplayMode;
  loading: boolean;
  /**
   * Set when ProjectMode bootstrap fails (e.g. OPFS unavailable in private
   * browsing, quota exceeded, corrupt project metadata). Surfaces an error
   * screen instead of an indefinite "Loading…" hang (#1530).
   */
  initError: string | null;
  /**
   * Source to compare the current file against in diff mode
   * (Issue #650 file source, #739 pasted source, #740 snapshot source).
   * When non-null, diff views render a graphical diff between the current entry
   * path and the resolved content of this source.
   */
  compareSource: CompareSource | null;
  /**
   * When true, the diff direction is flipped (Issue #765 part A): the compare
   * source acts as the after-side and the project entry as the before-side.
   * Auto-resets to `false` whenever the compare source or project changes.
   */
  diffSwapped: boolean;
}

export const initialState: AppState = {
  currentProject: null,
  projects: [],
  currentFilePath: null,
  documentKey: "",
  fileContent: "",
  loadedFile: null,
  fileTree: [],
  lastKrsFilePath: null,
  viewPath: [],
  activeView: "system",
  viewResets: 0,
  autoSwitches: 0,
  selectedDeployBlockId: null,
  highlightedNodeId: null,
  highlightAttribute: "data-node-id",
  highlightedNodePath: null,
  displayMode: "shape",
  loading: true,
  initError: null,
  compareSource: null,
  diffSwapped: false,
};

/**
 * `.krs` files only — `.krs.style` and other extensions are excluded so opening
 * a stylesheet does not change the preview root (Issue #811).
 */
function isKrsFile(path: string): boolean {
  return path.endsWith(".krs");
}

/**
 * View-state fields reset whenever the preview root changes (project switch or
 * file selection). Kept in one place so adding a view-state field can't drift
 * between SET_CURRENT_PROJECT and SELECT_FILE. The `[]` is never mutated (state
 * is treated immutably), so sharing the reference is safe.
 */
const VIEW_RESET: Pick<
  AppState,
  | "viewPath"
  | "activeView"
  | "selectedDeployBlockId"
  | "highlightedNodeId"
  | "highlightAttribute"
  | "highlightedNodePath"
> = {
  viewPath: [],
  activeView: "system",
  selectedDeployBlockId: null,
  highlightedNodeId: null,
  highlightAttribute: "data-node-id",
  highlightedNodePath: null,
};

/** The reset of the view, counted. Every reset goes through here (ADR-4289). */
function resetView({ viewResets }: AppState) {
  return { ...VIEW_RESET, viewResets: viewResets + 1 };
}

/**
 * The SVG attribute a highlight is matched against (#2818). `data-node-id`
 * marks a node in the system and org views and a unit in the deploy view;
 * `data-realized-node-id` marks, on a deploy container, the node it realizes.
 */
export type HighlightAttribute = "data-node-id" | "data-realized-node-id";

export type AppAction =
  | { type: "SET_PROJECTS"; projects: Project[] }
  | { type: "SET_CURRENT_PROJECT"; project: Project }
  | { type: "SELECT_FILE"; path: string; content: string }
  | { type: "RESET_FILE_VIEW" }
  | { type: "FILE_OR_FOLDER_MOVED"; from: string; to: string }
  | { type: "FILE_OR_FOLDER_DELETED"; path: string }
  /**
   * New content for `path`, as the dispatcher last saw it open. Ignored when
   * another file is selected by then: that file's next save would write it.
   */
  | { type: "UPDATE_FILE_CONTENT"; path: string | null; content: string }
  | { type: "SET_FILE_TREE"; tree: DirEntry[] }
  | { type: "SET_VIEW_PATH"; path: string[] }
  /**
   * These ids of top-level nodes became those of a system too, so a path that starts
   * with one names the system from now on (`useSharedIdPaths`, #4357).
   */
  | { type: "TOP_LEVEL_IDS_SHARED"; sharedById: ReadonlyMap<string, boolean> }
  | {
      type: "SET_ACTIVE_VIEW";
      activeView: ActiveView;
      highlightNodeId?: string | null;
      highlightAttribute?: HighlightAttribute;
      highlightNodePath?: string | null;
    }
  /**
   * The tab chosen for a file that has no system view (`useAutoSwitchView`).
   * Ignored once another tab is open: a deep link restored in the same commit
   * has chosen one, with a drill that a switch would clear (#4241).
   */
  | { type: "AUTO_SWITCH_VIEW"; activeView: ActiveView }
  | {
      type: "SET_HIGHLIGHTED_NODE";
      nodeId: string | null;
      highlightAttribute?: HighlightAttribute;
      nodePath?: string | null;
    }
  | { type: "SET_LOADING"; loading: boolean }
  | { type: "SET_INIT_ERROR"; error: string | null }
  | { type: "SET_SELECTED_DEPLOY_BLOCK"; id: string | null }
  | { type: "ADD_PROJECT"; project: Project }
  | { type: "REMOVE_PROJECT"; id: string }
  | { type: "RENAME_PROJECT"; id: string; name: string }
  | { type: "SET_DISPLAY_MODE"; displayMode: DisplayMode }
  | { type: "SET_COMPARE_SOURCE"; source: CompareSource | null }
  | { type: "TOGGLE_DIFF_SWAPPED" };

function documentKeyFor({ currentFilePath, documentKey }: AppState, path: string): string {
  if (path === currentFilePath) return documentKey;
  // The open file was renamed from `path`, and another file has that name now.
  // No path ends in a slash, so the key cannot be one another file gets.
  return path === documentKey ? `${path}/` : path;
}

/** The same object when it was not moved: a new one is another compare (#4540). */
function comparedAfterMove(
  source: CompareSource | null,
  from: string,
  to: string,
): CompareSource | null {
  if (source?.kind !== "file") return source;
  const path = pathAfterMove(source.path, from, to);
  return path === source.path ? source : { ...source, path };
}

function entryAfterOpening(path: string, entry: string | null): string | null {
  if (path === "") return null;
  return isKrsFile(path) ? path : entry;
}

/**
 * The open project may have a new name in the list (#4478). One that is not in it
 * stays open: a list may be older than the project.
 */
function withProjects(state: AppState, projects: Project[]): AppState {
  const { currentProject } = state;
  if (!currentProject) return { ...state, projects };
  const listed = projects.find(({ id }) => id === currentProject.id) ?? currentProject;
  return { ...state, projects, currentProject: listed };
}

/** What is left open when a file or a folder is deleted. */
function afterDeletion(state: AppState, deleted: string): AppState {
  const { currentFilePath, lastKrsFilePath, compareSource } = state;
  const comparedIsGone = compareSource?.kind === "file" && isAtOrBelow(compareSource.path, deleted);
  const openIsGone = !!currentFilePath && isAtOrBelow(currentFilePath, deleted);
  const entryIsGone = !!lastKrsFilePath && isAtOrBelow(lastKrsFilePath, deleted);
  return {
    ...state,
    // Another file is drawn when the entry alone is gone too (#4540).
    ...((openIsGone || entryIsGone) && resetView(state)),
    ...(openIsGone && {
      currentFilePath: "",
      documentKey: "",
      fileContent: "",
    }),
    lastKrsFilePath: openIsGone || entryIsGone ? null : lastKrsFilePath,
    ...(comparedIsGone && { compareSource: null, diffSwapped: false }),
  };
}

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "SET_PROJECTS":
      return withProjects(state, action.projects);

    case "SET_CURRENT_PROJECT":
      return {
        ...state,
        ...resetView(state),
        currentProject: action.project,
        currentFilePath: null,
        documentKey: "",
        fileContent: "",
        fileTree: [],
        lastKrsFilePath: null,
        compareSource: null,
        diffSwapped: false,
      };

    case "SELECT_FILE":
      return {
        ...state,
        ...resetView(state),
        currentFilePath: action.path,
        documentKey: documentKeyFor(state, action.path),
        fileContent: action.content,
        loadedFile: { path: action.path, content: action.content },
        lastKrsFilePath: entryAfterOpening(action.path, state.lastKrsFilePath),
      };

    case "RESET_FILE_VIEW":
      return { ...state, ...resetView(state) };

    // The open file, the diagram's entry and the compared file can be three
    // files (#4082). The buffer stays: what was typed while the file was being
    // moved is in it, and may be nowhere else.
    case "FILE_OR_FOLDER_MOVED": {
      const { currentFilePath, lastKrsFilePath, compareSource } = state;
      const openPath = currentFilePath && pathAfterMove(currentFilePath, action.from, action.to);
      const entryPath = lastKrsFilePath && pathAfterMove(lastKrsFilePath, action.from, action.to);
      const openIsMoved = openPath !== currentFilePath;
      // Without its extension it is no entry: another file is drawn (#4540).
      const entryIsLost = !!entryPath && !isKrsFile(entryPath);
      return {
        ...state,
        ...((openIsMoved || entryIsLost) && resetView(state)),
        currentFilePath: openPath,
        // A rename can take the extension away, or give it to the open file.
        lastKrsFilePath:
          openIsMoved && openPath && isKrsFile(openPath)
            ? openPath
            : entryPath && isKrsFile(entryPath)
              ? entryPath
              : null,
        compareSource: comparedAfterMove(compareSource, action.from, action.to),
      };
    }

    case "FILE_OR_FOLDER_DELETED":
      return afterDeletion(state, action.path);

    case "UPDATE_FILE_CONTENT":
      if (action.path !== state.currentFilePath) return state;
      return { ...state, fileContent: action.content };

    case "SET_FILE_TREE":
      return { ...state, fileTree: action.tree };

    case "SET_VIEW_PATH":
      return { ...state, viewPath: action.path };

    case "TOP_LEVEL_IDS_SHARED": {
      // The paths of the org view are those of teams.
      if (state.activeView === "org") return state;
      const respell = (path: string[]) => {
        const isLong = path[0] === UNASSIGNED_SYSTEM_ID;
        const node = isLong ? path.slice(1) : path;
        const isShared = action.sharedById.get(node[0]);
        if (isShared === undefined || isShared === isLong) return path;
        return isShared ? [UNASSIGNED_SYSTEM_ID, ...node] : node;
      };
      const { viewPath, highlightedNodePath } = state;
      return {
        ...state,
        viewPath: respell(viewPath),
        highlightedNodePath:
          highlightedNodePath && nodePathRefId(respell(parseNodePathRefId(highlightedNodePath))),
      };
    }

    case "AUTO_SWITCH_VIEW":
      if (state.activeView !== "system") return state;
      return {
        ...appReducer(state, { type: "SET_ACTIVE_VIEW", activeView: action.activeView }),
        autoSwitches: state.autoSwitches + 1,
      };

    case "SET_ACTIVE_VIEW":
      return {
        ...state,
        activeView: action.activeView,
        viewPath: [],
        highlightedNodeId: action.highlightNodeId ?? null,
        highlightedNodePath: action.highlightNodePath ?? null,
        highlightAttribute: action.highlightAttribute ?? "data-node-id",
      };

    case "SET_HIGHLIGHTED_NODE":
      return {
        ...state,
        highlightedNodeId: action.nodeId,
        highlightedNodePath: action.nodePath ?? null,
        highlightAttribute: action.highlightAttribute ?? "data-node-id",
      };

    case "SET_LOADING":
      return { ...state, loading: action.loading };

    case "SET_INIT_ERROR":
      return { ...state, initError: action.error };

    case "SET_SELECTED_DEPLOY_BLOCK":
      return { ...state, selectedDeployBlockId: action.id };

    case "ADD_PROJECT":
      // It is there when the list was read again since it was made (#4478).
      if (state.projects.some(({ id }) => id === action.project.id)) return state;
      return { ...state, projects: [...state.projects, action.project] };

    case "REMOVE_PROJECT":
      return {
        ...state,
        projects: state.projects.filter((p) => p.id !== action.id),
        currentProject: state.currentProject?.id === action.id ? null : state.currentProject,
      };

    case "RENAME_PROJECT":
      return {
        ...state,
        projects: state.projects.map((p) => (p.id === action.id ? { ...p, name: action.name } : p)),
        currentProject:
          state.currentProject?.id === action.id
            ? { ...state.currentProject, name: action.name }
            : state.currentProject,
      };

    case "SET_DISPLAY_MODE":
      return { ...state, displayMode: action.displayMode };

    case "SET_COMPARE_SOURCE":
      return { ...state, compareSource: action.source, diffSwapped: false };

    case "TOGGLE_DIFF_SWAPPED":
      return state.compareSource ? { ...state, diffSwapped: !state.diffSwapped } : state;

    default:
      return state;
  }
}
