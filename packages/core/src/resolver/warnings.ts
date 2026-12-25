import type { KrsFile } from "../types/ast.js";
import type { StyleSheet } from "../types/style.js";
import type { Warning } from "../types/warnings.js";
import { clientWarnings } from "./client-warnings.js";
import { edgeWarnings } from "./edge-warnings.js";
import { identityWarnings } from "./identity-warnings.js";
import { placementWarnings } from "./placement-warnings.js";
import { realizesOwnsWarnings } from "./realizes-owns-warnings.js";
import { sharingWarnings } from "./sharing-warnings.js";
import { styleWarnings } from "./style-warnings.js";
import { vocabularyWarnings } from "./vocabulary-warnings.js";

export { SYSTEM_ASSIGNED_TAGS } from "../builtins/tool-vocabulary.js";

/**
 * Every warning a model and its sheets raise. The rules live in one module per
 * family; its messages are in the file of the same family in
 * `packages/i18n/src/diagnostics/`. A new rule goes in its family's module, and
 * this file changes only for a new family. The order here is the order the
 * warnings are listed in.
 */
export function analyze(file: KrsFile, sheets: StyleSheet[], systemSheetCount = 1): Warning[] {
  return [
    ...sharingWarnings(file),
    ...placementWarnings(file),
    ...identityWarnings(file),
    ...styleWarnings(sheets, systemSheetCount),
    ...realizesOwnsWarnings(file),
    ...edgeWarnings(file),
    ...clientWarnings(file),
    ...vocabularyWarnings(file, sheets, systemSheetCount),
  ];
}
