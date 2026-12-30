import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ProjectSelector } from "./components/ProjectSelector.js";
import { SwitchProjectCommand } from "./components/SwitchProjectCommand.js";
import { FileTree } from "./components/FileTree.js";
import { openNote } from "./components/note-store.js";
import { AppShell, type EditorSaves } from "./components/AppShell.js";
import { PasteCompareDialog } from "./components/PasteCompareDialog.js";
import { ErrorBanner } from "./components/ErrorBanner.js";
import { FirstRunExperience } from "./components/first-run/FirstRunExperience.js";
import { projectMatchesExample } from "./components/first-run/project-matches-example.js";
import { readTourProgress } from "./components/first-run/tour-progress.js";
import {
  KEEP_TOUR,
  decideTourResume,
  tourStepHash,
  type TourResume,
} from "./components/first-run/tour-resume.js";
import { useOpenTranslateDialog } from "./components/TranslateProvider.js";
import { SnapshotPickerModal } from "./components/SnapshotPickerModal.js";
import { useAppContext } from "./state/app-context.js";
import { useTranslation } from "./i18n/index.js";
import { ProjectManager } from "./fs/project-manager.js";
import { SnapshotManager } from "./fs/snapshot-manager.js";
import { useProjectNavigation, type DecideInitialHash } from "./hooks/useProjectNavigation.js";
import { useFileSelection } from "./hooks/useFileSelection.js";
import { useOpenFileTracking } from "./hooks/useOpenFileTracking.js";
import { useProjectInitialization } from "./hooks/useProjectInitialization.js";
import { useProjectActions } from "./hooks/useProjectActions.js";
import { usePasteCompare } from "./hooks/usePasteCompare.js";
import { useSnapshotCompare } from "./hooks/useSnapshotCompare.js";
import { useTransientError } from "./hooks/useTransientError.js";
import { type ExampleProject, type Project } from "@karasu-tools/core";

const ACTION_ERROR_DISMISS_MS = 6000;

/**
 * ProjectModeApp — OPFS モードのアプリケーションシェル。
 * プロジェクト管理 + サイドバーを AppShell に注入する。
 *
 * 機能クラスタ（プロジェクト操作 / ペースト比較 / スナップショット比較）は
 * それぞれ専用フックに切り出してあり、本コンポーネントは配線に徹する（#1547）。
 * 各操作の失敗は `useTransientError` 経由で `ErrorBanner` に表示する（#1532）。
 */
