import { useState } from "react";
import type { Diagnostic, Warning } from "@karasu-tools/core";
import { warningSeverity } from "@karasu-tools/core";

/**
 * Whether the diagnostics list is open (ADR-3179). Decided once per model, when
 * it is opened: open for an error or a warning, closed for info alone. After
 * that only the reader's `toggle` changes it.
 *
 * It lives apart from the panel because the matrix view draws no panel, and the
 * reader's choice has to survive a visit there.
 *
 * @param modelPath The open entry the findings belong to, `null` while its
 * compile is pending. A new one is a model being opened.
 * @returns `modelPath` is the model `open` was decided for.
 */
export function useDiagnosticsOpen(
  modelPath: string | null,
  diagnostics: readonly Diagnostic[],
  warnings: readonly Warning[],
): { open: boolean; modelPath: string | null; toggle: () => void } {
  const [state, setState] = useState<{ modelPath: string | null; open: boolean }>({
    modelPath: null,
    open: false,
  });
  // Adjusted during render, so a new model never paints once in the old state.
  // `null` is a view still compiling, not another model.
  if (modelPath !== null && state.modelPath !== modelPath) {
    const open =
      diagnostics.some((d) => d.severity !== "info") ||
      warnings.some((w) => warningSeverity(w.kind) !== "info");
    setState({ modelPath, open });
  }
  return {
    ...state,
    toggle: () => setState((current) => ({ ...current, open: !current.open })),
  };
}
