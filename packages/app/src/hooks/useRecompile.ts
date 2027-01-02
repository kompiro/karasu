import { useCallback, useEffect } from "react";
import type { FileSystemProvider } from "@karasu-tools/core";

/**
 * Compiles every view again, on request and when a document or an SVG file of the project
 * comes or goes, which changes whether a `link` can be opened or a `shape` drawn. What a
 * document says is not in the model, so a change of its text compiles nothing.
 */
export function useRecompile(
  fs: FileSystemProvider,
  projectRoot: string | null,
  recompileSystem: () => void,
  recompileDeploy: () => void,
  recompileOrg: () => void,
): () => void {
  const recompile = useCallback(() => {
    recompileSystem();
    recompileDeploy();
    recompileOrg();
  }, [recompileSystem, recompileDeploy, recompileOrg]);
  useEffect(() => {
    if (!projectRoot) return;
    const watcher = fs.watch?.(projectRoot, ({ type, path }) => {
      // A folder goes in one event, without its files' names.
      if (type === "delete" || (type === "create" && /\.(md|svg)$/i.test(path))) recompile();
    });
    return () => watcher?.dispose();
  }, [fs, projectRoot, recompile]);
  return recompile;
}
