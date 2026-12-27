import type { DiagnosticRenderers } from "../translator.js";

/**
 * Messages the app raises itself when a compile fails as a whole, and the
 * diagnostic that carries its own text.
 */

export type AppErrorTranslations = {
  "diagnostic.appProjectCompileError.message": string;
  "diagnostic.appOrgParseError.message": string;
};

export const appErrorsEn: AppErrorTranslations = {
  "diagnostic.appProjectCompileError.message": "An error occurred while compiling the project",
  "diagnostic.appOrgParseError.message": "An error occurred during parsing",
};

export const appErrorsJa: AppErrorTranslations = {
  "diagnostic.appProjectCompileError.message": "プロジェクトのコンパイル中にエラーが発生しました",
  "diagnostic.appOrgParseError.message": "パース中にエラーが発生しました",
};

export const appErrorsDiagnostics = {
  "app-project-compile-error": (params, t) => t("diagnostic.appProjectCompileError.message"),
  "app-org-parse-error": (params, t) => t("diagnostic.appOrgParseError.message"),
  "generic-text": (params) => params.text,
} satisfies DiagnosticRenderers<AppErrorTranslations>;
