/**
 * Rendering of a core `TranslateWarning` (`karasu translate`) into one
 * user-facing line. The CLI and the App's Translate dialog both call this, so
 * the wording and the locale never differ between them (TPL-1417).
 */

import type { TranslateWarning } from "@karasu-tools/core";
import type { TranslateFn } from "./translate.js";

export function renderTranslateWarning(w: TranslateWarning, t: TranslateFn): string {
  switch (w.code) {
    case "realizes-unresolved":
      return t("translateWarning.realizesUnresolved.message", w.params);
    case "realizes-target-ignored":
      return t("translateWarning.realizesTargetIgnored.message", w.params);
    case "realizes-target-rewritten":
      return t("translateWarning.realizesTargetRewritten.message", w.params);
    case "usecase-id-renamed":
      return t("translateWarning.usecaseIdRenamed.message", w.params);
    case "table-id-renamed":
      return t("translateWarning.tableIdRenamed.message", w.params);
    case "workload-id-renamed":
      return t("translateWarning.workloadIdRenamed.message", w.params);
    case "binding-id-renamed":
      return t("translateWarning.bindingIdRenamed.message", w.params);
    case "durable-object-id-renamed":
      return t("translateWarning.durableObjectIdRenamed.message", w.params);
    case "binding-unsupported":
      return t("translateWarning.bindingUnsupported.message", w.params);
    case "system-ignored":
      return t("translateWarning.systemIgnored.message");
    case "binding-flags-ignored-for-format":
      return t("translateWarning.bindingFlagsIgnoredForFormat.message");
    case "binding-flags-ignored-for-granularity":
      return t("translateWarning.bindingFlagsIgnoredForGranularity.message", w.params);
    default: {
      const unreachable: never = w;
      return unreachable;
    }
  }
}
