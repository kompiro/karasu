import { syntaxEn, syntaxJa, type SyntaxTranslations } from "./diagnostics/syntax.js";
import {
  vocabularyEn,
  vocabularyJa,
  type VocabularyTranslations,
} from "./diagnostics/vocabulary.js";
import { edgesEn, edgesJa, type EdgeTranslations } from "./diagnostics/edges.js";
import { identityEn, identityJa, type IdentityTranslations } from "./diagnostics/identity.js";
import { placementEn, placementJa, type PlacementTranslations } from "./diagnostics/placement.js";
import { sharingEn, sharingJa, type SharingTranslations } from "./diagnostics/sharing.js";
import { resourcesEn, resourcesJa, type ResourceTranslations } from "./diagnostics/resources.js";
import { clientsEn, clientsJa, type ClientTranslations } from "./diagnostics/clients.js";
import {
  realizesOwnsEn,
  realizesOwnsJa,
  type RealizesOwnsTranslations,
} from "./diagnostics/realizes-owns.js";
import { boundariesEn, boundariesJa, type BoundaryTranslations } from "./diagnostics/boundaries.js";
import { styleEn, styleJa, type StyleTranslations } from "./diagnostics/style.js";
import { importsEn, importsJa, type ImportTranslations } from "./diagnostics/imports.js";
import { appErrorsEn, appErrorsJa, type AppErrorTranslations } from "./diagnostics/app-errors.js";
import { documentPaneEn, documentPaneJa, type DocumentPaneTranslations } from "./document-pane.js";
import { fileTreeEn, fileTreeJa, type FileTreeTranslations } from "./file-tree.js";
import { firstRunEn, firstRunJa, type FirstRunTranslations } from "./first-run.js";
import {
  outsideChangeEn,
  outsideChangeJa,
  type OutsideChangeTranslations,
} from "./outside-change.js";
import { permalinkEn, permalinkJa, type PermalinkTranslations } from "./permalink.js";
import { previewEn, previewJa, type PreviewTranslations } from "./preview.js";
import {
  relatedLocationEn,
  relatedLocationJa,
  type RelatedLocationTranslations,
} from "./related-location.js";
import {
  translateWarningEn,
  translateWarningJa,
  type TranslateWarningTranslations,
} from "./translate-warning.js";
import { vscodeEn, vscodeJa, type VscodeTranslations } from "./vscode.js";

/**
 * The catalog sections kept outside `types.ts` / `en.ts` / `ja.ts` so those
 * files stay inside their line budget. Each catalog spreads its side at one
 * place, so the key order of `en` and `ja` still matches (catalog.test.ts).
 *
 * Diagnostics and warnings are split by rule family in `diagnostics/`: each file
 * holds a family's keys, its English and Japanese text and its renderers, so a
 * new diagnostic in a family changes that file and none of the shared ones.
 */
export type PartTranslations = SyntaxTranslations &
  VocabularyTranslations &
  EdgeTranslations &
  IdentityTranslations &
  PlacementTranslations &
  SharingTranslations &
  ResourceTranslations &
  ClientTranslations &
  RealizesOwnsTranslations &
  BoundaryTranslations &
  StyleTranslations &
  ImportTranslations &
  AppErrorTranslations &
  FirstRunTranslations &
  VscodeTranslations &
  PermalinkTranslations &
  DocumentPaneTranslations &
  FileTreeTranslations &
  OutsideChangeTranslations &
  PreviewTranslations &
  RelatedLocationTranslations &
  TranslateWarningTranslations;

export const partsEn: PartTranslations = {
  ...firstRunEn,
  ...syntaxEn,
  ...vocabularyEn,
  ...edgesEn,
  ...identityEn,
  ...placementEn,
  ...sharingEn,
  ...resourcesEn,
  ...clientsEn,
  ...realizesOwnsEn,
  ...boundariesEn,
  ...styleEn,
  ...importsEn,
  ...appErrorsEn,
  ...vscodeEn,
  ...permalinkEn,
  ...documentPaneEn,
  ...fileTreeEn,
  ...outsideChangeEn,
  ...previewEn,
  ...relatedLocationEn,
  ...translateWarningEn,
};

export const partsJa: Partial<PartTranslations> = {
  ...firstRunJa,
  ...syntaxJa,
  ...vocabularyJa,
  ...edgesJa,
  ...identityJa,
  ...placementJa,
  ...sharingJa,
  ...resourcesJa,
  ...clientsJa,
  ...realizesOwnsJa,
  ...boundariesJa,
  ...styleJa,
  ...importsJa,
  ...appErrorsJa,
  ...vscodeJa,
  ...permalinkJa,
  ...documentPaneJa,
  ...fileTreeJa,
  ...outsideChangeJa,
  ...previewJa,
  ...relatedLocationJa,
  ...translateWarningJa,
};
