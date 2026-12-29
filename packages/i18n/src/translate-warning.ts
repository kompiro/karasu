/**
 * Phrases for the `karasu translate` warnings, shown by the CLI and by the
 * App's Translate dialog (#3280). Kept apart from `types.ts` / `en.ts` /
 * `ja.ts` for the same line-budget reason as `first-run.ts`, and joined with it
 * in `catalog-parts.ts`. `renderTranslateWarning` picks the key for a code.
 */

import type { TranslateWarningParamsByCode as Params } from "@karasu-tools/core";

export type TranslateWarningTranslations = {
  "translateWarning.realizesUnresolved.message": (params: Params["realizes-unresolved"]) => string;
  "translateWarning.realizesTargetIgnored.message": (
    params: Params["realizes-target-ignored"],
  ) => string;
  "translateWarning.realizesTargetRewritten.message": (
    params: Params["realizes-target-rewritten"],
  ) => string;
  "translateWarning.usecaseIdRenamed.message": (params: Params["usecase-id-renamed"]) => string;
  "translateWarning.tableIdRenamed.message": (params: Params["table-id-renamed"]) => string;
  "translateWarning.workloadIdRenamed.message": (params: Params["workload-id-renamed"]) => string;
  "translateWarning.bindingIdRenamed.message": (params: Params["binding-id-renamed"]) => string;
  "translateWarning.durableObjectIdRenamed.message": (
    params: Params["durable-object-id-renamed"],
  ) => string;
  "translateWarning.bindingUnsupported.message": (params: Params["binding-unsupported"]) => string;
  "translateWarning.systemIgnored.message": string;
  "translateWarning.bindingFlagsIgnoredForFormat.message": string;
  "translateWarning.bindingFlagsIgnoredForGranularity.message": (
    params: Params["binding-flags-ignored-for-granularity"],
  ) => string;
};

export const translateWarningEn: TranslateWarningTranslations = {
  "translateWarning.realizesUnresolved.message": ({ unitName }) =>
    `Could not resolve realizes for "${unitName}"`,
  "translateWarning.realizesTargetIgnored.message": ({ unitName, target }) =>
    `Ignored realizes target "${target}" for "${unitName}": it is not a node id`,
  "translateWarning.realizesTargetRewritten.message": ({ unitName, target, emitted }) =>
    `realizes target "${target}" for "${unitName}" is not a node id; emitted "${emitted}"`,
  "translateWarning.usecaseIdRenamed.message": ({ id, renamedTo }) =>
    `Two usecases map to the id "${id}"; renamed one to "${renamedTo}".`,
  "translateWarning.tableIdRenamed.message": ({ id, renamedTo }) =>
    `Two tables map to the id "${id}"; renamed one to "${renamedTo}".`,
  "translateWarning.workloadIdRenamed.message": ({ namespace, id, renamedTo }) =>
    `Two workloads in the namespace "${namespace}" are named "${id}"; renamed one to "${renamedTo}".`,
  "translateWarning.bindingIdRenamed.message": ({ id, renamedTo }) =>
    `Duplicate binding name "${id}"; renamed to "${renamedTo}".`,
  "translateWarning.durableObjectIdRenamed.message": ({ className, id, renamedTo }) =>
    `Durable Object "${className}" shares the id "${id}"; declared as "${renamedTo}".`,
  "translateWarning.bindingUnsupported.message": ({ binding }) =>
    `Unsupported wrangler binding "${binding}"; skipped (no karasu mapping).`,
  "translateWarning.systemIgnored.message":
    "--system is only supported with --from openapi, db, or wrangler; ignoring.",
  "translateWarning.bindingFlagsIgnoredForFormat.message":
    "--emit-bindings / --emit-crud-decoration are only supported with --from openapi or --from db; ignoring.",
  "translateWarning.bindingFlagsIgnoredForGranularity.message": ({ granularity }) =>
    `--emit-bindings / --emit-crud-decoration are ignored with --granularity ${granularity}.`,
};

export const translateWarningJa: Partial<TranslateWarningTranslations> = {
  "translateWarning.realizesUnresolved.message": ({ unitName }) =>
    `"${unitName}" の realizes を解決できませんでした`,
  "translateWarning.realizesTargetIgnored.message": ({ unitName, target }) =>
    `"${unitName}" の realizes の対象 "${target}" はノードの id ではないため無視しました`,
  "translateWarning.realizesTargetRewritten.message": ({ unitName, target, emitted }) =>
    `"${unitName}" の realizes の対象 "${target}" はノードの id ではないため、"${emitted}" として出力しました`,
  "translateWarning.usecaseIdRenamed.message": ({ id, renamedTo }) =>
    `2 つの usecase の id がどちらも "${id}" になるため、片方を "${renamedTo}" に変えました`,
  "translateWarning.tableIdRenamed.message": ({ id, renamedTo }) =>
    `2 つのテーブルの id がどちらも "${id}" になるため、片方を "${renamedTo}" に変えました`,
  "translateWarning.workloadIdRenamed.message": ({ namespace, id, renamedTo }) =>
    `namespace "${namespace}" に "${id}" という名前の workload が 2 つあるため、片方を "${renamedTo}" に変えました`,
  "translateWarning.bindingIdRenamed.message": ({ id, renamedTo }) =>
    `binding 名 "${id}" が重複しているため、"${renamedTo}" に変えました`,
  "translateWarning.durableObjectIdRenamed.message": ({ className, id, renamedTo }) =>
    `Durable Object "${className}" の id "${id}" はほかのノードと重なるため、"${renamedTo}" として宣言しました`,
  "translateWarning.bindingUnsupported.message": ({ binding }) =>
    `wrangler の binding "${binding}" は karasu に対応する要素がないため、出力しませんでした`,
  "translateWarning.systemIgnored.message":
    "--system は --from openapi / db / wrangler でだけ使えるため、無視しました",
  "translateWarning.bindingFlagsIgnoredForFormat.message":
    "--emit-bindings / --emit-crud-decoration は --from openapi / db でだけ使えるため、無視しました",
  "translateWarning.bindingFlagsIgnoredForGranularity.message": ({ granularity }) =>
    `--emit-bindings / --emit-crud-decoration は --granularity ${granularity} では使えないため、無視しました`,
};
