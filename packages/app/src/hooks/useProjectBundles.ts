import { useContext, useEffect, useState } from "react";
import {
  loadProjectBundles,
  type FileSystemProvider,
  type ProjectBundles,
} from "@karasu-tools/core";
import {
  PreviewToolbarSlotContext,
  type PreviewToolbarAction,
} from "../components/preview-toolbar-slot.js";
import { DEBOUNCE_MS } from "./useDebouncedCompile.js";
import { useDebouncedValue } from "./useDebouncedValue.js";

/**
 * What no diagram is drawn from: snapshots, the text pasted to compare with, documents
 * and the project list. Every other path counts, whatever its folder or extension.
 */
const NOT_DRAWN_FROM = /\/\.snapshots(?:\/|$)|\/\.karasu-paste-compare\.krs$|\.(?:md|json)$/i;

/** The controls that need the builders. */
const USERS: readonly PreviewToolbarAction[] = ["share", "export", "allLayers"];

/**
 * The builders of the whole-model SVGs of the project at `entryPath`: what the preview
 * compiles, with its imports and sheets, and not the file that is open in the editor
 * (#4564). `undefined` while there is no entry with text in it, and for a host whose
 * toolbar hides every control that needs them.
 *
 * The project is read again once its files have been still for `DEBOUNCE_MS`, the window
 * the visible view has (#2758). Until the new read ends, the builders of the last one are
 * served, and they stay when the entry cannot be read. An import that cannot be read is
 * left out, as in the preview. `revision` is for a host that changes files behind `fs` and says so by bumping it.
 */
export function useProjectBundles(
  entryPath: string | null,
  fs: FileSystemProvider,
  revision = 0,
): ProjectBundles | undefined {
  const { hide = [] } = useContext(PreviewToolbarSlotContext);
  const needed = USERS.some((control) => !hide.includes(control));
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    const watcher = fs.watch?.("/", ({ path }) => {
      if (!NOT_DRAWN_FROM.test(path)) setChanges((n) => n + 1);
    });
    return () => watcher?.dispose();
  }, [fs]);
  const settled = useDebouncedValue(`${revision}:${changes}`, DEBOUNCE_MS);

  const [loaded, setLoaded] = useState<{ entryPath: string; bundles?: ProjectBundles }>();
  useEffect(() => {
    if (entryPath === null || !needed) return;
    let cancelled = false;
    const load = async () => {
      try {
        const entry = await fs.readFile(entryPath);
        if (cancelled) return;
        const bundles = entry.trim() === "" ? undefined : await loadProjectBundles(entryPath, fs);
        if (!cancelled) setLoaded({ entryPath, bundles });
      } catch {
        const gone = !(await fs.exists(entryPath).catch(() => true));
        if (!cancelled && gone) setLoaded({ entryPath });
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
    // `settled` is a trigger, not a value this body reads (TPL-1032).
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [entryPath, fs, needed, settled]);

  return loaded?.entryPath === entryPath ? loaded.bundles : undefined;
}
