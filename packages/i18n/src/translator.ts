/**
 * The types that tie a message key to its params, over any catalog section.
 *
 * A leaf module: `types.ts` joins every section, so a section that also holds
 * renderers cannot import the whole-catalog types from there without a cycle.
 */

import type {
  DiagnosticCode,
  DiagnosticParamsByCode,
  FormattedWarning,
  WarningKind,
  WarningParamsByKind,
} from "@karasu-tools/core";

/** Params of a message; `never` for a static phrase, which takes none. */
export type MessageParams<T, K extends keyof T> = T[K] extends (params: infer P) => string
  ? P
  : never;

/**
 * Argument tuple of a translator call: string-valued keys take exactly the key,
 * function-valued (parameterized) keys require the params object their entry
 * declares.
 */
export type MessageArgs<T, K extends keyof T> = T[K] extends string
  ? [key: K]
  : [key: K, params: MessageParams<T, K>];

/** A locale-bound translator that knows the messages of the section `T`. */
export type Translator<T> = <K extends keyof T>(...args: MessageArgs<T, K>) => string;

/** The share of `renderWarning` one family holds. `T` is its catalog section. */
export type WarningRenderers<T> = {
  [K in WarningKind]?: (params: WarningParamsByKind[K], t: Translator<T>) => FormattedWarning;
};

/** The share of `renderDiagnostic` one family holds. `T` is its catalog section. */
export type DiagnosticRenderers<T> = {
  [K in DiagnosticCode]?: (params: DiagnosticParamsByCode[K], t: Translator<T>) => string;
};
