import { useEffect, useRef, type Dispatch } from "react";
import type { AppAction, ActiveView } from "../state/app-reducer.js";

/**
 * The `shouldSwitch` predicates used by `useAppViews` for its two
 * `useAutoSwitchView` instances. Exported so unit tests fence the REAL
 * expressions — the priority `system > deploy > org` (ADR-766) is
 * encoded here, not in hook call order, and e.g. dropping the
 * `!hasDeployDiagram` term would reintroduce the #923 stale-org tab flip.
 */

/** Deploy-only file → switch to "deploy" (Issue #766). */
export function shouldAutoSwitchToDeploy(flags: {
  hasDeployDiagram: boolean;
  hasSystem: boolean;
}): boolean {
  return flags.hasDeployDiagram && !flags.hasSystem;
}

/** Org-only file → switch to "org" (Issue #817); yields to deploy. */
export function shouldAutoSwitchToOrg(flags: {
  hasOrg: boolean;
  hasSystem: boolean;
  hasDeployDiagram: boolean;
}): boolean {
  return flags.hasOrg && !flags.hasSystem && !flags.hasDeployDiagram;
}

interface UseAutoSwitchViewArgs {
  entryPath: string | null;
  /** `AppState.viewResets`: a new value is a new opening of the file. */
  viewResets: number;
  activeView: ActiveView;
  /** The view to switch to when `shouldSwitch` holds. */
  target: ActiveView;
  /**
   * Caller-computed predicate: the opened file warrants the switch (e.g.
   * deploy-only → deploy per #766, org-only → org per #817). It must read flags
   * compiled from `entryPath`, not the ones a view still holds from the file
   * open before it (#4289). Priority between
   * multiple auto-switch instances is encoded in these predicates (org yields
   * when the file also has a deploy block — see the exported
   * `shouldAutoSwitchTo*` helpers above and ADR-766), not in hook
   * call order.
   */
  shouldSwitch: boolean;
  dispatch: Dispatch<AppAction>;
}

/**
 * Auto-switch the active tab away from "system" when opening a file that has
 * no system view but does have the `target` view. Fires once per opening
 * (ADR-4289): opening a file puts the tab back to "system", so a file opened
 * again switches again, while a user who clicks the system tab on the open file
 * is not forced back onto the target view. A file with only the target view that
 * is on another tab by the time it compiles, by Back / Forward or by a click, has
 * no switch left for this opening. A diagram that moves to another entry without
 * an opening, as the diff swap does, counts as one.
 */
export function useAutoSwitchView({
  entryPath,
  viewResets,
  activeView,
  target,
  shouldSwitch,
  dispatch,
}: UseAutoSwitchViewArgs): void {
  const switchedRef = useRef<{ entryPath: string; viewResets: number } | null>(null);
  useEffect(() => {
    if (!entryPath) return;
    const switched = switchedRef.current;
    if (switched?.entryPath === entryPath && switched.viewResets === viewResets) return;
    if (!shouldSwitch) return;
    switchedRef.current = { entryPath, viewResets };
    if (activeView !== "system") return;
    dispatch({ type: "AUTO_SWITCH_VIEW", activeView: target });
  }, [entryPath, viewResets, activeView, target, shouldSwitch, dispatch]);
}
