/**
 * Locale-neutral rendering of a core `Warning` into a `FormattedWarning`.
 *
 * `renderWarning(w, t)` is a pure function: it takes a translator `t` and
 * produces the user-facing `message` / `details`. The app binds `t` to its
 * React `useTranslation()` hook; the lsp / cli bind it to `translate()`
 * with an environment-resolved locale.
 *
 * What each kind says is in its family's file under `diagnostics/`; this file
 * only joins the families.
 */

import type { FormattedWarning, Warning, WarningKind } from "@karasu-tools/core";
import { vocabularyWarnings } from "./diagnostics/vocabulary.js";
import { edgesWarnings } from "./diagnostics/edges.js";
import { identityWarnings } from "./diagnostics/identity.js";
import { placementWarnings } from "./diagnostics/placement.js";
import { sharingWarnings } from "./diagnostics/sharing.js";
import { clientsWarnings } from "./diagnostics/clients.js";
import { realizesOwnsWarnings } from "./diagnostics/realizes-owns.js";
import { styleWarnings } from "./diagnostics/style.js";
import type { TranslateFn } from "./translate.js";

/** Every kind has a renderer: `satisfies` rejects a kind no family holds. */
const RENDERERS = {
  ...vocabularyWarnings,
  ...edgesWarnings,
  ...identityWarnings,
  ...placementWarnings,
  ...sharingWarnings,
  ...clientsWarnings,
  ...realizesOwnsWarnings,
  ...styleWarnings,
} satisfies Record<WarningKind, unknown>;

/** Render a `Warning` to a `FormattedWarning` using the supplied translator. */
export function renderWarning(w: Warning, t: TranslateFn): FormattedWarning {
  // Looked up by `w.kind`, the renderer takes that kind's params. TypeScript
  // cannot follow the pairing through a union, so it is stated once here.
  const render = RENDERERS[w.kind] as
    | ((params: Warning["params"], t: TranslateFn) => FormattedWarning)
    | undefined;
  if (render === undefined) throw new Error(`Unhandled warning kind: ${JSON.stringify(w)}`);
  return render(w.params, t);
}
