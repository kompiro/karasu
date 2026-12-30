import { useCallback, useMemo } from "react";
import { basename, type EdgeDirection, type FileSystemProvider } from "@karasu-tools/core";
import {
  upsertEdgeDirectionRule,
  deriveStyleFilePath,
  injectStyleImport,
  resolveOrDeriveStyleAppendTarget,
  resolveStyleAppendTarget,
} from "../lib/append-style-rule.js";
import { useLatestRef } from "./useLatestRef.js";
import type { SaveOutcome } from "./useOutsideChange.js";

interface UseEdgeDirectionWriterArgs {
  fs: FileSystemProvider;
  currentFilePath: string | null;
  fileContent: string;
  /** Persist an edit to the `.krs` source (used to inject the style `@import`). */
  handleEditorChange: (value: string) => Promise<SaveOutcome>;
  /** Resolves once the editor's saves have ended, with how. */
  settleSaves: () => Promise<SaveOutcome>;
  /** Told of a rule that could not be written. */
  onSaveFailed?: (path: string, error: unknown) => void;
  /** Re-run compile after the rule write so the new direction renders. */
  recompile: () => void;
}

interface EdgeDirectionWriter {
  /** Write an explicit `edge` direction rule for `canonicalId` to the style file. */
  onPickEdgeDirection: (canonicalId: string, direction: EdgeDirection) => Promise<void>;
  /** The style file an edge rule would be appended to (for the context menu hint). */
  styleTargetPath: string | undefined;
}

/**
 * Owns writing GUI-picked edge-direction rules into the style sheet, including
 * the bootstrap path when the source has no `@import` yet. Extracted from
 * AppShell to shrink its god-component surface (#1541).
 */
export function useEdgeDirectionWriter({
  fs,
  currentFilePath,
  fileContent,
  handleEditorChange,
  settleSaves,
  onSaveFailed,
  recompile,
}: UseEdgeDirectionWriterArgs): EdgeDirectionWriter {
  const styleTargetPath = useMemo(
    () => resolveOrDeriveStyleAppendTarget(fileContent, currentFilePath ?? undefined),
    [fileContent, currentFilePath],
  );

  const openRef = useLatestRef({ path: currentFilePath, content: fileContent });

  const onPickEdgeDirection = useCallback(
    async (canonicalId: string, direction: EdgeDirection) => {
      if (!currentFilePath) return;
      const reported = <T>(path: string, work: Promise<T>): Promise<T> =>
        work.catch((e: unknown) => {
          onSaveFailed?.(path, e);
          throw e;
        });
      // The direction was picked on the diagram of the edit given up (#4075).
      if ((await settleSaves()) === "replaced") return;
      // The buffer may have gone on meanwhile, or belong to another file by now.
      const open = openRef.current;
      const inEditor = open.path === currentFilePath;
      const activeContent = inEditor
        ? open.content
        : await reported(currentFilePath, fs.readFile(currentFilePath));
      let targetPath = resolveStyleAppendTarget(activeContent, currentFilePath);
      if (!targetPath) {
        // Bootstrap: no `@import` yet. Derive `<basename>.krs.style` next to
        // the source, inject the directive at line 1 of the `.krs`, and let
        // upsertEdgeDirectionRule create the style file on its first write.
        targetPath = deriveStyleFilePath(currentFilePath);
        const styleFileName = basename(targetPath);
        const inject = (content: string) => injectStyleImport(content, styleFileName);
        const updated = inject(activeContent);
        if (updated !== activeContent) {
          if (!inEditor) {
            // Into what the file has by then: it may be written, or opened, meanwhile.
            const write =
              fs.update?.(currentFilePath, inject) ?? fs.writeFile(currentFilePath, updated);
            await reported(currentFilePath, write);
          } else if ((await handleEditorChange(updated)) === "replaced") return;
        }
      }
      await reported(targetPath, upsertEdgeDirectionRule(fs, targetPath, canonicalId, direction));
      recompile();
    },
    [currentFilePath, fs, handleEditorChange, settleSaves, onSaveFailed, recompile, openRef],
  );

  return { onPickEdgeDirection, styleTargetPath };
}
