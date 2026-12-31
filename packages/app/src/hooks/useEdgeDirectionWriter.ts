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
import type { TrackedSaves } from "./useTrackedSaves.js";

interface UseEdgeDirectionWriterArgs {
  fs: FileSystemProvider;
  currentFilePath: string | null;
  fileContent: string;
  /** Persist an edit to the `.krs` source (used to inject the style `@import`). */
  handleEditorChange: (value: string) => Promise<SaveOutcome>;
  /** Runs the writes of a pick after the editor's saves, and as one of them. */
  trackAfterSaves: TrackedSaves["trackAfterSaves"];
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
  trackAfterSaves,
  onSaveFailed,
  recompile,
}: UseEdgeDirectionWriterArgs): EdgeDirectionWriter {
  const styleTargetPath = useMemo(
    () => resolveOrDeriveStyleAppendTarget(fileContent, currentFilePath ?? undefined),
    [fileContent, currentFilePath],
  );

  const openRef = useLatestRef({ path: currentFilePath, content: fileContent });
  const handleEditorChangeRef = useLatestRef(handleEditorChange);

  const onPickEdgeDirection = useCallback(
    async (canonicalId: string, direction: EdgeDirection) => {
      if (!currentFilePath) return;
      const reported = <T>(path: string, work: Promise<T>): Promise<T> =>
        work.catch((e: unknown) => {
          onSaveFailed?.(path, e);
          throw e;
        });
      const readOrMoved = async (path: string, save: { path: string }): Promise<string> => {
        try {
          return await fs.readFile(path);
        } catch (e) {
          // Read again under the new name.
          if (save.path !== path) return "";
          onSaveFailed?.(path, e);
          throw e;
        }
      };
      // Not when an edit before it is given up: it was picked on the diagram of that
      // (#4075). As a save, or a rename could remove the file before the import is in it.
      const outcome = await trackAfterSaves(currentFilePath, async (save) => {
        let inEditor: boolean;
        let path: string;
        let activeContent: string;
        do {
          // Another tab may rename the file at any time (#4478).
          ({ path } = save);
          // The buffer may have gone on meanwhile, or belong to another file by now.
          const open = openRef.current;
          inEditor = open.path === path;
          activeContent = inEditor ? open.content : await readOrMoved(path, save);
        } while (path !== save.path);
        if (!resolveStyleAppendTarget(activeContent, path)) {
          // Bootstrap: no `@import` yet. Derive `<basename>.krs.style` next to
          // the source, inject the directive at line 1 of the `.krs`, and let
          // upsertEdgeDirectionRule create the style file on its first write.
          const styleFileName = basename(deriveStyleFilePath(path));
          const inject = (content: string) => injectStyleImport(content, styleFileName);
          const updated = inject(activeContent);
          if (updated !== activeContent) {
            if (!inEditor) {
              // Into what the file has by then: it may be written, or opened, meanwhile.
              await reported(path, fs.update?.(path, inject) ?? fs.writeFile(path, updated));
            } else if ((await handleEditorChangeRef.current(updated)) === "replaced")
              return "replaced";
          }
          activeContent = updated;
        }
        // The sheet is named in the source, and goes along when the folder is renamed.
        const targetPath =
          resolveStyleAppendTarget(activeContent, save.path) ?? deriveStyleFilePath(path);
        await reported(targetPath, upsertEdgeDirectionRule(fs, targetPath, canonicalId, direction));
        return "saved";
      });
      if (outcome === "saved") recompile();
    },
    [currentFilePath, fs, handleEditorChangeRef, trackAfterSaves, onSaveFailed, recompile, openRef],
  );

  return { onPickEdgeDirection, styleTargetPath };
}
