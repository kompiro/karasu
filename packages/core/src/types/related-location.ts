import type { SourceRange } from "./tokens.js";

/**
 * What a {@link RelatedLocation} is to its diagnostic. `karasu check --format
 * json` prints it as is, so a published role is never renamed.
 *
 * - `kept`: the declaration whose value the merged model uses, where the
 *   diagnostic's `loc` is the one that lost.
 */
export type RelatedLocationRole = "kept";

/** Another place a diagnostic points at. Its position names its own file, as `loc` does. */
export interface RelatedLocation {
  role: RelatedLocationRole;
  loc: SourceRange;
}
