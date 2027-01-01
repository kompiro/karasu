import { useEffect, useMemo, useState } from "react";
import { inlineShapeFiles, Parser, resolvePath, type FileSystemProvider } from "@karasu-tools/core";

/**
 * The combined text of the style files the open `.krs` imports. An SVG file that a
 * `shape` names is in it as a data URI, because which sheet a path was relative to
 * cannot be told from one text (#4501).
 *
 * `revision` is for a host that edits files behind the viewer's back (the
 * VS Code webview, #3311): bumping it re-reads the sheets even though the
 * import list is unchanged, so a style-only edit reaches the diagram. The app
 * edits through `fs` with the style file open, and leaves it at 0.
 */
export function useStyleSource(
  fileContent: string | undefined,
  currentFilePath: string | undefined,
  fs: FileSystemProvider,
  revision = 0,
): string | undefined {
  // Which style files the entry imports is derivable from the source, so it is
  // derived here instead of being pushed into state from the effect. The two
  // "no style at all" branches used to be synchronous `setStyleSource` calls
  // inside the effect — a render, a commit, then a second render to undo it.
  // The parse runs at the same frequency it did in the effect (once per
  // `fileContent` change), only now before the commit rather than after.
  const imports = useMemo(() => {
    if (!fileContent || !currentFilePath) return [];
    return Parser.parse(fileContent).value.styleImports;
  }, [fileContent, currentFilePath]);

  // Identifies which reads a loaded value came from. Without it, the value
  // loaded for one import set would be served while a different set is still
  // resolving — the entry dropping its import and then gaining another would
  // show the first import's styling in between.
  // The revision is left out on purpose: a re-read of the same sheets keeps
  // serving the previous text until the new one arrives, rather than dropping
  // to no style for a frame.
  const importsKey =
    imports.length === 0 ? "" : `${currentFilePath ?? ""}\u0000${imports.join("\u0000")}`;

  // An SVG file can come, change or go while the sheets stay as they are. A folder goes
  // in one event, without its files' names.
  const [svgRevision, setSvgRevision] = useState(0);
  useEffect(() => {
    const watcher = fs.watch?.("/", ({ type, path }) => {
      if (type === "delete" || /\.svg$/i.test(path)) setSvgRevision((r) => r + 1);
    });
    return () => watcher?.dispose();
  }, [fs]);

  const [loaded, setLoaded] = useState<{ key: string; value: string | undefined } | null>(null);

  useEffect(() => {
    if (imports.length === 0 || !currentFilePath) return;

    let cancelled = false;

    Promise.all(
      imports.map((imp) => {
        const resolved = resolvePath(currentFilePath, imp);
        return fs
          .readFile(resolved)
          .then((text) => inlineShapeFiles(text, resolved, fs))
          .catch(() => "");
      }),
    ).then((contents) => {
      if (!cancelled) {
        const combined = contents.filter(Boolean).join("\n");
        setLoaded({ key: importsKey, value: combined || undefined });
      }
    });

    return () => {
      cancelled = true;
    };
    // The revisions are triggers, not values this body reads (TPL-1032): without them
    // an edit of a sheet or an SVG file alone is never re-read.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [imports, importsKey, currentFilePath, fs, revision, svgRevision]);

  // Only the value that belongs to the current imports is served; anything
  // else reads as "no style yet", which is what the synchronous clear did.
  if (imports.length === 0 || loaded?.key !== importsKey) return undefined;
  return loaded.value;
}
