/**
 * Phrases for the other places a diagnostic points at (#3762), shown by the CLI
 * and by the app under the diagnostic's own message. A part of its own, like
 * `first-run.ts`, for the line budget of `types.ts` / `en.ts` / `ja.ts`.
 */

import type { RelatedLocationRole } from "@karasu-tools/core";

export type RelatedLocationTranslations = {
  [Role in RelatedLocationRole as `relatedLocation.${Role}.message`]: string;
};

export const relatedLocationEn: RelatedLocationTranslations = {
  "relatedLocation.kept.message": "the value in use is declared here",
};

export const relatedLocationJa: Partial<RelatedLocationTranslations> = {
  "relatedLocation.kept.message": "採用された値の宣言",
};
