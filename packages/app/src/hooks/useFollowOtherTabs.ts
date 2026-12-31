import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { FileSystemProvider, Project } from "@karasu-tools/core";
import { META_PATH, type ProjectManager } from "../fs/project-manager.js";
import { SerialQueue } from "../fs/serial-queue.js";
import { isTabStore, type OutsideEvent } from "../fs/tab-store.js";
import { useTranslation } from "../i18n/index.js";
import type { AppAction, AppState } from "../state/app-reducer.js";
import { errorDetail } from "../utils/error-detail.js";
import { onTabShown } from "../utils/on-tab-shown.js";
import { isAtOrBelow } from "../utils/path-scope.js";
import type { EditorSaves } from "./useEditorSaves.js";
import { useLatestRef } from "./useLatestRef.js";

interface UseFollowOtherTabsArgs {
  fs: FileSystemProvider;
  pm: ProjectManager;
  state: AppState;
  dispatch: Dispatch<AppAction>;
  navigateToProject: (project: Project) => void;
  followFileChange: (from: string, to: string | null) => void;
  editorSavesRef: RefObject<EditorSaves | null>;
  reportError: (message: string) => void;
}

/** Props of `AppShell` through which the diagram is read again. */
interface FollowOtherTabs {
  recompileRef: RefObject<(() => void) | null>;
  sourceRevision: number;
}

/**
 * The open file is loaded once the other tab has paused for this long. Loaded at
 * every key pressed there, its edits would fill the undo history here.
 */
const PAUSE_MS = 300;

/** The files the app has in use: the open one, the diagram's entry, and the compared one. */
function filesInUse({ currentFilePath, lastKrsFilePath, compareSource }: AppState): string[] {
  const compared = compareSource?.kind === "file" ? compareSource.path : null;
  return [currentFilePath, lastKrsFilePath, compared].filter((path) => !!path) as string[];
}

/**
 * `receive` hands what it gets to `handleRef`, but not before the app has started:
 * until then it opens files that the events may be about.
 */
function useHeldWhileLoading(loading: boolean) {
  const handleRef = useRef<((event: OutsideEvent) => void) | null>(null);
  const heldRef = useRef<OutsideEvent[]>([]);
  const loadingRef = useLatestRef(loading);
  const receive = useCallback(
    (event: OutsideEvent) => {
      if (loadingRef.current) heldRef.current.push(event);
      else handleRef.current?.(event);
    },
    [loadingRef],
  );
  useEffect(() => {
    if (loading) return;
    // Not within the effect, where nothing can be committed at once.
    queueMicrotask(() => {
      for (const event of heldRef.current.splice(0)) handleRef.current?.(event);
    });
  }, [loading]);
  return { receive, handleRef };
}

/**
 * Keeps the diagram, the open file and the project list in line with what other
 * tabs do (#4478). Each write there is heard of as it happens; coming back to this
 * tab reads everything anew, for the writes that nobody told of.
 *
 * What was typed here is never written over what is there: the saves and the
 * questions of #4075 do the comparing, and this hook only sees to it that they
 * happen under the name that the file has by now.
 */
