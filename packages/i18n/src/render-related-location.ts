import type { RelatedLocationRole } from "@karasu-tools/core";
import type { TranslateFn } from "./translate.js";

/** What a related location is, in words. The position is the surface's to show. */
export function renderRelatedLocation(role: RelatedLocationRole, t: TranslateFn): string {
  return t(`relatedLocation.${role}.message`);
}
