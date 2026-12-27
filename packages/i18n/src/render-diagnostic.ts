/**
 * Locale-neutral rendering of a core `Diagnostic` into a display string.
 *
 * `renderDiagnostic(d, t)` is a pure function: it takes a translator `t`
 * and produces the user-facing message. The app binds `t` to its React
 * `useTranslation()` hook; the lsp / cli bind it to `translate()` with an
 * environment-resolved locale.
 *
 * What each code says is in its family's file under `diagnostics/`; this file
 * only joins the families.
 */

import type { Diagnostic, DiagnosticCode } from "@karasu-tools/core";
import { syntaxDiagnostics } from "./diagnostics/syntax.js";
import { vocabularyDiagnostics } from "./diagnostics/vocabulary.js";
import { edgesDiagnostics } from "./diagnostics/edges.js";
import { identityDiagnostics } from "./diagnostics/identity.js";
import { resourcesDiagnostics } from "./diagnostics/resources.js";
import { clientsDiagnostics } from "./diagnostics/clients.js";
import { realizesOwnsDiagnostics } from "./diagnostics/realizes-owns.js";
import { boundariesDiagnostics } from "./diagnostics/boundaries.js";
import { styleDiagnostics } from "./diagnostics/style.js";
import { importsDiagnostics } from "./diagnostics/imports.js";
import { appErrorsDiagnostics } from "./diagnostics/app-errors.js";
import type { TranslateFn } from "./translate.js";

/** Every code has a renderer: `satisfies` rejects a code no family holds. */
const RENDERERS = {
  ...syntaxDiagnostics,
  ...vocabularyDiagnostics,
  ...edgesDiagnostics,
  ...identityDiagnostics,
  ...resourcesDiagnostics,
  ...clientsDiagnostics,
  ...realizesOwnsDiagnostics,
  ...boundariesDiagnostics,
  ...styleDiagnostics,
  ...importsDiagnostics,
  ...appErrorsDiagnostics,
} satisfies Record<DiagnosticCode, unknown>;

/** Render a `Diagnostic` to a display string using the supplied translator. */
export function renderDiagnostic(d: Diagnostic, t: TranslateFn): string {
  // Looked up by `d.code`, the renderer takes that code's params. TypeScript
  // cannot follow the pairing through a union, so it is stated once here.
  const render = RENDERERS[d.code] as
    | ((params: Diagnostic["params"], t: TranslateFn) => string)
    | undefined;
  if (render === undefined) throw new Error(`Unhandled diagnostic code: ${JSON.stringify(d)}`);
  return render(d.params, t);
}
