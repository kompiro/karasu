/**
 * What `karasu translate` warns about, as data: a code and its params, no
 * text. Core cannot import the translations, so `renderTranslateWarning` in
 * `@karasu-tools/i18n` is the one place these become a sentence, for the CLI
 * and the App alike (#3280, TPL-1417).
 *
 * These are not catalog diagnostics: they describe the input of a translation
 * or its flags, not a `.krs` model, so they carry no KRS ID.
 */
export interface TranslateWarningParamsByCode {
  /** compose / k8s: no strategy gave the unit a `realizes` target. */
  "realizes-unresolved": { unitName: string };
  /** compose / k8s: a target with nothing usable as an id was dropped. */
  "realizes-target-ignored": { unitName: string; target: string };
  /** compose / k8s: a target that is not a reference was canonicalized. */
  "realizes-target-rewritten": { unitName: string; target: string; emitted: string };
  /** openapi: two operations or resources came out with the same id. */
  "usecase-id-renamed": { id: string; renamedTo: string };
  /** db: two tables came out with the same id. */
  "table-id-renamed": { id: string; renamedTo: string };
  /** k8s: two workloads of one namespace have the same name. */
  "workload-id-renamed": { namespace: string; id: string; renamedTo: string };
  /** wrangler: two bindings came out with the same id. */
  "binding-id-renamed": { id: string; renamedTo: string };
  /** wrangler: a Durable Object class shares its id with another node. */
  "durable-object-id-renamed": { className: string; id: string; renamedTo: string };
  /** wrangler: a binding kind karasu has no mapping for. */
  "binding-unsupported": { binding: string };
  /** `--system` was given for a format that takes none. */
  "system-ignored": Record<string, never>;
  /** CLI only: a binding flag was given for a format that takes none. */
  "binding-flags-ignored-for-format": Record<string, never>;
  /** CLI only: a binding flag was given with a granularity that takes none. */
  "binding-flags-ignored-for-granularity": { granularity: "operation" | "table" };
}

export type TranslateWarningCode = keyof TranslateWarningParamsByCode;

export type TranslateWarning = {
  [C in TranslateWarningCode]: { code: C; params: TranslateWarningParamsByCode[C] };
}[TranslateWarningCode];

/** Sink for non-fatal translate warnings. */
export type OnTranslateWarning = (warning: TranslateWarning) => void;
