import { StrictMode, useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { DeclaredPath, DisplayMode, FileSystemProvider } from "@karasu-tools/core";
import { AppShell } from "../components/AppShell.js";
import { AppProvider, useAppContext } from "../state/app-context.js";
import { CommandProvider } from "../keyboard/command-context.js";
import { KeyboardShortcutDispatcher } from "../keyboard/KeyboardShortcutDispatcher.js";
import { TranslateProvider } from "../components/TranslateProvider.js";
import { ObservableFileSystemProvider } from "../fs/observable-provider.js";
import { useFileSelection } from "../hooks/useFileSelection.js";
import {
  browserHistory,
  NavigationHistoryContext,
  type NavigationHistory,
} from "../hooks/navigation-history.js";
import { useLatestRef } from "../hooks/useLatestRef.js";
import { LocaleProvider, useTranslation } from "../i18n/index.js";
import type { Locale } from "../i18n/locale.js";
import { ThemeProvider, useTheme, type ThemePreference } from "../theme/index.js";
import {
  PreviewToolbarSlotContext,
  type PreviewToolbarSlot,
} from "../components/preview-toolbar-slot.js";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SingleFileFileSystemProvider } from "./single-file-fs.js";
import { ViewerToolbarSwitches } from "./ViewerToolbarSwitches.js";
import { ViewerController, useViewerHostState } from "./viewer-controller.js";
import type { HighlightAttribute } from "../state/app-reducer.js";
import type { DeclaredAt } from "./vscode/protocol.js";

/** Where a `source`-only submission lives in the viewer's in-memory project. */
const VIEW_PATH = "/gallery/index.krs";

interface ViewerCommonOptions {
  /** Omit to follow `prefers-color-scheme`. */
  initialTheme?: ThemePreference;
  /** Omit to follow the browser language. */
  initialLocale?: Locale;
  /**
   * What the viewer puts on the preview toolbar. Defaults to the theme and
   * language switches with Share dropped; a host that owns theme and language
   * itself (the VS Code webview, #2996) passes its own, and lists in `hide` the
   * controls it cannot carry.
   */
  toolbar?: PreviewToolbarSlot;
  /**
   * The host owns the editor (#3311): it is handed the node and the file that
   * defines it, and the detail panel's "Jump to editor" and Cmd/Ctrl+click are
   * offered (ADR-177). Omitted, the viewer offers no jump. The id may name several
   * nodes, so `path` is the node's full path when the card names one (#4237, #2935).
   */
  onRevealNode?: (nodeId: string, filePath: string, path?: DeclaredPath) => void;
  /**
   * Opens an external link (a node's, an edge's or a facet's) instead of the
   * page navigating to it. Omitted, the link opens as a normal `target=_blank`.
   */
  onOpenExternal?: (url: string) => void;
  /** The host cannot write files yet: GUI writes (edge direction) are not offered. */
  readOnly?: boolean;
  /**
   * Whether the app's keyboard shortcuts are live. Default true. The VS Code
   * webview turns them off: VS Code also acts on every keydown in a webview,
   * so a chord would do two things at once (#3312).
   */
  keyboardShortcuts?: boolean;
  /**
   * Where drill moves are kept for Back and Forward. Omitted, the browser's
   * history, which a view inside another site's frame must not use (#4331).
   */
  history?: NavigationHistory;
}

/**
 * Either the gallery's one fixed `.krs` (`source`), or a project the host
 * serves through its own file system (`fs` + `entryPath`, #3311).
 */
export type ViewerOptions = ViewerCommonOptions &
  (
    | {
        /** The `.krs` to show. The viewer never fetches it. */
        source: string;
        fs?: never;
        entryPath?: never;
      }
    | {
        source?: never;
        /** Read for the entry and everything it imports. */
        fs: FileSystemProvider;
        /** The `.krs` to open first. */
        entryPath: string;
      }
  );

/**
 * What a host can do to a mounted viewer (#3311). Every call may be made right
 * after `mountViewer()` returns, before the first render.
 */
