import type { DiagnosticRenderers } from "../translator.js";

/**
 * Messages about a `boundary` block and the nodes it `contains`.
 */

export type BoundaryTranslations = {
  /**
   * States the model fact only — the node belongs to more than one `boundary`
   * (#2178). How a view resolves that (which one frames it) belongs in
   * docs/spec/syntax.md, not here, or the string goes stale the moment a view
   * draws them all (TPL-1386). `existingBoundary` is the primary, offered as
   * one of the boundaries it belongs to.
   */
  "diagnostic.duplicateBoundaryAssignment.message": (params: {
    nodeId: string;
    existingBoundary: string;
  }) => string;
  /**
   * The counterpart for the *view* (#2179): this drawing could not widen the
   * boundary's frame to reach the card, so the membership is on the card as a
   * `◇` tab instead. Says what the picture does, and leaves why to the spec.
   */
  "diagnostic.boundaryMembershipNotDrawn.message": (params: {
    nodeId: string;
    boundaryId: string;
  }) => string;
  "diagnostic.containsTargetNotFound.message": (params: { memberId: string }) => string;
  "diagnostic.containsTargetAmbiguous.message": (params: {
    path: string;
    candidates: Array<{ kind: string; path: string }>;
  }) => string;
  "diagnostic.boundaryNotInContext.message": (params: { parentKind: string }) => string;
  "diagnostic.duplicateBoundaryId.message": (params: { boundaryId: string }) => string;
};

export const boundariesEn: BoundaryTranslations = {
  "diagnostic.duplicateBoundaryAssignment.message": ({ nodeId, existingBoundary }) =>
    `"${nodeId}" belongs to more than one boundary (including "${existingBoundary}")`,
  "diagnostic.boundaryMembershipNotDrawn.message": ({ nodeId, boundaryId }) =>
    `The "${boundaryId}" frame does not reach "${nodeId}" in this view; the membership is marked on the card`,
  "diagnostic.containsTargetNotFound.message": ({ memberId }) =>
    `"${memberId}" referenced in "contains" was not found in the system hierarchy`,
  "diagnostic.containsTargetAmbiguous.message": ({ path, candidates }) =>
    `"${path}" referenced in "contains" matches multiple nodes of different kind or depth: ${candidates
      .map((c) => `${c.path} (${c.kind})`)
      .join(", ")}. Qualify with a longer path to name one`,
  "diagnostic.boundaryNotInContext.message": ({ parentKind }) =>
    `"boundary" cannot be declared inside "${parentKind}", which draws no canvas of its own`,
  "diagnostic.duplicateBoundaryId.message": ({ boundaryId }) =>
    `Duplicate boundary id "${boundaryId}" in the same scope`,
};

export const boundariesJa: BoundaryTranslations = {
  "diagnostic.duplicateBoundaryAssignment.message": ({ nodeId, existingBoundary }) =>
    `"${nodeId}" は複数の boundary に所属しています（"${existingBoundary}" を含む）`,
  "diagnostic.boundaryMembershipNotDrawn.message": ({ nodeId, boundaryId }) =>
    `このビューでは boundary "${boundaryId}" の枠が "${nodeId}" に届きません。所属はカード上に表示しています`,
  "diagnostic.containsTargetNotFound.message": ({ memberId }) =>
    `"contains" で参照されている "${memberId}" が system 階層内に見つかりません`,
  "diagnostic.containsTargetAmbiguous.message": ({ path, candidates }) =>
    `"contains" で参照されている "${path}" は kind または深さの異なる複数のノードに一致します: ${candidates
      .map((c) => `${c.path} (${c.kind})`)
      .join(", ")}。より長い path で修飾して 1 つに絞ってください`,
  "diagnostic.boundaryNotInContext.message": ({ parentKind }) =>
    `"${parentKind}" は自身のキャンバスを持たないため、その中に "boundary" は宣言できません`,
  "diagnostic.duplicateBoundaryId.message": ({ boundaryId }) =>
    `同一スコープ内で boundary id "${boundaryId}" が重複しています`,
};

export const boundariesDiagnostics = {
  "duplicate-boundary-assignment": (params, t) =>
    t("diagnostic.duplicateBoundaryAssignment.message", params),
  "boundary-membership-not-drawn": (params, t) =>
    t("diagnostic.boundaryMembershipNotDrawn.message", params),
  "contains-target-not-found": (params, t) =>
    t("diagnostic.containsTargetNotFound.message", params),
  "contains-target-ambiguous": (params, t) =>
    t("diagnostic.containsTargetAmbiguous.message", params),
  "boundary-not-in-context": (params, t) => t("diagnostic.boundaryNotInContext.message", params),
  "duplicate-boundary-id": (params, t) => t("diagnostic.duplicateBoundaryId.message", params),
} satisfies DiagnosticRenderers<BoundaryTranslations>;