export function ProjectModeApp() {
  const { state, dispatch, fs } = useAppContext();
  const { t } = useTranslation();
  // `useState` with an initializer, not `useRef`: the ref form both built a
  // throwaway ProjectManager on every render and read `.current` while
  // rendering, which `react(refs)` forbids. The initializer runs once and
  // the value is stable for the life of the component.
  const [pm] = useState(() => new ProjectManager(fs));
  // The URL as opened, before navigation rewrites the path and the hash: the
  // first-run Welcome stays out of the way of a link that asked for a place,
  // and a recorded tour resumes only on its own project's URL (#3598).
  const [initialLocation] = useState(() => ({
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
  }));
  // Decided once, when the boot knows the projects and before it writes the
  // URL: a resumed step boots on its scene's hash, so the hash restoration
  // and the tour's scene agree on the file and the view (#3598).
  const [tourResume, setTourResume] = useState<TourResume>(KEEP_TOUR);
  const decideInitialHash = useCallback<DecideInitialHash>(
    (_target, projects, lastProjectId) => {
      const decision = decideTourResume({
        entry: initialLocation,
        record: readTourProgress(),
        projects,
        lastProjectId,
      });
      setTourResume(decision);
      return decision.kind === "resume"
        ? tourStepHash(decision.root, decision.tour, decision.step)
        : null;
    },
    [initialLocation],
  );

  const {
    currentProject,
    projects,
    currentFilePath,
    fileContent,
    loading,
    initError,
    compareSource,
    lastKrsFilePath,
  } = state;

  const projectRoot = currentProject?.rootPath ?? null;
  const snapshotManager = useMemo(
    () => (projectRoot ? new SnapshotManager(fs, projectRoot) : null),
    [fs, projectRoot],
  );

  const openTranslate = useOpenTranslateDialog();
  const {
    error: actionError,
    reportError,
    clearError,
  } = useTransientError(ACTION_ERROR_DISMISS_MS);

  // Preview entry: the last `.krs` the user opened, falling back to
  // `${project}/index.krs` (Issue #811). Editing a non-`.krs` file (e.g.
  // `.krs.style`) keeps `lastKrsFilePath` pointing at the prior `.krs`, so
  // the diagram stays visible while the user tweaks styles.
  const entryPath = currentProject
    ? (lastKrsFilePath ?? `${currentProject.rootPath}/index.krs`)
    : null;

  const { navigateToProject, bootFile } = useProjectNavigation(
    projects,
    currentProject,
    dispatch,
    decideInitialHash,
  );
  const { selectFile, keepOpenFile, clickFile, followFileChange, readAfterCopy } = useFileSelection(
    fs,
    dispatch,
  );

  const { seededDefaults } = useProjectInitialization({
    pm,
    fs,
    dispatch,
    currentProject,
    selectFile,
    bootFile,
  });

  const matchesExample = useCallback(
    (project: Project, example: ExampleProject) => projectMatchesExample(fs, project, example),
    [fs],
  );

  const {
    createProject,
    renameProject,
    deleteProject,
    exportProject,
    importProject,
    openExample,
    addBundledExample,
  } = useProjectActions({
    pm,
    fs,
    projects,
    currentProject,
    dispatch,
    navigateToProject,
    reportError,
  });

  // Deep-link (#1646): `?example=<slug>&lang=<lang>` opens a gallery example once
  // on load (the gallery's "Open in the app" button builds this link). slug/lang
  // are validated inside openExample; an unknown one surfaces an error banner.
  const exampleDeepLinkHandled = useRef(false);
  useEffect(() => {
    if (exampleDeepLinkHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const slug = params.get("example");
    if (!slug) return;
    exampleDeepLinkHandled.current = true;
    void openExample(slug, params.get("lang") ?? "en");
  }, [openExample]);

  const paste = usePasteCompare({ fs, projectRoot, compareSource, dispatch });
  const snapshot = useSnapshotCompare({
    snapshotManager,
    projectRoot,
    currentFilePath,
    fileContent,
    fs,
    reportError,
  });

  // ── ファイル選択 ────────────────────────────────────────────────

  const handleFileClicked = useCallback(
    (path: string) => (path.endsWith(".md") ? openNote(path) : clickFile(path, currentFilePath)),
    [clickFile, currentFilePath],
  );

  const handleFileCreated = useCallback(
    (path: string) => {
      void selectFile(path);
    },
    [selectFile],
  );

  const editorSavesRef = useRef<EditorSaves | null>(null);
  const saveBuffer = useCallback(async () => editorSavesRef.current?.saveBuffer(), []);
  const settleSaves = useCallback(async () => editorSavesRef.current?.settle(), []);
  const { handleFileRenameStart, handleFileRenamed, handleFileDeleted } = useOpenFileTracking({
    currentFilePath,
    fileContent,
    dispatch,
    followFileChange,
    readAfterCopy,
    saveBuffer,
  });

  const handleSelectProject = useCallback(
    (project: Project) => {
      navigateToProject(project);
    },
    [navigateToProject],
  );

  const handleCompareWithCurrent = useCallback(
    (path: string) => {
      dispatch({ type: "SET_COMPARE_SOURCE", source: { kind: "file", path } });
    },
    [dispatch],
  );

  if (initError) {
    return (
      <div className="app-loading" role="alert">
        <p>{t("projectInit.error.title")}</p>
        <p className="app-loading__detail">{initError}</p>
        <p className="app-loading__hint">{t("projectInit.error.hint")}</p>
      </div>
    );
  }

  if (loading || !currentProject) {
    return <div className="app-loading">Loading...</div>;
  }

  const sidebarHeader = (
    <ProjectSelector
      projects={projects}
      currentProject={currentProject}
      onSelectProject={handleSelectProject}
      onCreateProject={createProject}
      onRenameProject={renameProject}
      onDeleteProject={deleteProject}
      onExportProject={exportProject}
      onImportProject={importProject}
      onTranslate={openTranslate}
    />
  );

  const sidebarContent = currentProject ? (
    <FileTree
      rootPath={currentProject.rootPath}
      fs={fs}
      currentFilePath={currentFilePath}
      onSelectFile={handleFileClicked}
      onFileCreated={handleFileCreated}
      onFileDeleted={handleFileDeleted}
      onFileRenameStart={handleFileRenameStart}
      onFileRenamed={handleFileRenamed}
      settleSaves={settleSaves}
      reportError={reportError}
      onCompareWithCurrent={handleCompareWithCurrent}
      onCompareWithPaste={paste.openPasteDialog}
      onSnapshotNow={snapshot.snapshotNow}
      onCompareWithSnapshot={snapshot.compareWithSnapshot}
    />
  ) : undefined;

  return (
    <>
      {actionError && <ErrorBanner message={actionError} onDismiss={clearError} />}
      <AppShell
        entryPath={entryPath}
        sidebarHeaderContent={sidebarHeader}
        sidebarContent={sidebarContent}
        onViewPasted={compareSource?.kind === "pasted" ? paste.viewPasted : undefined}
        onFileChange={selectFile}
        editorSavesRef={editorSavesRef}
      />
      <SwitchProjectCommand
        projects={projects}
        currentProject={currentProject}
        onSelectProject={handleSelectProject}
      />
      <FirstRunExperience
        seededDefaults={seededDefaults}
        initialLocation={initialLocation}
        tourResume={tourResume}
        projects={projects}
        currentProject={currentProject}
        currentFilePath={currentFilePath}
        activeView={state.activeView}
        viewPath={state.viewPath}
        navigateToProject={navigateToProject}
        selectFile={selectFile}
        keepOpenFile={keepOpenFile}
        addBundledExample={addBundledExample}
        matchesExample={matchesExample}
        dispatch={dispatch}
      />
      {paste.pasteDialog?.mode === "edit" && (
        <PasteCompareDialog
          initialValue={paste.pasteDialog.initial}
          onConfirm={paste.confirmPaste}
          onCancel={paste.closePasteDialog}
        />
      )}
      {paste.pasteDialog?.mode === "view" && (
        <PasteCompareDialog
          initialValue={paste.pasteDialog.content}
          readOnly
          onCancel={paste.closePasteDialog}
        />
      )}
      {snapshot.pickerFilePath && snapshot.pickerRelPath && snapshotManager && (
        <SnapshotPickerModal
          snapshots={snapshotManager}
          filePath={snapshot.pickerRelPath}
          fileBasename={snapshot.pickerRelPath.split("/").pop() ?? snapshot.pickerRelPath}
          onSelect={(record) => {
            const relPath = snapshot.pickerRelPath;
            if (relPath) {
              dispatch({
                type: "SET_COMPARE_SOURCE",
                source: { kind: "snapshot", filePath: relPath, snapshotId: record.id },
              });
            }
            snapshot.closePicker();
          }}
          onClose={snapshot.closePicker}
        />
      )}
    </>
  );
}
