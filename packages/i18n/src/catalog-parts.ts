import { edgesEn, edgesJa, type EdgeTranslations } from "./edges.js";
import { fileTreeEn, fileTreeJa, type FileTreeTranslations } from "./file-tree.js";
import { firstRunEn, firstRunJa, type FirstRunTranslations } from "./first-run.js";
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
import { physicalRefsEn, physicalRefsJa, type PhysicalRefTranslations } from "./physical-refs.js";

/**
 * The catalog sections kept outside `types.ts` / `en.ts` / `ja.ts` so those
 * files stay inside their line budget. Each catalog spreads its side at one
 * place, so the key order of `en` and `ja` still matches (catalog.test.ts).
 */
export type PartTranslations = FirstRunTranslations &
  EdgeTranslations &
  VscodeTranslations &
  PermalinkTranslations &
  PhysicalRefTranslations &
  FileTreeTranslations &
  PreviewTranslations &
  RelatedLocationTranslations &
  TranslateWarningTranslations;

export const partsEn: PartTranslations = {
  ...firstRunEn,
  ...edgesEn,
  ...vscodeEn,
  ...permalinkEn,
  ...physicalRefsEn,
  ...fileTreeEn,
  ...previewEn,
  ...relatedLocationEn,
  ...translateWarningEn,
};

export const partsJa: Partial<PartTranslations> = {
  ...firstRunJa,
  ...edgesJa,
  ...vscodeJa,
  ...permalinkJa,
  ...physicalRefsJa,
  ...fileTreeJa,
  ...previewJa,
  ...relatedLocationJa,
  ...translateWarningJa,
};
