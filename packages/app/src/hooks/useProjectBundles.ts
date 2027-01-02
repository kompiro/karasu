import { useEffect, useState } from "react";
import {
  loadProjectBundles,
  type FileSystemProvider,
  type ProjectBundles,
} from "@karasu-tools/core";
import { DEBOUNCE_MS } from "./useDebouncedCompile.js";
import { useDebouncedValue } from "./useDebouncedValue.js";

/** A file the diagram is drawn from. Not one in a dot folder, such as a snapshot. */
const DRAWN_FROM = /^(?!.*\/\.).*\.(?:krs|krs\.style|svg)$/i;

/**
 * The builders of the whole-model SVGs of the project at `entryPath`: what the preview
 * compiles, with its imports and sheets, and not the file that is open in the editor
 * (#4564). `undefined` while there is no entry with text in it.
 *
 * The project is read again once its files have been still for `DEBOUNCE_MS`, the window
 * the visible view has (#2758). Until the new read ends, the builders of the last one are
 * served. `revision` is for a host that changes files behind `fs` and says so by bumping it.
 */
export function useProjectBundles(
  entryPath: string | null,
  fs: FileSystemProvider,
  revision = 0,
): ProjectBundles | undefined {
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    const watcher = fs.watch?.("/", ({ type, path }) => {
      // A folder goes in one event, without its files' names.
      if (type === "delete" || DRAWN_FROM.test(path)) setChanges((n) => n + 1);
    });
    return () => watcher?.dispose();
  }, [fs]);
  const settled = useDebouncedValue(`${revision}:${changes}`, DEBOUNCE_MS);

  const [loaded, setLoaded] = useState<{ entryPath: string; bundles?: ProjectBundles }>();
  useEffect(() => {
    if (entryPath === null) return;
    let cancelled = false;
    const load = async () => {
      const entry = await fs.readFile(entryPath);
      return entry.trim() === "" ? undefined : loadProjectBundles(entryPath, fs);
    };
    void load()
      .catch(() => undefined)
      .then((bundles) => {
        if (!cancelled) setLoaded({ entryPath, bundles });
      });
    return () => {
      cancelled = true;
    };
    // `settled` is a trigger, not a value this body reads (TPL-1032).
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [entryPath, fs, settled]);

  return loaded?.entryPath === entryPath ? loaded.bundles : undefined;
}
