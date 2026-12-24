import { useState, type ReactNode } from "react";
import type { Diagnostic, DiagnosticSeverity, Warning } from "@karasu-tools/core";
import { warningSeverity } from "@karasu-tools/core";
import { useFormattedDiagnostic } from "../i18n/format-diagnostic.js";
import { useFormattedWarning } from "../i18n/format-warning.js";
import { useTranslation } from "../i18n/index.js";
import { diagnosticLocationLabel, findingKeys } from "../utils/diagnostic-location.js";
import { DiagnosticIdLink } from "./DiagnosticIdLink.js";
import { Button } from "@/components/ui/button";

interface DiagnosticsPanelProps {
  diagnostics: Diagnostic[];
  warnings: Warning[];
  /**
   * The entry the findings were compiled from, `null` before the first compile.
   * A new one is a model being opened, which is when the panel decides whether
   * to start open.
   */
  modelPath: string | null;
  /**
   * The open document and the directory other files are shown relative to. A
   * finding decided on the merged model can sit in an imported file, and
   * `Line N` alone would read it as the open document's (#2715). Required, so a
   * new mount point cannot leave them out silently.
   */
  currentFilePath: string | null;
  displayRoot: string | null;
}

interface Row {
  severity: DiagnosticSeverity;
  loc: Diagnostic["loc"];
  code: string;
  id: ReactNode;
  message: string;
  details: readonly string[];
}

/** In the order the header counts them and the list shows them. */
const SEVERITIES = ["error", "warning", "info"] as const;

const SEVERITY_ICON: Record<DiagnosticSeverity, string> = {
  error: "\u2715",
  warning: "\u26A0",
  info: "\u2139",
};

/**
 * Every finding on the model, in one list under the diagram (ADR-3179): the
 * parser's diagnostics and the resolver's warnings.
 *
 * Whether the list is open is decided once per model, when it is opened: open
 * for an error or a warning, closed for info alone. After that only the reader
 * opens and closes it. Following the findings instead would resize the diagram
 * at every half-typed line, since the list takes its height from the diagram.
 * For the same reason the header stays, once shown, until another model opens.
 */
export function DiagnosticsPanel({
  diagnostics,
  warnings,
  modelPath,
  currentFilePath,
  displayRoot,
}: DiagnosticsPanelProps) {
  const formatDiagnostic = useFormattedDiagnostic();
  const formatWarning = useFormattedWarning();
  const { t } = useTranslation();

  const rows: Row[] = [
    ...diagnostics.map((d) => ({
      severity: d.severity,
      loc: d.loc,
      code: d.code,
      id: <DiagnosticIdLink code={d.code} />,
      message: formatDiagnostic(d),
      details: [],
    })),
    ...warnings.map((w) => ({
      severity: warningSeverity(w.kind),
      loc: w.loc,
      code: w.kind,
      id: <DiagnosticIdLink code={w.kind} />,
      ...formatWarning(w),
    })),
  ];
  const count = (severity: DiagnosticSeverity) =>
    rows.filter((row) => row.severity === severity).length;
  const counts = { error: count("error"), warning: count("warning"), info: count("info") };

  const startsOpen = counts.error + counts.warning > 0;
  const hasRows = rows.length > 0;
  const [panel, setPanel] = useState({ modelPath, open: startsOpen, shown: hasRows });
  // Adjusted during render, so a new model never paints once in the old state.
  // `null` is a view still compiling, not another model.
  if (modelPath !== null && panel.modelPath !== modelPath) {
    setPanel({ modelPath, open: startsOpen, shown: hasRows });
  } else if (hasRows && !panel.shown) {
    setPanel({ ...panel, shown: true });
  }

  if (!hasRows && !panel.shown) return null;

  const sorted = SEVERITIES.flatMap((severity) => rows.filter((row) => row.severity === severity));
  const keys = findingKeys(
    sorted,
    sorted.map(({ code, message }) => `${code}:${message}`),
  );

  return (
    <div className="diagnostics-panel">
      <Button
        className="diagnostics-panel__header w-full justify-start gap-3 rounded-none px-[14px] py-[5px]"
        aria-expanded={panel.open}
        aria-label={t("preview.diagnostics.ariaLabel", {
          errors: counts.error,
          warnings: counts.warning,
          infos: counts.info,
        })}
        onClick={() => setPanel({ ...panel, open: !panel.open })}
      >
        <span className="diagnostics-panel__title">
          {panel.open ? "\u25BC" : "\u25B6"} {t("preview.diagnostics.title")}
        </span>
        {hasRows
          ? SEVERITIES.filter((severity) => counts[severity] > 0).map((severity) => (
              <span key={severity} className={`diagnostics-panel__severity--${severity}`}>
                {SEVERITY_ICON[severity]} {counts[severity]}
              </span>
            ))
          : 0}
      </Button>
      {panel.open && hasRows && (
        <ul className="diagnostics-panel__list">
          {sorted.map(({ severity, loc, id, message, details }, i) => {
            const location = diagnosticLocationLabel(
              loc,
              { currentFilePath, displayRoot },
              (line) => t("preview.location.line", { line }),
            );
            return (
              <li
                key={keys[i]}
                className={`diagnostics-panel__item diagnostics-panel__item--${severity}`}
              >
                <span
                  className={`diagnostics-panel__icon diagnostics-panel__severity--${severity}`}
                >
                  {SEVERITY_ICON[severity]}
                </span>
                {id} {location ? `${location}: ${message}` : message}
                {details.length > 0 && (
                  <div className="diagnostics-panel__details">
                    {details.map((d) => (
                      <div key={d}>{d}</div>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
