/**
 * The params of the codes a drawing reports, a part of `DiagnosticParamsByCode`.
 * They carry no `loc`: they are stated by what was drawn, not by the parser.
 */
export interface RenderDiagnosticParams {
  // ── What a view resolved ────────────────────────────────────────────────
  // Whether a membership can be drawn depends on where the cards landed, which
  // only exists after layout. Emitted per render, and only under
  // `groupBy: "boundary"` — the other axes draw no boundary frames.
  //
  // Distinct from `duplicate-boundary-assignment` on purpose (TPL-1386): that
  // one states a fact about the *model* ("this node is in two boundaries"),
  // this one states a fact about *this drawing* ("that frame could not reach
  // it, so it is on the card as a tab"). Folding them together would make the
  // model diagnostic change with the viewport.
  "boundary-membership-not-drawn": { nodeId: string; boundaryId: string };

  // ── What a drill-down bundle wrote ──────────────────────────────────────
  // A static bundle has room for one level per anchor, and a fragment opens the
  // first element of an `id`. A node whose id `sanitizeId` turns into another
  // node's anchor, or whose id is `root` (the view's top level), gets no level
  // and its card no link (#4138). Nodes of one id (#2933) are not reported
  // here: which of them the anchor opens is documented in `permalink.md`. An org
  // anchor names the organization too (#4241): two teams of one id share it only
  // when their organizations do, and are then reported as `<organization>.<team>`.
  "drill-anchor-shared": {
    /** Id of the node left without a level. */
    nodeId: string;
    /** The anchor it shares, without `#` (`krs-system-a_b`). */
    anchor: string;
    /** Id of the node the anchor opens; absent when it opens the top level. */
    ownerId?: string;
  };
}
