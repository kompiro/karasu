import {
  compileProject,
  compileDeployDiff,
  type Warning,
  type Diagnostic,
  type FileSystemProvider,
  type NodeMetadata,
  type DeployBlockInfo,
  type DeployBlock,
  type DisplayMode,
  type DiagramTheme,
} from "@karasu-tools/core";
import { useEmptyStateLabels } from "../i18n/use-empty-state-labels.js";
import { useAnnotationBadgeLabels } from "../i18n/use-annotation-badge-labels.js";
import { computeViewResultFingerprint } from "./result-fingerprint.js";
import {
  useDebouncedCompile,
  resolveBaseAndDiff,
  type CompileOutcome,
} from "./useDebouncedCompile.js";

interface DeployViewState {
  svg: string;
  warnings: Warning[];
  diagnostics: Diagnostic[];
  nodeMetadata: Map<string, NodeMetadata>;
  deployBlocks: DeployBlockInfo[];
  /** All deploy blocks with their nodes — source for the App Outline. */
  deployTree: DeployBlock[];
  /**
   * The entry whose compile last settled, whether it succeeded or failed: which
   * model the findings here belong to (#3179).
   */
  settledEntryPath: string | null;
}

export function useDeployView(
  entryPath: string | null,
  fs: FileSystemProvider | null,
  selectedDeployBlockId: string | null = null,
  displayMode?: DisplayMode,
  compareEntryPath: string | null = null,
  compareFs: FileSystemProvider | null = null,
  theme?: DiagramTheme,
): DeployViewState & { recompile: () => void } {
  const emptyStateLabels = useEmptyStateLabels();
  const annotationBadgeLabels = useAnnotationBadgeLabels();

  const currentKey = `${entryPath}:deploy:${selectedDeployBlockId ?? ""}:cmp=${compareEntryPath ?? ""}`;

  const compile = async (): Promise<CompileOutcome<DeployViewState> | null> => {
    if (!entryPath || !fs) return null;

    // The baseline compileProject result supplies nodeMetadata / deployBlocks /
    // deployTree for surrounding UI (block selector, NodeDetailPanel, outline);
    // diff-mode replaces only the rendered svg + diagnostics.
    const basePromise = compileProject(entryPath, fs, {
      diagramType: "deploy",
      selectedDeployId: selectedDeployBlockId ?? undefined,
      displayMode,
      emptyStateLabels,
      annotationBadgeLabels,
      theme,
    });

    const { base, svg, diagnostics } = await resolveBaseAndDiff(
      basePromise,
      compareEntryPath
        ? compileDeployDiff({
            beforeEntryPath: compareEntryPath,
            afterEntryPath: entryPath,
            fs: compareFs ?? fs,
            selectedDeployId: selectedDeployBlockId ?? undefined,
            displayMode,
            emptyStateLabels,
            annotationBadgeLabels,
            theme,
          })
        : null,
    );
    if (base.diagramType !== "deploy") return null;
    const deployBase = base;

    // One list for the state and its fingerprint, as in `useSystemView`: an
    // empty block added beside the drawn one changes only these (#4322).
    const model = {
      deployBlocks: deployBase.deployBlocks,
      deployTree: deployBase.deployTree,
    };
    const toState = (s: string): DeployViewState => ({
      svg: s,
      warnings: deployBase.warnings,
      diagnostics,
      nodeMetadata: deployBase.nodeMetadata,
      ...model,
      settledEntryPath: entryPath,
    });
    return {
      // With the entry, as in `useSystemView` (#3179).
      fingerprint: `${entryPath}\n${computeViewResultFingerprint({
        svg,
        warnings: deployBase.warnings,
        diagnostics,
        nodeMetadata: deployBase.nodeMetadata,
        model,
      })}`,
      errorState: (svgToShow) => toState(svgToShow),
      okState: () => toState(svg),
      getSvg: (s) => s.svg,
      getDiagnostics: (s) => s.diagnostics,
    };
  };

  return useDebouncedCompile<DeployViewState>({
    active: !!entryPath && !!fs,
    currentKey,
    initialState: {
      svg: "",
      warnings: [],
      diagnostics: [],
      nodeMetadata: new Map(),
      deployBlocks: [],
      deployTree: [],
      settledEntryPath: null,
    },
    compile,
    onError: (prev) => ({
      ...prev,
      diagnostics: [{ severity: "error", code: "app-project-compile-error", params: {} }],
      settledEntryPath: entryPath,
    }),
    deps: [
      entryPath,
      fs,
      selectedDeployBlockId,
      displayMode,
      theme,
      compareEntryPath,
      compareFs,
      emptyStateLabels,
      annotationBadgeLabels,
    ],
  });
}
