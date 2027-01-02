import { buildInheritedAnnotations } from "../resolver/inherited-annotations.js";
import type { KrsNode } from "../types/ast.js";
import type { ViewSlice } from "./view-slice.js";

/**
 * The annotations each card of `slice` is drawn by: its own, or the ones it inherits
 * (ADR-517). They choose its style where its id has more than one (`nodeStyleKey`).
 */
export function cardAnnotationsOf(slice: ViewSlice): (card: KrsNode) => string[] {
  // Built from the focused container's subtree (or all systems for the root
  // view). Within a single drill-down view, IDs are unique by construction, so
  // this map can be safely keyed by id and disambiguates the migration-coexistence
  // scenario where the same `domain Order` appears under multiple annotated
  // services across the project.
  const inherited = buildInheritedAnnotations(
    slice.containerNode ? [slice.containerNode] : slice.systems,
  );
  return (card) => {
    if (card.annotations.length > 0) return card.annotations;
    // Two expanded services may each hold a domain of one id (#4383).
    const spliced = slice.splicedCards?.get(card.id);
    if (spliced) return [...spliced.serviceAnnotations];
    // A system's own child inherits nothing; a domain elsewhere may have its id.
    if ((slice.containerNode?.kind ?? "system") === "system") return card.annotations;
    return inherited.get(card.id) ?? card.annotations;
  };
}
