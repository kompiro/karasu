/**
 * System-view grouping axis. `"team"` groups by owning team (#1858, P2a);
 * `"boundary"` groups by declared `boundary` block (#1822, P2b); `"domain"`,
 * on a `database` canvas only, by the domain of each table's entity (#4540).
 */
export type GroupByMode = "none" | "team" | "boundary" | "domain";

/** The modes that hold for every level, and so for an export of them all. */
export type ModelGroupByMode = Exclude<GroupByMode, "domain">;

/**
 * The core grouping axis for a Group-by view-state value: `"none"` means no
 * axis, any other mode passes through unchanged. The single conversion point
 * for every surface that forwards the selector's value into core (`compile`
 * options, the export builders via `useViewSvg`), so a new
 * axis added to {@link GroupByMode} flows through without editing call sites —
 * a per-site hardcode (`=== "team" ? "team" : undefined`) silently dropped the
 * boundary axis from the export surfaces (#2033, TPL-219).
 */
export function groupByAxis(
  groupBy: ModelGroupByMode,
): Exclude<ModelGroupByMode, "none"> | undefined {
  return groupBy === "none" ? undefined : groupBy;
}