export function useFollowOtherTabs({
  fs,
  pm,
  state,
  dispatch,
  navigateToProject,
  followFileChange,
  editorSavesRef,
  reportError,
}: UseFollowOtherTabsArgs): FollowOtherTabs {
  const recompileRef = useRef<(() => void) | null>(null);
  const [sourceRevision, setSourceRevision] = useState(0);
  const { t } = useTranslation();
  const latestRef = useLatestRef({ state, navigateToProject, followFileChange, reportError, t });
  const { receive, handleRef } = useHeldWhileLoading(state.loading);

  useEffect(() => {
    if (!isTabStore(fs)) return;
    // Renames and deletions, one at a time: after `a` became `b` and `b` became `c`,
    // the editor must not stop at `b`. A new one when the open project goes.
    let turn = new SerialQueue();
    let pause: ReturnType<typeof setTimeout> | undefined;
    // A list read before the other tab has written it still names them.
    const deletedRoots = new Set<string>();

    const refreshDiagram = () => {
      setSourceRevision((revision) => revision + 1);
      recompileRef.current?.();
    };

    const follow = async (from: string, to: string) => {
      // A key pressed just before may not be committed yet.
      flushSync(() => {});
      editorSavesRef.current?.follow(from, to);
      // Committed at once: a key pressed from here on saves to the new path.
      flushSync(() => dispatch({ type: "FILE_OR_FOLDER_MOVED", from, to }));
      latestRef.current.followFileChange(from, to);
      void editorSavesRef.current?.checkOutside();
    };

    const closeDeleted = async (path: string, isCurrent: () => boolean) => {
      latestRef.current.followFileChange(path, null);
      for (;;) {
        await editorSavesRef.current?.settleAt(path);
        if (!isCurrent()) return;
        const { state: before } = latestRef.current;
        const open = before.currentFilePath ?? "";
        const edits = editorSavesRef.current?.editsOf(open);
        const gone: string[] = [];
        for (const file of new Set(filesInUse(before))) {
          // One that is there was saved here, or made anew. So may be one we cannot tell of.
          if (isAtOrBelow(file, path) && !(await fs.exists(file).catch(() => true))) {
            gone.push(file);
          }
        }
        if (!isCurrent()) return;
        flushSync(() => {});
        // Typed during the look, here or in a file opened since: that makes it again.
        const isOpen = (latestRef.current.state.currentFilePath ?? "") === open;
        if (!isOpen || editorSavesRef.current?.editsOf(open) !== edits) continue;
        for (const file of gone) {
          // Committed at once: no key pressed from here on saves to it.
          flushSync(() => dispatch({ type: "FILE_OR_FOLDER_DELETED", path: file }));
        }
        return;
      }
    };

    /** Nothing under way in `project` matters any more: it cannot be opened again. */
    const leave = (project: Project) => {
      turn = new SerialQueue();
      clearTimeout(pause);
      editorSavesRef.current?.drop(project.rootPath);
      flushSync(() => dispatch({ type: "REMOVE_PROJECT", id: project.id }));
    };

    const showProjects = (listed: Project[]) => {
      const projects = listed.filter(({ rootPath }) => !deletedRoots.has(rootPath));
      const { currentProject, projects: shown } = latestRef.current.state;
      const stays = projects.some(({ id }) => id === currentProject?.id);
      if (currentProject && !stays) leave(currentProject);
      if (JSON.stringify(projects) !== JSON.stringify(shown)) {
        flushSync(() => dispatch({ type: "SET_PROJECTS", projects }));
      }
      // Without a project, the app waits for one: on boot for the choice among those
      // it has read, and later for the first that is made after the last was deleted.
      const waits = currentProject === null && shown.length > 0;
      if (!stays && !waits && projects.length > 0) latestRef.current.navigateToProject(projects[0]);
    };

    const readProjects = async () => {
      if (latestRef.current.state.loading) return;
      try {
        showProjects(await pm.readProjects());
      } catch (err) {
        // The list shown stays.
        latestRef.current.reportError(
          latestRef.current.t("project.error.list", { detail: errorDetail(err) }),
        );
      }
    };

    const handle = ({ type, path, movedTo }: OutsideEvent) => {
      const { currentProject, projects, currentFilePath } = latestRef.current.state;
      if (path === META_PATH) {
        void readProjects();
        return;
      }
      if (type === "delete" && projects.some(({ rootPath }) => rootPath === path)) {
        // The files go first, and the list is written after them.
        deletedRoots.add(path);
        showProjects(projects);
        return;
      }
      if (currentProject && isAtOrBelow(path, currentProject.rootPath)) refreshDiagram();
      const mine = turn;
      if (movedTo !== undefined) {
        void mine.run(async () => {
          if (mine === turn) await follow(path, movedTo);
        });
      } else if (type === "delete") {
        void mine.run(async () => {
          if (mine === turn) await closeDeleted(path, () => mine === turn);
        });
      } else if (path === currentFilePath) {
        clearTimeout(pause);
        pause = setTimeout(() => void editorSavesRef.current?.checkOutside(), PAUSE_MS);
      }
    };
    handleRef.current = handle;
    const listening = fs.watchOutside("/", receive);

    const endShown = onTabShown(() => {
      refreshDiagram();
      void readProjects();
    });
    return () => {
      listening.dispose();
      handleRef.current = null;
      endShown();
      clearTimeout(pause);
      turn = new SerialQueue();
    };
  }, [fs, pm, dispatch, editorSavesRef, latestRef, receive, handleRef]);

  return { recompileRef, sourceRevision };
}
