import { useMemo } from "react";
import type { BundleOptions, ProjectBundles } from "@karasu-tools/core";
import { useEmptyStateLabels } from "../i18n/use-empty-state-labels.js";
import { useAnnotationBadgeLabels } from "../i18n/use-annotation-badge-labels.js";

/**
 * Run an export builder, mapping any parse/render failure to `undefined` —
 * the shared "best effort" contract of every builder in this hook: a broken
 * source simply yields no exported SVG.
 */
function safeBuild<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

/** A builder's result, computed on the first call and remembered for the rest. */
function lazy<T>(build: () => T): () => T | undefined {
  let cached: { value: T | undefined } | null = null;
  return () => (cached ??= { value: safeBuild(build) }).value;
}

/** A getter that never has anything to build (no project yet). */
const NOTHING = (): undefined => undefined;

export interface ViewSvgOptions {
  /**
   * The All-layers panel is open, so its SVG is on screen and has to exist:
   * it is rebuilt whenever the project changes while the panel is
   * open, and never while the panel is closed.
   */
  allLayersOpen?: boolean;
}

/**
 * The whole-model SVGs of the project: the drill-down and all-views exports, and the
 * All-layers panel. `bundles` is the project the preview shows, whichever file is open
 * (`useProjectBundles`, #4564).
 *
 * #2758: each of them walks every level of the model — on a 10k-line model that takes
 * seconds in the browser — and nothing on screen needs one until the reader asks for it.
 * So they are **built on demand**: the hook returns getters that build on their first call
 * and remember the result until an input changes. An export click pays for its own bundle
 * once. The exception is the All-layers panel, whose SVG is on screen while it is open, so
 * that one is built eagerly, and only, while `allLayersOpen` is true.
 *
 * `bundles` changes only once an edit has settled. Everything else — displayMode, theme,
 * groupBy, selectedFacets, labels — stays live: those are cheap toggles, and the export
 * must show what the screen shows (TPL-219).
 */
export function useViewSvg(
  bundles: ProjectBundles | undefined,
  displayMode: BundleOptions["displayMode"],
  theme?: BundleOptions["theme"],
  groupBy?: BundleOptions["groupBy"],
  /**
   * Facets selected for the overlay (#2174). An export must show what the
   * screen shows — a reader who highlights PII and hits Export expects the
   * export to carry it (TPL-219).
   */
  selectedFacets?: readonly string[],
  options: ViewSvgOptions = {},
) {
  const { allLayersOpen = false } = options;
  const emptyStateLabels = useEmptyStateLabels();
  const annotationBadgeLabels = useAnnotationBadgeLabels();
  // JSON, not a join: a quoted id may contain any separator, newlines included.
  // Callers build a new array on every render (useSystemView filters it against
  // the model), so every builder below depends on this copy, which changes only
  // when the selection's content does (#3974).
  const selectedFacetsKey = JSON.stringify(selectedFacets ?? []);
  const facets = useMemo<string[]>(() => JSON.parse(selectedFacetsKey), [selectedFacetsKey]);

  const orgOptions = useMemo<BundleOptions>(
    () => ({ displayMode, emptyStateLabels, theme, annotationBadgeLabels }),
    [displayMode, emptyStateLabels, theme, annotationBadgeLabels],
  );
  const systemOptions = useMemo<BundleOptions>(
    () => ({ ...orgOptions, groupBy, selectedFacets: facets }),
    [orgOptions, groupBy, facets],
  );

  // On-demand bundles. Each getter is re-created when an input changes, which
  // forgets the previous result; nothing runs until a caller asks.
  const getDrillDownSvg = useMemo(
    () => (bundles ? lazy(() => bundles.drillDown(systemOptions)) : NOTHING),
    [bundles, systemOptions],
  );
  const getAllViewsSvg = useMemo(
    () => (bundles ? lazy(() => bundles.allViews(systemOptions)) : NOTHING),
    [bundles, systemOptions],
  );
  const getOrgDrillDownSvg = useMemo(
    () => (bundles ? lazy(() => bundles.orgDrillDown(orgOptions)) : NOTHING),
    [bundles, orgOptions],
  );

  // The All-layers panel's content: built while the panel is open, and not at
  // all while it is closed.
  const allLayersSvg = useMemo(
    () =>
      bundles && allLayersOpen ? safeBuild(() => bundles.allLayers(systemOptions)) : undefined,
    [bundles, allLayersOpen, systemOptions],
  );
  const orgAllLayersSvg = useMemo(
    () =>
      bundles && allLayersOpen ? safeBuild(() => bundles.orgAllLayers(orgOptions)) : undefined,
    [bundles, allLayersOpen, orgOptions],
  );

  return {
    /** Build (once per input set) and return the system drill-down bundle. */
    getDrillDownSvg,
    /** Build (once per input set) and return the org drill-down bundle. */
    getOrgDrillDownSvg,
    /** Build (once per input set) and return the all-views bundle. */
    getAllViewsSvg,
    /** Present while the All-layers panel is open; `undefined` while it is closed. */
    allLayersSvg,
    orgAllLayersSvg,
    /**
     * There is a project to build a bundle from. What the export
     * controls enable on; the host may narrow it further (parse errors).
     */
    exportAvailable: bundles !== undefined,
  };
}
