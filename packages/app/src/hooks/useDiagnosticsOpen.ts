import { useState } from "react";
import type { Diagnostic, Warning } from "@karasu-tools/core";
import { warningSeverity } from "@karasu-tools/core";

interface DiagnosticsOpenState {
  modelPath: string | null;
  open: boolean;
  height: number | null;
}

/**
 * Whether the diagnostics list is open (ADR-3179). Decided once per model, when
 * it is opened: open for an error or a warning, closed for info alone. After
 * that only the reader's `toggle` changes it.
 *
 * It also holds the height the list opened with, `null` until the list has been
 * laid out. Closing the list or opening another model drops it.
 *
 * Both live apart from the panel because the matrix view draws no panel, and
 * they have to survive a visit there.
 *
 * @param modelPath The open entry the findings belong to, `null` while its
 * compile is pending. A new one is a model being opened.
 * @returns `modelPath` is the model `open` was decided for.
 */
export function useDiagnosticsOpen(
  modelPath: string | null,
  diagnostics: readonly Diagnostic[],
  warnings: readonly Warning[],
): DiagnosticsOpenState & { toggle: () => void; onMeasure: (height: number) => void } {
  const [state, setState] = useState<DiagnosticsOpenState>({
    modelPath: null,
    open: false,
    height: null,
  });
  // Adjusted during render, so a new model never paints once in the old state.
  // `null` is a view still compiling, not another model.
  if (modelPath !== null && state.modelPath !== modelPath) {
    const open =
      diagnostics.some((d) => d.severity !== "info") ||
      warnings.some((w) => warningSeverity(w.kind) !== "info");
    setState({ modelPath, open, height: null });
  }
  return {
    ...state,
    toggle: () => setState((current) => ({ ...current, open: !current.open, height: null })),
    onMeasure: (height) => setState((current) => ({ ...current, height })),
  };
}