export interface ViewerHandle {
  /**
   * Files changed behind `fs`. Recompiles while keeping the view and the drill
   * position. Paths are compared with the viewer's as given, so pass them in
   * the same form as `entryPath`.
   */
  filesChanged(paths: readonly string[]): void;
  /** Opens another `.krs`. The view starts over, as on the app's file switch. */
  setEntry(path: string): void;
  setTheme(theme: ThemePreference): void;
  setLocale(locale: Locale): void;
  setDisplayMode(mode: DisplayMode): void;
  /**
   * Highlights a node (`null` clears it), as the app does from the editor cursor.
   * `declaredAt` says where the node is declared, which tells nodes of one id
   * apart (#2935).
   */
  highlight(nodeId: string | null, attribute?: HighlightAttribute, declaredAt?: DeclaredAt): void;
  unmount(): void;
}

// Built once: the switches read their state from context, not from props.
const DEFAULT_TOOLBAR: PreviewToolbarSlot = { extras: <ViewerToolbarSwitches />, hide: ["share"] };

interface ViewerProjectProps {
  controller: ViewerController;
  /** Resolves once the gallery's `source` is in `fs` (immediately for a host fs). */
  seeded: Promise<void>;
  onRevealNode?: (nodeId: string, filePath: string, path?: DeclaredPath) => void;
  readOnly?: boolean;
}

function ViewerProject({ controller, seeded, onRevealNode, readOnly }: ViewerProjectProps) {
  const { state, dispatch, fs } = useAppContext();
  const { selectFile } = useFileSelection(fs, dispatch);
  const { entryPath, filesRevision, displayMode, highlight } = useViewerHostState(controller);
  const recompileRef = useRef<(() => void) | null>(null);
  const currentFilePathRef = useLatestRef(state.currentFilePath);
  // Re-reads of the open file run one after another, so a slow earlier read
  // cannot land after a later one and put older text back.
  const currentFileReads = useRef<Promise<void>>(Promise.resolve());

  // Open the entry, and open it again whenever the host switches it.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await seeded;
      if (cancelled) return;
      await selectFile(entryPath);
      if (cancelled) return;
      dispatch({ type: "SET_LOADING", loading: false });
      recompileRef.current?.();
    })();
    return () => {
      cancelled = true;
    };
  }, [entryPath, seeded, selectFile, dispatch]);

  // Files changed behind `fs`. The open file's text is held in state (the
  // jump and the edge-direction menu read it), so it is re-read when it is one of
  // them; the compile itself reads `fs` and only needs to run again. Going
  // through UPDATE_FILE_CONTENT rather than SELECT_FILE keeps the view.
  useEffect(() => {
    if (filesRevision === 0) return;
    const changed = controller.takeChangedPaths();
    const current = currentFilePathRef.current;
    let reread = Promise.resolve();
    if (current && changed.has(current)) {
      reread = currentFileReads.current.then(async () => {
        const content = await fs.readFile(current).catch(() => null);
        // The host may have switched files while the read was out.
        if (content !== null && currentFilePathRef.current === current) {
          dispatch({ type: "UPDATE_FILE_CONTENT", path: current, content });
        }
      });
      currentFileReads.current = reread;
    }
    void reread.then(() => recompileRef.current?.());
    // Runs once per `filesChanged`, which is what the revision counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies
  }, [filesRevision]);

  useEffect(() => {
    if (displayMode) dispatch({ type: "SET_DISPLAY_MODE", displayMode });
  }, [displayMode, dispatch]);

  return (
    <AppShell
      entryPath={entryPath}
      hideEditor
      recompileRef={recompileRef}
      onRevealNode={onRevealNode}
      hostHighlight={highlight}
      readOnly={readOnly}
      sourceRevision={filesRevision}
    />
  );
}

/** Applies the host's theme and language, which live in the providers above it. */
function HostThemeAndLocale({ controller }: { controller: ViewerController }) {
  const { theme, locale } = useViewerHostState(controller);
  const { setTheme } = useTheme();
  const { setLocale } = useTranslation();
  useEffect(() => {
    if (theme) setTheme(theme);
  }, [theme, setTheme]);
  useEffect(() => {
    if (locale) setLocale(locale);
  }, [locale, setLocale]);
  return null;
}

interface ViewerProps extends ViewerProjectProps {
  fs: FileSystemProvider;
  toolbar: PreviewToolbarSlot;
  keyboardShortcuts: boolean;
}

function Viewer({ fs, toolbar, keyboardShortcuts, ...project }: ViewerProps) {
  return (
    <AppProvider fs={fs}>
      <CommandProvider>
        {keyboardShortcuts && <KeyboardShortcutDispatcher />}
        <TranslateProvider>
          <PreviewToolbarSlotContext.Provider value={toolbar}>
            <ViewerProject {...project} />
          </PreviewToolbarSlotContext.Provider>
        </TranslateProvider>
      </CommandProvider>
    </AppProvider>
  );
}

/**
 * Hands a click on a new-tab link to the host instead of letting the page
 * follow it, for the viewer's own links only.
 *
 * The handler sits in React's tree, not on the document: React events travel
 * the component tree, so links in menus portalled outside the container (the
 * Docs menu's site link) reach it, and a link the host put on the page never
 * does. It handles the capture phase because the detail panels stop their
 * clicks from bubbling, so a click inside one does not reach the diagram.
 * `display: contents` keeps the wrapper out of the layout.
 */
function ExternalLinkBoundary({
  onOpenExternal,
  children,
}: {
  onOpenExternal?: (url: string) => void;
  children: ReactNode;
}) {
  if (!onOpenExternal) return children;
  const onClick = (event: MouseEvent) => {
    // `auxclick` also fires for the right button, which means the context menu.
    if (event.type === "auxclick" && event.button !== 1) return;
    const anchor = (event.target as Element | null)?.closest?.("a[href]");
    if (!(anchor instanceof HTMLAnchorElement) || anchor.target !== "_blank") return;
    event.preventDefault();
    onOpenExternal(anchor.href);
  };
  return (
    <div style={{ display: "contents" }} onClickCapture={onClick} onAuxClickCapture={onClick}>
      {children}
    </div>
  );
}

/**
 * Mount the read-only viewer (#2997): the app's preview with no editor and no
 * network, over the gallery's one `.krs` or over a host's project (#3311).
 */
export function mountViewer(container: HTMLElement, options: ViewerOptions): ViewerHandle {
  const fs = new ObservableFileSystemProvider(
    options.fs ?? new SingleFileFileSystemProvider(),
    undefined,
    false,
  );
  const seeded =
    options.source !== undefined ? fs.writeFile(VIEW_PATH, options.source) : Promise.resolve();
  const controller = new ViewerController(options.entryPath ?? VIEW_PATH);

  const root = createRoot(container);
  root.render(
    <StrictMode>
      <LocaleProvider initialLocale={options.initialLocale}>
        <ThemeProvider initialTheme={options.initialTheme}>
          <HostThemeAndLocale controller={controller} />
          <TooltipProvider delayDuration={300}>
            <ExternalLinkBoundary onOpenExternal={options.onOpenExternal}>
              <NavigationHistoryContext.Provider value={options.history ?? browserHistory}>
                <Viewer
                  fs={fs}
                  seeded={seeded}
                  controller={controller}
                  toolbar={options.toolbar ?? DEFAULT_TOOLBAR}
                  onRevealNode={options.onRevealNode}
                  readOnly={options.readOnly}
                  keyboardShortcuts={options.keyboardShortcuts ?? true}
                />
              </NavigationHistoryContext.Provider>
            </ExternalLinkBoundary>
          </TooltipProvider>
        </ThemeProvider>
      </LocaleProvider>
    </StrictMode>,
  );

  return {
    filesChanged: (paths) => {
      controller.filesChanged(paths);
      // The project reads its models again itself; the open document watches `fs`.
      fs.changedOutside(paths.filter((path) => /\.md$/i.test(path)));
    },
    setEntry: (path) => controller.setEntry(path),
    setTheme: (theme) => controller.setTheme(theme),
    setLocale: (locale) => controller.setLocale(locale),
    setDisplayMode: (mode) => controller.setDisplayMode(mode),
    highlight: (nodeId, attribute, declaredAt) =>
      controller.highlight(nodeId, attribute, declaredAt),
    unmount: () => root.unmount(),
  };
}
